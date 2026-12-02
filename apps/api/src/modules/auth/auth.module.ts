import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { CourseAccessGuard } from './guards/course-access.guard';

@Module({
  imports: [JwtModule.register({})],
  controllers: [AuthController],
  providers: [AuthService, JwtAuthGuard, RolesGuard, CourseAccessGuard],
  exports: [AuthService, JwtModule, JwtAuthGuard, RolesGuard, CourseAccessGuard],
})
export class AuthModule {}
