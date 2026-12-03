import { subsystemManifestSchema } from '@portal/shared';
import { describe, expect, it } from 'vitest';
import { TEMPLATE_MANIFEST } from './_template/template.manifest.js';
import { DEMO_MANIFEST } from './demo/demo.manifest.js';

describe('subsystem manifests', () => {
  it.each([
    ['demo', DEMO_MANIFEST],
    ['_template', TEMPLATE_MANIFEST],
  ])('%s is valid', (_name, manifest) => {
    expect(subsystemManifestSchema.safeParse(manifest).error).toBeUndefined();
  });

  it('rejects i18n keys outside the subsystem namespace and unknown role permissions', () => {
    const result = subsystemManifestSchema.safeParse({
      ...DEMO_MANIFEST,
      nameKey: 'common.name',
      defaultRoles: [{ code: 'x', nameKey: 'subsystems.demo.roles.x', permissions: ['nope'] }],
    });
    expect(result.success).toBe(false);
    const paths = result.error?.issues.map((i) => i.path.join('.'));
    expect(paths).toEqual(expect.arrayContaining(['nameKey', 'defaultRoles.0.permissions']));
  });

  it('requires basePath to match the key', () => {
    expect(
      subsystemManifestSchema.safeParse({ ...DEMO_MANIFEST, basePath: '/s/other' }).success,
    ).toBe(false);
  });
});
