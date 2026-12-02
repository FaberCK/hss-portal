import { Module } from '@nestjs/common';
import { DepartmentsController } from './departments.controller.js';
import { DepartmentsService } from './departments.service.js';
import { DivisionsController } from './divisions.controller.js';
import { DivisionsService } from './divisions.service.js';
import { FacilitiesController } from './facilities.controller.js';
import { FacilitiesService } from './facilities.service.js';
import { HubsController } from './hubs.controller.js';
import { HubsService } from './hubs.service.js';
import { OrgTreeController } from './org-tree.controller.js';
import { OrgTreeService } from './org-tree.service.js';
import { OrganizationsController } from './organizations.controller.js';
import { OrganizationsService } from './organizations.service.js';

/**
 * Organizational structure: Organization → Division → Facility → Department, plus HUBs
 * (plan.md sections 6.1 and 10).
 */
@Module({
  controllers: [
    OrganizationsController,
    DivisionsController,
    FacilitiesController,
    DepartmentsController,
    HubsController,
    OrgTreeController,
  ],
  providers: [
    OrganizationsService,
    DivisionsService,
    FacilitiesService,
    DepartmentsService,
    HubsService,
    OrgTreeService,
  ],
  exports: [
    OrganizationsService,
    DivisionsService,
    FacilitiesService,
    DepartmentsService,
    HubsService,
  ],
})
export class OrgModule {}
