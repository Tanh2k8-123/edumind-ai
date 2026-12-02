import { Role } from '@edumind/shared';

export interface AuthenticatedUser {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  studentCode?: string | null;
}

export interface JwtAccessPayload {
  sub: string;
  email: string;
  fullName: string;
  role: Role;
  studentCode?: string | null;
}
