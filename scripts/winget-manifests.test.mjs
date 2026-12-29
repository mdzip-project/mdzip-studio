import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { manifestsFor, plainNotes, submit, templateVersion } from './winget-manifests.mjs';

const base = path.join(import.meta.dirname, '..', 'winget', 'MDZip.Studio');
const read = (version) => Object.fromEntries(readdirSync(path.join(base, version))
  .map((name) => [name, readFileSync(path.join(base, version, name), 'utf8')]));
const INSTALLER = 'MDZip.Studio.installer.yaml';
const LOCALE = 'MDZip.Studio.locale.en-US.yaml';
const next = (over = {}) => manifestsFor({
  files: read('1.11.0'), from: '1.11.0', version: '1.12.0', sha256: 'ab'.repeat(32), date: '2027-01-15',
  notes: 'Added\n- Costs $& and $1.\n\nFixed\n- A thing.', ...over,
});

describe('WinGet manifests', () => {
  it('starts from the version\'s own folder, or the newest before it', () => {
    const folders = ['1.4.0', '1.9.0', '1.11.0', 'notes'];
    expect(templateVersion(folders, '1.12.0')).toBe('1.11.0');
    expect(templateVersion(folders, '1.11.0')).toBe('1.11.0');
    expect(templateVersion(folders, '1.10.1')).toBe('1.9.0');
    expect(() => templateVersion(folders, '1.0.0')).toThrow();
  });

  it('keeps both scopes and their switches', () => {
    const switches = (text) => text.match(/^\s*(- Architecture|Scope|Silent|SilentWithProgress|Custom|ElevationRequirement|ProductCode|- ProductCode):.*$/gm);
    const made = next()[INSTALLER];
    expect(switches(made)).toEqual(switches(read('1.11.0')[INSTALLER].replace(/\r\n/g, '\n')));
    expect(made).toContain('Scope: machine');
    expect(made).toContain('/S /allusers /mdzipExplorerIntegration');
  });

  it('changes the version, URLs, checksum, date and notes everywhere', () => {
    const made = next();
    for (const text of Object.values(made)) {
      expect(text).toContain('\nPackageVersion: 1.12.0\n');
      expect(text).not.toContain('1.11.0');
      expect(text).toMatch(/^# Made by .*\n# yaml-language-server: /);
    }
    expect(made[INSTALLER].match(/InstallerSha256: (AB){32}$/gm)).toHaveLength(2);
    expect(made[INSTALLER]).toContain('\nReleaseDate: 2027-01-15\n');
    expect(made[LOCALE]).toContain('ReleaseNotes: |-\n  Added\n  - Costs $& and $1.\n\n  Fixed\n  - A thing.\nReleaseNotesUrl: https://github.com/mdzip-project/mdzip-studio/releases/tag/v1.12.0\n');
  });

  it('uses a version\'s own files as written, but for the checksum and date', () => {
    const own = read('1.11.0');
    const made = next({ from: '1.11.0', version: '1.11.0', notes: '' });
    expect(made[LOCALE]).toBe(own[LOCALE].replace(/\r\n/g, '\n'));
    expect(made[INSTALLER].match(/InstallerSha256: (AB){32}$/gm)).toHaveLength(2);
  });

  it('refuses manifests that lost a scope, as 1.9.1\'s did', () => {
    const files = read('1.11.0');
    files[INSTALLER] = files[INSTALLER].replace('Scope: machine', 'Scope: user');
    expect(() => next({ files })).toThrow('machine scope is missing');
  });

  it('writes the changelog as plain text, without what is only for Mac or Linux', () => {
    const notes = plainNotes('### Added\r\n\r\n- **Open** `.md` files ([docs](https://x.y)).\r\n- On Linux, a thing.\r\n\r\n### Changed\r\n\r\n- On Mac, a thing.\r\n\r\n### Fixed\r\n\r\n- On Windows, another.\r\n');
    expect(notes).toBe('Added\n- Open .md files (docs).\n\nFixed\n- On Windows, another.');
    expect(plainNotes(`### Added\n\n${'- A long line of notes.\n'.repeat(900)}`).length).toBeLessThanOrEqual(10000);
  });

  it('submits the three files in one commit, from the token\'s fork', () => {
    const calls = [];
    submit('1.11.0', path.join(base, '1.11.0'), (endpoint, body) => {
      calls.push([endpoint, body]);
      return { login: 'someone', object: { sha: 'master-sha' }, tree: { sha: 'tree-sha' }, sha: `sha-${calls.length}`, html_url: 'https://example.test/1' };
    });
    const sent = (end) => calls.filter(([endpoint, body]) => body && endpoint.endsWith(end));
    const [[treeAt, tree]] = sent('/git/trees');
    expect(treeAt).toBe('repos/someone/winget-pkgs/git/trees');
    expect(tree.base_tree).toBe('tree-sha');
    expect(tree.tree.map((file) => file.path)).toEqual(Object.keys(read('1.11.0')).map((name) => `manifests/m/MDZip/Studio/1.11.0/${name}`));
    expect(sent('/git/commits')[0][1].parents).toEqual(['master-sha']);
    expect(sent('/git/blobs').map(([, blob]) => Buffer.from(blob.content, 'base64').toString())).toEqual(Object.values(read('1.11.0')));
    const [[pullAt, pull]] = sent('/pulls');
    expect(pullAt).toBe('repos/microsoft/winget-pkgs/pulls');
    expect(pull.title).toBe('New version: MDZip.Studio version 1.11.0');
    expect(pull.head).toBe(`someone:${sent('/git/refs')[0][1].ref.replace('refs/heads/', '')}`);
  });
});
