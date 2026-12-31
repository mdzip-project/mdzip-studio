import { describe, expect, it } from 'vitest';
import { changelogSection, downloadsTable, startingNotes, withDownloads } from './release-downloads.mjs';

const assets = [
  'latest.yml', 'latest-mac.yml', 'latest-linux.yml',
  'MDZip-Studio-1.9.1-portable.exe', 'MDZip-Studio-1.9.1-portable.zip',
  'MDZip-Studio-1.9.1-universal.dmg', 'MDZip-Studio-1.9.1-universal.dmg.blockmap',
  'MDZip-Studio-1.9.1-universal.zip', 'MDZip-Studio-1.9.1-universal.zip.blockmap',
  'MDZip-Studio-1.9.1.AppImage', 'MDZip-Studio-1.9.1.deb', 'MDZip-Studio-1.9.1.rpm',
  'MDZip-Studio-Setup-1.9.1.exe', 'MDZip-Studio-Setup-1.9.1.exe.blockmap', 'SHA256SUMS.txt',
];

describe('release downloads table', () => {
  it('describes each download, installer first, and links to it', () => {
    const table = downloadsTable('v1.9.1', assets);
    const files = table.split('\n').filter((line) => line.startsWith('| [')).map((line) => line.match(/\[([^\]]+)\]/)[1]);
    expect(files).toEqual([
      'MDZip-Studio-Setup-1.9.1.exe', 'MDZip-Studio-1.9.1-portable.exe', 'MDZip-Studio-1.9.1-portable.zip',
      'MDZip-Studio-1.9.1-universal.dmg', 'MDZip-Studio-1.9.1-universal.zip',
      'MDZip-Studio-1.9.1.AppImage', 'MDZip-Studio-1.9.1.deb', 'MDZip-Studio-1.9.1.rpm', 'SHA256SUMS.txt',
    ]);
    expect(table).toContain('(https://github.com/mdzip-project/mdzip-studio/releases/download/v1.9.1/MDZip-Studio-Setup-1.9.1.exe)');
    expect(table).toMatch(/\.yml` files \| \| Used by automatic updates/);
    expect(table).toContain('Source code');
  });

  it('still lists a file it has no description for', () => {
    expect(downloadsTable('v2.0.0', ['MDZip-Studio-2.0.0-arm64.exe'])).toContain('[MDZip-Studio-2.0.0-arm64.exe]');
  });

  it('replaces only its own part of the notes', () => {
    const first = withDownloads('### Fixed\n- A thing.', downloadsTable('v1.9.1', ['SHA256SUMS.txt']));
    expect(first.startsWith('### Fixed\n- A thing.\n\n<!-- downloads -->')).toBe(true);
    const edited = first.replace('A thing.', 'A thing, reworded.') + '\nA line after.\n';
    const again = withDownloads(edited, downloadsTable('v1.9.1', assets));
    expect(again).toContain('A thing, reworded.');
    expect(again).toContain('A line after.');
    expect(again.match(/<!-- downloads -->/g)).toHaveLength(1);
    expect(again).toContain('portable.zip');
  });

  it('takes the version\'s CHANGELOG section', () => {
    const changelog = '# Changelog\n\n## [Unreleased]\n\n## [1.9.1] - 2026-12-02\n\n### Fixed\n- A thing.\n\n## [1.9.0] - 2026-11-30\n- Old.\n';
    expect(changelogSection(changelog, '1.9.1')).toBe('### Fixed\n- A thing.');
    expect(changelogSection(changelog, '3.0.0')).toBe('');
  });

  it('starts a beta\'s notes with what is unreleased so far', () => {
    const changelog = '## [Unreleased]\n\n### Added\n- New.\n\n## [1.11.0] - 2026-12-28\n- Old.\n';
    expect(startingNotes(changelog, '1.12.0-beta.1')).toBe('### Added\n- New.');
    expect(startingNotes(changelog, '1.11.0')).toBe('- Old.');
    expect(startingNotes(changelog, '1.12.0')).toBe('');
  });
});
