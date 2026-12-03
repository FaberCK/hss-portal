import { type SubsystemManifest } from '@portal/shared';

/**
 * Template manifest. Copy `_template/` to `<key>/`, rename the files and identifiers, and
 * replace `template` with your key everywhere (also in every i18n key). See README.md.
 */
export const TEMPLATE_MANIFEST: SubsystemManifest = {
  key: 'template',
  nameKey: 'subsystems.template.name',
  descriptionKey: 'subsystems.template.description',
  icon: 'box',
  basePath: '/s/template',
  permissions: [
    { code: 'items.read', nameKey: 'subsystems.template.permissions.itemsRead' },
    { code: 'items.write', nameKey: 'subsystems.template.permissions.itemsWrite' },
  ],
  defaultRoles: [
    { code: 'viewer', nameKey: 'subsystems.template.roles.viewer', permissions: ['items.read'] },
    {
      code: 'manager',
      nameKey: 'subsystems.template.roles.manager',
      permissions: ['items.read', 'items.write'],
    },
  ],
  supportedScopes: ['ORGANIZATION', 'DIVISION', 'PROPERTY', 'HUB', 'DEPARTMENT'],
};
