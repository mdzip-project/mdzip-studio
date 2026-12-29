import { describe, expect, it } from 'vitest';
import { NEW_ISSUE_URL, reportProblemDialog, reportProblemUrl, systemName } from './report-problem.js';

describe('report a problem', () => {
  it('says a GitHub account is needed, and that reports are public, before the browser opens', () => {
    const dialog = reportProblemDialog();
    expect(dialog.message).toContain('GitHub account');
    expect(dialog.detail).toContain('anyone can read');
    expect(dialog.buttons[dialog.cancelId]).toBe('Cancel');
  });

  it('opens a new Studio issue with the version and system filled in', () => {
    const url = new URL(reportProblemUrl({ studioVersion: '1.11.0', system: 'Windows 10.0.26300 (x64)' }));
    expect(url.origin + url.pathname).toBe(NEW_ISSUE_URL);
    expect([...url.searchParams.keys()]).toEqual(['body']);
    expect(url.searchParams.get('body')).toMatch(/^\*\*What happened\?\*\*\n[\s\S]*\nMDZip Studio 1\.11\.0, Windows 10\.0\.26300 \(x64\)$/);
    expect(reportProblemUrl({ studioVersion: '1.11.0', portable: true, system: 'x' })).toContain('portable');
  });

  it('names the system', () => {
    expect(systemName({ platform: 'darwin', version: '27.3.1', release: '26.3.0', arch: 'arm64' })).toBe('macOS 27.3.1 (arm64)');
    expect(systemName({ platform: 'linux', version: '6.1', release: '6.1.0', arch: 'x64', osRelease: 'ID=fedora\nPRETTY_NAME="Fedora Linux 45"\n' })).toBe('Fedora Linux 45 (x64)');
    expect(systemName({ platform: 'linux', version: '6.1', release: '6.1.0', arch: 'x64' })).toBe('Linux 6.1.0 (x64)');
  });
});
