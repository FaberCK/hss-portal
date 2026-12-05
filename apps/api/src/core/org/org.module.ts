import { Module } from '@nestjs/common';
import { DepartmentsController } from './departments.controller.js';
import { DepartmentsService } from './departments.service.js';
import { DivisionsController } from './divisions.controller.js';
import { DivisionsService } from './divisions.service.js';
import { PropertiesController } from './properties.controller.js';
import { PropertiesService } from './properties.service.js';
import { PropertyDepartmentsService } from './property-departments.service.js';
import { HubsController } from './hubs.controller.js';
import { HubsService } from './hubs.service.js';
import { OrgTreeController } from './org-tree.controller.js';
import { OrgTreeService } from './org-tree.service.js';
import { OrganizationsController } from './organizations.controller.js';
import { OrganizationsService } from './organizations.service.js';

/**
 * Organizational structure: Organization → Division → Property → Department, plus HUBs
 * and the organization's department catalog (plan.md sections 6.1 and 10, Phase 6a).
 */
@Module({
  controllers: [
    OrganizationsController,
    DivisionsController,
    PropertiesController,
    DepartmentsController,
    HubsController,
    OrgTreeController,
  ],
  providers: [
    OrganizationsService,
    DivisionsService,
    PropertiesService,
    PropertyDepartmentsService,
    DepartmentsService,
    HubsService,
    OrgTreeService,
  ],
  exports: [
    OrganizationsService,
    DivisionsService,
    PropertiesService,
    DepartmentsService,
    HubsService,
  ],
})
export class OrgModule {}
