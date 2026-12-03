import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import {
  AuditAction,
  type GrantScopeType,
  type SubsystemManifest,
  subsystemManifestSchema,
} from '@portal/shared';
import { PrismaService, type PrismaTx } from '../../prisma/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import { AuditService } from '../audit/audit.service.js';

/** A manifest after validation (defaults applied). */
type ValidManifest = ReturnType<typeof subsystemManifestSchema.parse>;

/** Comparable definition of a subsystem: what the manifest owns in the database. */
interface Definition {
  nameKey: string;
  descriptionKey: string | null;
  icon: string | null;
  basePath: string;
  supportedScopes: GrantScopeType[];
  registered: boolean;
  permissions: Array<{ code: string; nameKey: string; descriptionKey: string | null }>;
  roles: Array<{ code: string; nameKey: string; permissions: string[] }>;
}

/**
 * Arbitrary constant naming the Postgres advisory lock that serializes synchronization,
 * so several API instances (or parallel e2e test files) starting at once do not race.
 */
const SYNC_LOCK_ID = 7_240_401;

/**
 * Registry of the subsystems compiled into this API (plan.md section 5.2).
 *
 * Subsystem modules call {@link register} with their manifest during `onModuleInit`; when
 * the application has finished initializing (`onApplicationBootstrap`, after every
 * module's `onModuleInit`), the registry synchronizes the manifests with the database:
 *
 *  - subsystems are created or updated (everything but `status`, which administrators own);
 *  - permissions and system roles follow the manifest exactly: missing ones are created,
 *    changed ones updated, removed ones deleted (their grants cascade away);
 *  - grants on scope levels the subsystem no longer supports are removed;
 *  - subsystems in the database that the code no longer registers are marked
 *    `registered = false`: they stay with their grants (the code may come back, e.g. the
 *    demo flag) but are invisible and unusable.
 *
 * Each changed subsystem gets a `subsystem.synced` audit entry (actor: none, the system),
 * and the access cache is invalidated when anything changed. An unchanged start writes
 * nothing.
 */
