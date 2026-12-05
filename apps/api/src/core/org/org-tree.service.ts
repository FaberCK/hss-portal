import { Injectable } from '@nestjs/common';
import { type OrgTree } from '@portal/shared';
import { type AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AccessService } from '../access/access.service.js';

/** Fields of a tree node. */
const NODE = { id: true, name: true, code: true, status: true } as const;
/** Alphabetical order of nodes. */
const BY_NAME = { orderBy: { name: 'asc' } } as const;

/**
 * Builds `GET /org/tree`: Organization → Division → Property → Department, plus each
 * organization's HUBs with their property ids. Department nodes are the catalog
 * departments assigned to the property (Phase 6a), identified by the assignment id.
 *
 * Loaded with one nested query (Prisma batches it into a few SQL statements), which is
 * fine for the expected size (tens of divisions, hundreds of properties). Inactive units
 * are included so administrators can see and re-activate them; deleted ones never are.
 *
 * Scope (plan.md section 7.7): every level is filtered in the query with the
 * `AccessService` fragments. An Admin gets their organization, the divisions containing
 * a managed property, the managed properties with all their departments, and the HUBs
 * assigned to them (with all their properties, which are managed by definition).
 */
@Injectable()
export class OrgTreeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  /**
   * Returns the structure of all organizations visible to the caller, or of one.
   * @param organizationId Optional organization filter.
   * @param user The signed-in caller.
   */
  async getTree(organizationId: string | undefined, user: AuthenticatedUser): Promise<OrgTree> {
    const scope = await this.access.scopeOf(user);
    const organizations = await this.prisma.organization.findMany({
      where: {
        AND: [{ deletedAt: null, id: organizationId }, this.access.organizationWhere(scope)],
      },
      orderBy: { name: 'asc' },
      select: {
        ...NODE,
        divisions: {
          ...BY_NAME,
          where: { AND: [{ deletedAt: null }, this.access.divisionWhere(scope)] },
          select: {
            ...NODE,
            properties: {
              ...BY_NAME,
              where: { AND: [{ deletedAt: null }, this.access.propertyWhere(scope)] },
              select: {
                ...NODE,
                departments: {
                  where: { deletedAt: null, department: { deletedAt: null } },
                  orderBy: { department: { name: 'asc' } },
                  select: { id: true, departmentId: true, department: { select: NODE } },
                },
              },
            },
          },
        },
        hubs: {
          ...BY_NAME,
          where: { AND: [{ deletedAt: null }, this.access.hubWhere(scope)] },
          select: {
            ...NODE,
            properties: { where: { property: { deletedAt: null } }, select: { propertyId: true } },
          },
        },
      },
    });

    return {
      organizations: organizations.map((organization) => ({
        ...organization,
        divisions: organization.divisions.map((division) => ({
          ...division,
          properties: division.properties.map((property) => ({
            ...property,
            // Department nodes are assignments named after their catalog department.
            departments: property.departments.map(({ id, departmentId, department }) => ({
              ...department,
              id,
              departmentId,
            })),
          })),
        })),
        hubs: organization.hubs.map(({ properties, ...hub }) => ({
          ...hub,
          propertyIds: properties.map((link) => link.propertyId).sort(),
        })),
      })),
    };
  }
}
