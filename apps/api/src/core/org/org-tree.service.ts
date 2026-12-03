import { Injectable } from '@nestjs/common';
import { type OrgTree } from '@portal/shared';
import { PrismaService } from '../../prisma/prisma.service.js';

/** Fields of a tree node. */
const NODE = { id: true, name: true, code: true, status: true } as const;
/** Live (non-deleted) rows, alphabetical. */
const LIVE = { where: { deletedAt: null }, orderBy: { name: 'asc' } } as const;

/**
 * Builds `GET /org/tree`: Organization → Division → Property → Department, plus each
 * organization's HUBs with their property ids.
 *
 * Loaded with one nested query (Prisma batches it into a few SQL statements), which is
 * fine for the expected size (tens of divisions, hundreds of properties). Inactive units
 * are included so administrators can see and re-activate them; deleted ones never are.
 * Phase 3 restricts the result to the caller's scope.
 */
@Injectable()
export class OrgTreeService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Returns the structure of all organizations, or of one.
   * @param organizationId Optional organization filter.
   */
  async getTree(organizationId?: string): Promise<OrgTree> {
    const organizations = await this.prisma.organization.findMany({
      where: { deletedAt: null, id: organizationId },
      orderBy: { name: 'asc' },
      select: {
        ...NODE,
        divisions: {
          ...LIVE,
          select: {
            ...NODE,
            properties: {
              ...LIVE,
              select: { ...NODE, departments: { ...LIVE, select: NODE } },
            },
          },
        },
        hubs: {
          ...LIVE,
          select: { ...NODE, properties: { select: { propertyId: true } } },
        },
      },
    });

    return {
      organizations: organizations.map((organization) => ({
        ...organization,
        hubs: organization.hubs.map(({ properties, ...hub }) => ({
          ...hub,
          propertyIds: properties.map((link) => link.propertyId).sort(),
        })),
      })),
    };
  }
}
