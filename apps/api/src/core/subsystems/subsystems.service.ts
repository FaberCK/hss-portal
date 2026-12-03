import { Injectable } from '@nestjs/common';
import {
  AuditAction,
  type SubsystemInfo,
  type SubsystemList,
  type SubsystemPermissionList,
  type SubsystemRoleList,
  type UpdateSubsystemInput,
} from '@portal/shared';
import { notFound } from '../../common/errors/app.exception.js';
import { type Subsystem } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import { AuditService } from '../audit/audit.service.js';

/** Maps a subsystem row to its API shape. */
function toSubsystemDto(row: Subsystem): SubsystemInfo {
  return {
    key: row.key,
    nameKey: row.nameKey,
    descriptionKey: row.descriptionKey,
    icon: row.icon,
    basePath: row.basePath,
    status: row.status,
    supportedScopes: row.supportedScopes,
  };
}

/**
 * The subsystem catalog for administrators (plan.md section 10): which subsystems exist,
 * their roles and permissions (for granting), and switching them on and off. Definitions
 * come from the manifests (`SubsystemRegistry`); only `status` is edited here.
 * Subsystems the running code does not register answer 404 like unknown keys.
 */
@Injectable()
export class SubsystemsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: AccessService,
  ) {}

  /** Lists the registered subsystems. */
  async list(): Promise<SubsystemList> {
    const rows = await this.prisma.subsystem.findMany({
      where: { registered: true },
      orderBy: { key: 'asc' },
    });
    return { items: rows.map(toSubsystemDto) };
  }

  /**
   * Switches a subsystem on or off. A disabled subsystem refuses every request
   * (`SUBSYSTEM_DISABLED`) and disappears from `/me/access`; grants are kept.
   * @param key Subsystem key.
   * @param input Validated body.
   */
  async update(key: string, input: UpdateSubsystemInput): Promise<SubsystemInfo> {
    const result = await this.prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM subsystems WHERE key = ${key} AND registered FOR UPDATE`;
      if (!locked) throw notFound('Subsystem', key);
      const before = await tx.subsystem.findUniqueOrThrow({ where: { id: locked.id } });
      if (before.status === input.status) return { dto: toSubsystemDto(before), changed: false };
      const after = await tx.subsystem.update({
        where: { id: locked.id },
        data: { status: input.status },
      });
      await this.audit.record(tx, {
        action: AuditAction.SUBSYSTEM_UPDATED,
        entityType: 'SUBSYSTEM',
        entityId: after.id,
        before: { key, status: before.status },
        after: { key, status: after.status },
      });
      return { dto: toSubsystemDto(after), changed: true };
    });
    if (result.changed) await this.access.invalidate();
    return result.dto;
  }

  /**
   * Lists a subsystem's permission catalog.
   * @param key Subsystem key.
   */
  async permissions(key: string): Promise<SubsystemPermissionList> {
    const subsystem = await this.findRegistered(key);
    const rows = await this.prisma.subsystemPermission.findMany({
      where: { subsystemId: subsystem.id },
      orderBy: { code: 'asc' },
    });
    return {
      items: rows.map(({ code, nameKey, descriptionKey }) => ({ code, nameKey, descriptionKey })),
    };
  }

  /**
   * Lists a subsystem's roles with their permission codes.
   * @param key Subsystem key.
   */
  async roles(key: string): Promise<SubsystemRoleList> {
    const subsystem = await this.findRegistered(key);
    const rows = await this.prisma.subsystemRole.findMany({
      where: { subsystemId: subsystem.id },
      include: { permissions: { include: { permission: { select: { code: true } } } } },
      orderBy: { code: 'asc' },
    });
    return {
      items: rows.map((role) => ({
        code: role.code,
        nameKey: role.nameKey,
        isSystem: role.isSystem,
        permissions: role.permissions.map((p) => p.permission.code).sort(),
      })),
    };
  }

  private async findRegistered(key: string): Promise<{ id: string }> {
    const subsystem = await this.prisma.subsystem.findFirst({
      where: { key, registered: true },
      select: { id: true },
    });
    if (!subsystem) throw notFound('Subsystem', key);
    return subsystem;
  }
}
