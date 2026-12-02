import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsEnum, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { Role } from '@edumind/shared';

export class RegisterDto {
  @ApiProperty({ example: 'sv999@cmc.edu.vn' })
  @IsEmail()
  email: string;

  @ApiProperty({ example: 'StrongPass@2026', minLength: 8 })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password: string;

  @ApiProperty({ example: 'Nguyen Tuan Anh' })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  fullName: string;

  @ApiPropertyOptional({ enum: [Role.STUDENT, Role.LECTURER], default: Role.STUDENT })
  @IsOptional()
  @IsEnum([Role.STUDENT, Role.LECTURER])
  role?: Role.STUDENT | Role.LECTURER;
}

export class LoginDto {
  @ApiProperty({ example: 'lecturer.ai@cmc.edu.vn' })
  @IsEmail()
  email: string;

  @ApiProperty({ example: 'EduMind@2026' })
  @IsString()
  @MinLength(1)
  password: string;
}

export class RefreshTokenDto {
  @ApiProperty()
  @IsString()
  @MinLength(16)
  refreshToken: string;
}
