import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPOS, refFor, updated } from './preview-versions.mjs';

const root = path.join(import.meta.dirname, '..');
const versions = JSON.parse(readFileSync(path.join(root, 'preview-versions.json'), 'utf8'));
const sha = (digit) => digit.repeat(40);

describe('preview versions', () => {
  it('records a full commit for each preview repo', () => {
    expect(Object.keys(versions).sort()).toEqual([...REPOS].sort());
    for (const repo of REPOS) expect(refFor(versions, repo)).toMatch(/^[0-9a-f]{40}$/);
  });

  it('refuses anything that could mean the newest commit', () => {
    for (const ref of ['', undefined, 'main', '18824b0']) {
      expect(() => refFor({ ...versions, 'mdzip-win-prev': ref }, 'mdzip-win-prev')).toThrow('no full commit id');
    }
    expect(() => refFor(versions, 'mdzip-prev')).toThrow('Unknown preview repo');
  });

  it('updates all three, or only the ones named', () => {
    expect(updated(versions, [], () => sha('a'))).toEqual(Object.fromEntries(REPOS.map((repo) => [repo, sha('a')])));
    expect(updated(versions, ['mdzip-mac-prev'], () => sha('b'))).toEqual({ ...versions, 'mdzip-mac-prev': sha('b') });
    expect(() => updated(versions, ['mdzip-prev'], () => sha('c'))).toThrow();
    expect(() => updated(versions, [], () => '')).toThrow();
  });

  it('is what every workflow checks out', () => {
    const folder = path.join(root, '.github', 'workflows');
    let found = 0;
    for (const name of readdirSync(folder)) {
      const text = readFileSync(path.join(folder, name), 'utf8').replace(/\r\n/g, '\n');
      for (const [, repo, ref] of text.matchAll(/repository: mdzip-project\/(mdzip-\w+-prev)\n\s+ref: (.*)/g)) {
        found += 1;
        expect(ref, `${name}: ${repo}`).toBe('${{ steps.preview.outputs.ref }}');
        expect(text).toContain(`ref=$(node scripts/preview-versions.mjs ref ${repo})`);
      }
      expect((text.match(/repository: mdzip-project\/mdzip-\w+-prev/g) ?? []).length, name)
        .toBe((text.match(/ref: \$\{\{ steps\.preview\.outputs\.ref \}\}/g) ?? []).length);
    }
    expect(found).toBe(4);
  });
});
