import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import crypto from 'node:crypto';
import argon2 from 'argon2';
import { and, eq, isNull } from 'drizzle-orm';
import { EduMindDb, oauthAccounts, refreshTokens, users } from '@edumind/db';
import { ErrorCode, Role } from '@edumind/shared';
import { PG_DB } from '../../infra/database/database.module';
import { RedisService } from '../../infra/redis/redis.service';
import { LoginDto, RegisterDto } from './dto/auth.dto';
import {
  AuthenticatedUser,
  JwtAccessPayload,
} from '../../common/interfaces/jwt-payload.interface';

export interface TokenPairResponse {
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
  user: AuthenticatedUser;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @Inject(PG_DB) private readonly db: EduMindDb,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
    private readonly redis: RedisService,
  ) {}

  async register(dto: RegisterDto, meta?: { userAgent?: string; ip?: string }): Promise<TokenPairResponse> {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const [existing] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    if (existing) {
      throw new ConflictException('Email is already registered');
    }

    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });
    const [created] = await this.db
      .insert(users)
      .values({
        email: normalizedEmail,
        passwordHash,
        fullName: dto.fullName.trim(),
        role: dto.role ?? Role.STUDENT,
      })
      .returning();

    return this.issueTokenPair(this.toAuthUser(created), crypto.randomUUID(), meta);
  }

  async login(dto: LoginDto, meta?: { userAgent?: string; ip?: string }): Promise<TokenPairResponse> {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const [user] = await this.db
      .select()
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    if (!user || !user.passwordHash || !user.isActive) {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'Invalid email or password',
      });
    }

    const valid = await argon2.verify(user.passwordHash, dto.password);
    if (!valid) {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'Invalid email or password',
      });
    }

    return this.issueTokenPair(this.toAuthUser(user), crypto.randomUUID(), meta);
  }

  /**
   * Refresh token rotation with reuse detection.
   * If an already-revoked refresh token is presented again, an attacker or stolen token replay
   * is assumed -> revoke the ENTIRE token family immediately.
   */
  async refresh(
    rawRefreshToken: string,
    meta?: { userAgent?: string; ip?: string },
  ): Promise<TokenPairResponse> {
    const tokenHash = this.hashToken(rawRefreshToken);
    const [stored] = await this.db
      .select()
      .from(refreshTokens)
      .where(eq(refreshTokens.tokenHash, tokenHash))
      .limit(1);

    if (!stored) {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'Invalid refresh token',
      });
    }

    if (stored.revokedAt) {
      // Reuse detection: revoke every active token in this family
      this.logger.warn(
        `Refresh token reuse detected for user=${stored.userId} family=${stored.familyId}. Revoking family.`,
      );
      await this.db
        .update(refreshTokens)
        .set({ revokedAt: new Date() })
        .where(and(eq(refreshTokens.familyId, stored.familyId), isNull(refreshTokens.revokedAt)));

      throw new UnauthorizedException({
        code: ErrorCode.TOKEN_REUSE_DETECTED,
        message: 'Refresh token reuse detected. All sessions in this family have been revoked.',
      });
    }

    if (stored.expiresAt.getTime() < Date.now()) {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'Refresh token expired',
      });
    }

    const [user] = await this.db
      .select()
      .from(users)
      .where(eq(users.id, stored.userId))
      .limit(1);

    if (!user || !user.isActive) {
      throw new UnauthorizedException('User account is inactive');
    }

    // Issue rotated token in same family and revoke old token
    const nextPair = await this.issueTokenPair(this.toAuthUser(user), stored.familyId, meta);
    const nextHash = this.hashToken(nextPair.refreshToken);
    const [nextRow] = await this.db
      .select({ id: refreshTokens.id })
      .from(refreshTokens)
      .where(eq(refreshTokens.tokenHash, nextHash))
      .limit(1);

    await this.db
      .update(refreshTokens)
      .set({ revokedAt: new Date(), replacedByTokenId: nextRow?.id ?? null })
      .where(eq(refreshTokens.id, stored.id));

    return nextPair;
  }

  async logout(rawRefreshToken: string): Promise<void> {
    const tokenHash = this.hashToken(rawRefreshToken);
    await this.db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(refreshTokens.tokenHash, tokenHash), isNull(refreshTokens.revokedAt)));
  }

  /**
   * Google OAuth 2.0 Authorization Code + PKCE (S256)
   * Generates cryptographically random `state` + `code_verifier`, stores in Redis (TTL 10m).
   */
  async buildGoogleAuthorizationUrl(): Promise<{ authorizationUrl: string; state: string }> {
    const clientId = this.config.get<string>('GOOGLE_CLIENT_ID');
    const redirectUri = this.config.get<string>(
      'GOOGLE_REDIRECT_URI',
      'http://localhost:3001/api/v1/auth/google/callback',
    );
    if (!clientId) {
      throw new BadRequestException('GOOGLE_CLIENT_ID is not configured');
    }

    const state = crypto.randomBytes(24).toString('base64url');
    const codeVerifier = crypto.randomBytes(48).toString('base64url');
    const codeChallenge = crypto
      .createHash('sha256')
      .update(codeVerifier)
      .digest('base64url');

    await this.redis.set(
      `oauth:pkce:${state}`,
      JSON.stringify({ codeVerifier, createdAt: Date.now() }),
      600,
    );

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      access_type: 'offline',
      prompt: 'select_account',
    });

    return {
      authorizationUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
      state,
    };
  }

  async handleGoogleCallback(
    code: string,
    state: string,
    meta?: { userAgent?: string; ip?: string },
  ): Promise<TokenPairResponse> {
    const raw = await this.redis.get(`oauth:pkce:${state}`);
    if (!raw) {
      throw new UnauthorizedException('Invalid or expired OAuth state');
    }
    await this.redis.del(`oauth:pkce:${state}`);

    const { codeVerifier } = JSON.parse(raw) as { codeVerifier: string };
    const clientId = this.config.get<string>('GOOGLE_CLIENT_ID', '');
    const clientSecret = this.config.get<string>('GOOGLE_CLIENT_SECRET', '');
    const redirectUri = this.config.get<string>(
      'GOOGLE_REDIRECT_URI',
      'http://localhost:3001/api/v1/auth/google/callback',
    );

    // Exchange authorization code + PKCE code_verifier for Google tokens
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
        code_verifier: codeVerifier,
      }),
    });

    if (!tokenRes.ok) {
      throw new UnauthorizedException('Failed to exchange Google authorization code');
    }

    const tokenJson = (await tokenRes.json()) as { access_token: string };
    const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    });

    if (!profileRes.ok) {
      throw new UnauthorizedException('Failed to fetch Google user profile');
    }

    const profile = (await profileRes.json()) as {
      sub: string;
      email: string;
      name?: string;
    };

    const email = profile.email.toLowerCase();
    let [existingUser] = await this.db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (!existingUser) {
      [existingUser] = await this.db
        .insert(users)
        .values({
          email,
          fullName: profile.name ?? email.split('@')[0],
          role: Role.STUDENT,
        })
        .returning();
    }

    await this.db
      .insert(oauthAccounts)
      .values({
        userId: existingUser.id,
        provider: 'google',
        providerAccountId: profile.sub,
      })
      .onConflictDoNothing();

    return this.issueTokenPair(this.toAuthUser(existingUser), crypto.randomUUID(), meta);
  }

  private async issueTokenPair(
    user: AuthenticatedUser,
    familyId: string,
    meta?: { userAgent?: string; ip?: string },
  ): Promise<TokenPairResponse> {
    const expiresIn = this.config.get<string>('JWT_ACCESS_EXPIRES_IN', '15m');
    const payload: JwtAccessPayload = {
      sub: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      studentCode: user.studentCode ?? null,
    };

    const accessToken = await this.jwtService.signAsync(payload, {
      secret: this.config.get<string>('JWT_ACCESS_SECRET', 'dev-access-secret'),
      expiresIn: expiresIn as never,
    });

    const rawRefreshToken = crypto.randomBytes(48).toString('base64url');
    const refreshDays = Number(this.config.get<string>('JWT_REFRESH_EXPIRES_DAYS', '7'));
    const expiresAt = new Date(Date.now() + refreshDays * 24 * 3600 * 1000);

    await this.db.insert(refreshTokens).values({
      userId: user.id,
      familyId,
      tokenHash: this.hashToken(rawRefreshToken),
      expiresAt,
      userAgent: meta?.userAgent?.slice(0, 500) ?? null,
      ipAddress: meta?.ip?.slice(0, 64) ?? null,
    });

    return {
      accessToken,
      refreshToken: rawRefreshToken,
      expiresIn,
      user,
    };
  }

  private hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  private toAuthUser(row: typeof users.$inferSelect): AuthenticatedUser {
    return {
      id: row.id,
      email: row.email,
      fullName: row.fullName,
      role: row.role as Role,
      studentCode: row.studentCode,
    };
  }
}
