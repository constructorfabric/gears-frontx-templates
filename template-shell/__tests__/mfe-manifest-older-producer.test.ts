/**
 * The manifest generator refuses a build made by an older producer.
 *
 * An older producer's `mfe-manifest.json` carries no `exposes`: the manifest
 * never says which entries it serves, so a host could not bind its entries.
 * The generator stops with a message that tells the author to rebuild, instead
 * of publishing an aggregate no host can use. The fixture is a real older build
 * kept for the browser suite (`e2e/compat-older-producer.spec.ts`).
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const FIXTURE = resolve(__dirname, '..', '..', 'e2e', 'fixtures', 'old-producer-blank-mfe');
const GENERATOR = resolve(__dirname, '..', 'scripts', 'generate-mfe-manifests.ts');
const TSX = resolve(__dirname, '..', 'node_modules', '.bin', 'tsx');

let workspace: string;

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), 'older-producer-generator-'));
  const pkg = join(workspace, 'src-app', 'mfe_packages', 'old-blank-mfe');
  mkdirSync(join(pkg, 'dist'), { recursive: true });
  mkdirSync(join(workspace, 'public'));
  cpSync(join(FIXTURE, 'mfe.json'), join(pkg, 'mfe.json'));
  cpSync(join(FIXTURE, 'emitted', 'mfe-manifest.json'), join(pkg, 'dist', 'mfe-manifest.json'));
});

afterEach(() => {
  rmSync(workspace, { recursive: true, force: true });
});

describe('generate-mfe-manifests on an older producer build', () => {
  it("refuses a build whose manifest carries no 'exposes' and names the rebuild", () => {
    let stderr = '';
    try {
      execFileSync(TSX, [GENERATOR, '--base-url', 'http://localhost:3098'], {
        cwd: workspace,
        stdio: 'pipe',
        env: { ...process.env, FRONTX_INCLUDE_TEMPLATE_EXAMPLES: '1' },
      });
    } catch (error) {
      stderr = String((error as { stderr?: Buffer }).stderr ?? '');
    }
    expect(stderr).toContain("manifest carries no 'exposes'");
    expect(stderr).toContain('rebuild the package');
  });
});