@Injectable()
export class SubsystemRegistry implements OnApplicationBootstrap {
  private readonly logger = new Logger(SubsystemRegistry.name);
  private readonly manifests = new Map<string, ValidManifest>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: AccessService,
  ) {}

  /**
   * Registers a subsystem's manifest. Call it from the subsystem module's `onModuleInit`.
   * @param manifest The subsystem's manifest.
   * @throws Error if the manifest is invalid or its key is already registered: both are
   *   programming errors that must stop the start.
   */
  register(manifest: SubsystemManifest): void {
    const result = subsystemManifestSchema.safeParse(manifest);
    if (!result.success) {
      throw new Error(
        `Invalid subsystem manifest "${String(manifest.key)}": ${result.error.message}`,
      );
    }
    if (this.manifests.has(result.data.key)) {
      throw new Error(`Subsystem "${result.data.key}" is registered twice`);
    }
    this.manifests.set(result.data.key, result.data);
  }

  /** Keys of the subsystems registered by the running code. */
  keys(): string[] {
    return [...this.manifests.keys()].sort();
  }

  /** Synchronizes the registered manifests with the database at startup. */
  async onApplicationBootstrap(): Promise<void> {
    await this.sync();
  }

  /** Synchronizes the registered manifests with the database (see the class comment). */
  async sync(): Promise<void> {
    const changed = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(${SYNC_LOCK_ID}::bigint)) AS l`;
      let any = false;
      for (const manifest of this.manifests.values()) {
        if (await this.syncOne(tx, manifest)) any = true;
      }
      const gone = await tx.subsystem.findMany({
        where: { registered: true, key: { notIn: this.keys() } },
        select: { id: true, key: true },
      });
      for (const subsystem of gone) {
        await tx.subsystem.update({ where: { id: subsystem.id }, data: { registered: false } });
        await this.audit.record(tx, {
          action: AuditAction.SUBSYSTEM_SYNCED,
          entityType: 'SUBSYSTEM',
          entityId: subsystem.id,
          before: { key: subsystem.key, registered: true },
          after: { key: subsystem.key, registered: false },
          actorUserId: null,
        });
        any = true;
      }
      return any;
    });
    if (changed) {
      await this.access.invalidate();
      this.logger.log(`Subsystems synchronized: ${this.keys().join(', ') || '(none)'}`);
    }
  }

  /** Brings one subsystem in line with its manifest; returns whether anything changed. */
  private async syncOne(tx: PrismaTx, manifest: ValidManifest): Promise<boolean> {
    const existing = await tx.subsystem.findUnique({
      where: { key: manifest.key },
      include: {
        permissions: true,
        roles: { include: { permissions: { include: { permission: true } } } },
      },
    });
    const wanted = definitionOf(manifest);
    const before: Definition | null = existing && {
      nameKey: existing.nameKey,
      descriptionKey: existing.descriptionKey,
      icon: existing.icon,
      basePath: existing.basePath,
      supportedScopes: [...existing.supportedScopes].sort(),
      registered: existing.registered,
      permissions: existing.permissions
        .map(({ code, nameKey, descriptionKey }) => ({ code, nameKey, descriptionKey }))
        .sort(byCode),
      roles: existing.roles
        .filter((role) => role.isSystem)
        .map((role) => ({
          code: role.code,
          nameKey: role.nameKey,
          permissions: role.permissions.map((p) => p.permission.code).sort(),
        }))
        .sort(byCode),
    };
    if (before && JSON.stringify(before) === JSON.stringify(wanted)) return false;

    const fields = {
      nameKey: wanted.nameKey,
      descriptionKey: wanted.descriptionKey,
      icon: wanted.icon,
      basePath: wanted.basePath,
      supportedScopes: wanted.supportedScopes,
      registered: true,
    };
    const subsystem = existing
      ? await tx.subsystem.update({ where: { id: existing.id }, data: fields })
      : await tx.subsystem.create({ data: { key: manifest.key, ...fields } });

    // Permissions: delete removed ones (role links and nothing else depend on them).
    const permissionCodes = wanted.permissions.map((p) => p.code);
    await tx.subsystemPermission.deleteMany({
      where: { subsystemId: subsystem.id, code: { notIn: permissionCodes } },
    });
    const permissionIds = new Map<string, string>();
    for (const permission of wanted.permissions) {
      const row = await tx.subsystemPermission.upsert({
        where: { subsystemId_code: { subsystemId: subsystem.id, code: permission.code } },
        create: { subsystemId: subsystem.id, ...permission },
        update: { nameKey: permission.nameKey, descriptionKey: permission.descriptionKey },
      });
      permissionIds.set(permission.code, row.id);
    }

    // System roles: removed ones go, with their grants (cascade).
    await tx.subsystemRole.deleteMany({
      where: {
        subsystemId: subsystem.id,
        isSystem: true,
        code: { notIn: wanted.roles.map((r) => r.code) },
      },
    });
    for (const role of wanted.roles) {
      const row = await tx.subsystemRole.upsert({
        where: { subsystemId_code: { subsystemId: subsystem.id, code: role.code } },
        create: { subsystemId: subsystem.id, code: role.code, nameKey: role.nameKey },
        update: { nameKey: role.nameKey, isSystem: true },
      });
      await tx.subsystemRolePermission.deleteMany({ where: { roleId: row.id } });
      await tx.subsystemRolePermission.createMany({
        data: role.permissions.map((code) => ({
          roleId: row.id,
          permissionId: permissionIds.get(code) as string,
        })),
      });
    }

    // Grants on levels the subsystem no longer supports would never be grantable again.
    await tx.userSubsystemGrant.deleteMany({
      where: { subsystemId: subsystem.id, scopeType: { notIn: wanted.supportedScopes } },
    });

    await this.audit.record(tx, {
      action: AuditAction.SUBSYSTEM_SYNCED,
      entityType: 'SUBSYSTEM',
      entityId: subsystem.id,
      before: before && { key: manifest.key, ...before },
      after: { key: manifest.key, ...wanted },
      actorUserId: null,
    });
    return true;
  }
}

/** Sorts by `code`. */
function byCode(a: { code: string }, b: { code: string }): number {
  return a.code < b.code ? -1 : a.code > b.code ? 1 : 0;
}

/** The database definition a manifest asks for, normalized for comparison. */
function definitionOf(manifest: ValidManifest): Definition {
  return {
    nameKey: manifest.nameKey,
    descriptionKey: manifest.descriptionKey ?? null,
    icon: manifest.icon ?? null,
    basePath: manifest.basePath,
    supportedScopes: [...manifest.supportedScopes].sort(),
    registered: true,
    permissions: manifest.permissions
      .map((p) => ({ code: p.code, nameKey: p.nameKey, descriptionKey: p.descriptionKey ?? null }))
      .sort(byCode),
    roles: manifest.defaultRoles
      .map((r) => ({ code: r.code, nameKey: r.nameKey, permissions: [...r.permissions].sort() }))
      .sort(byCode),
  };
}
