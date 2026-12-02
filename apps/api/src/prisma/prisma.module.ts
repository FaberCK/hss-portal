import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service.js';

/** Provides the single {@link PrismaService} instance to every module. */
@Global()
@Module({ providers: [PrismaService], exports: [PrismaService] })
export class PrismaModule {}
