import { Global, Module } from '@nestjs/common';
import { AuditService } from './audit.service.js';

/** Audit log writer, available to every module. Read endpoints arrive with scopes (Phase 3). */
@Global()
@Module({ providers: [AuditService], exports: [AuditService] })
export class AuditModule {}
