import { type SubsystemManifest } from '@portal/shared';

/**
 * Manifest of the `demo` subsystem: the smallest useful example of the contract
 * (plan.md section 5.2) and the fixture of the grant tests. Enabled with
 * `ENABLE_DEMO_SUBSYSTEM=true`.
 */
export const DEMO_MANIFEST: SubsystemManifest = {
  key: 'demo',
  nameKey: 'subsystems.demo.name',
  descriptionKey: 'subsystems.demo.description',
  icon: 'flask-conical',
  basePath: '/s/demo',
  permissions: [
    { code: 'notes.read', nameKey: 'subsystems.demo.permissions.notesRead' },
    { code: 'notes.write', nameKey: 'subsystems.demo.permissions.notesWrite' },
  ],
  defaultRoles: [
    { code: 'viewer', nameKey: 'subsystems.demo.roles.viewer', permissions: ['notes.read'] },
    {
      code: 'editor',
      nameKey: 'subsystems.demo.roles.editor',
      permissions: ['notes.read', 'notes.write'],
    },
  ],
  supportedScopes: ['ORGANIZATION', 'DIVISION', 'PROPERTY', 'HUB', 'DEPARTMENT'],
};
