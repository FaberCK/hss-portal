import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { AdminScopesService } from './admin-scopes.service.js';
import { MembershipsService } from './memberships.service.js';
import { UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';

/** User management by administrators (plan.md section 10: users, memberships, scopes). */
@Module({
  imports: [AuthModule],
  controllers: [UsersController],
  providers: [UsersService, MembershipsService, AdminScopesService],
  exports: [UsersService],
})
export class UsersModule {}
