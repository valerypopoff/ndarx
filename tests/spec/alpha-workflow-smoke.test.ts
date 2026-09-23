import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

import { alphaWorkflowSmokeSource } from '../../scripts/alpha-workflow-smoke.mjs';

describe('packed alpha workflow smoke', () => {
  it('checks the installed binding identity when a retained source is supplied', () => {
    const revision = 'a'.repeat(40);
    expect(alphaWorkflowSmokeSource({ expectedTier: 'native', expectedBuildIdentity: revision }))
      .toContain(`assert.equal(np.showRuntime().package.buildIdentity, "${revision}");`);
    expect(alphaWorkflowSmokeSource({ expectedTier: 'wasm', expectedWasmFlavor: 'scalar', expectedBuildIdentity: revision }))
      .toContain(`assert.equal(np.showRuntime().package.buildIdentity, "${revision}");`);
    expect(alphaWorkflowSmokeSource({ expectedTier: 'native' }))
      .not.toContain('np.showRuntime().package.buildIdentity');
    expect(() => runInNewContext(
      alphaWorkflowSmokeSource({ expectedTier: 'native', expectedBuildIdentity: revision }),
      {
        require: (name: string) => name === 'node:assert/strict'
          ? assert
          : { tier: 'native', showRuntime: () => ({ package: { buildIdentity: 'b'.repeat(40) } }) },
      },
    )).toThrow(/Expected values to be strictly equal/);
  });
});
