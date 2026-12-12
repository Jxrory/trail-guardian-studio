import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function read(relativePath: string): string {
  return readFileSync(new URL(`../../${relativePath}`, import.meta.url), 'utf8');
}

describe('release version consistency', () => {
  it('keeps VERSION, package.json and CHANGELOG in sync', () => {
    const version = read('VERSION').trim();
    const pkg = JSON.parse(read('package.json')) as { version: string };
    const changelog = read('CHANGELOG.md');

    expect(version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(version).toBe(pkg.version);
    expect(changelog).toContain(`## [${version}]`);
  });
});
