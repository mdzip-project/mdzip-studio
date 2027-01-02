const { createUpdateState, markdownNotes, menuUpdateOf, releaseNotesOf, releaseUrl } = require('./update-state');

describe('release notes', () => {
  it("leave out betas' notes for a full release, and keep them for a beta", () => {
    const releaseNotes = [{ version: '1.12.0', note: 'All' }, { version: '1.12.0-beta.1', note: 'Some' }];
    expect(releaseNotesOf({ version: '1.12.0', releaseNotes }).map((n) => n.version)).toEqual(['1.12.0']);
    expect(releaseNotesOf({ version: '1.12.0-beta.1', releaseNotes: releaseNotes.slice(1) })).toHaveLength(1);
  });

  it('are one entry per version since this one', () => {
    expect(releaseNotesOf({ version: '1.12.0', releaseNotes: [{ version: '1.12.0', note: '<p>New</p>' }, { version: '1.11.1', note: null }, { version: '1.11.0', note: '<p>Old</p>' }] }))
      .toEqual([{ version: '1.12.0', format: 'html', text: '<p>New</p>' }, { version: '1.11.0', format: 'html', text: '<p>Old</p>' }]);
  });

  it('can be one string, or missing', () => {
    expect(releaseNotesOf({ version: '1.12.0', releaseNotes: '<p>New</p>' })).toEqual([{ version: '1.12.0', format: 'html', text: '<p>New</p>' }]);
    expect(releaseNotesOf({ version: '1.12.0' })).toEqual([]);
    expect(markdownNotes('1.12.0', '## New')).toEqual([{ version: '1.12.0', format: 'markdown', text: '## New' }]);
    expect(markdownNotes('1.12.0', null)).toEqual([]);
  });

  it('leave out the table of downloads', () => {
    expect(releaseNotesOf({ version: '1.12.0', releaseNotes: '<p>New</p>\n\n<h2>Which file do I need?</h2>\n<table></table>' })[0].text).toBe('<p>New</p>');
    expect(markdownNotes('1.12.0', '- New\r\n\r\n## Which file do I need?\r\n| File |')[0].text).toBe('- New');
  });

  it('link to the release on GitHub', () => {
    expect(releaseUrl('1.12.0')).toBe('https://github.com/mdzip-project/mdzip-studio/releases/tag/v1.12.0');
  });
});

describe('update state', () => {
  it('goes from a check to a download to ready, telling windows each time', () => {
    const seen = [];
    const updates = createUpdateState({ supported: true, onChange: (state) => seen.push(`${state.status} ${state.percent}`) });
    updates.checking();
    updates.available('1.12.0', []);
    updates.downloading();
    updates.progress(41.7);
    updates.progress(41.9); // the same whole number: nothing new to show
    updates.downloaded();
    expect(seen).toEqual(['checking 0', 'available 0', 'downloading 0', 'downloading 41', 'downloaded 100']);
    expect(updates.get()).toMatchObject({ version: '1.12.0', url: releaseUrl('1.12.0') });
  });

  it('never checks or downloads twice at once', () => {
    const updates = createUpdateState({ supported: true });
    expect([updates.canCheck(), updates.canDownload()]).toEqual([true, false]);
    updates.checking();
    expect(updates.canCheck()).toBe(false);
    updates.available('1.12.0', []);
    expect([updates.canCheck(), updates.canDownload()]).toEqual([true, true]);
    updates.downloading();
    expect([updates.canCheck(), updates.canDownload()]).toEqual([false, false]);
    updates.downloaded();
    expect([updates.canCheck(), updates.canDownload()]).toEqual([false, false]);
  });

  it('offers the full release before a beta, until the next check', () => {
    const updates = createUpdateState({ supported: true });
    updates.available('1.12.0-beta.8', [{ version: '1.12.0-beta.8', format: 'markdown', text: 'New' }]);
    updates.backTo('1.11.0');
    expect(updates.get()).toMatchObject({ status: 'available', kind: 'install', back: true, version: '1.11.0', url: releaseUrl('1.11.0'), notes: [] });
    updates.downloading();
    updates.failed(new Error('offline'));
    expect(updates.get()).toMatchObject({ status: 'available', back: true, version: '1.11.0' });
    updates.checking();
    expect(updates.get().back).toBe(false);
    updates.backTo('1.11.0');
    updates.available('1.12.0', []);
    expect(updates.get().back).toBe(false);
    updates.backTo('1.11.0');
    updates.unchecked();
    expect(updates.get()).toMatchObject({ status: 'idle', back: false, version: null });
  });

  it("goes back with a .dmg over a Homebrew install, which Homebrew can't do", () => {
    const updates = createUpdateState({ supported: true, kind: 'homebrew' });
    updates.backTo('1.11.0');
    expect(updates.get().kind).toBe('mac');
    updates.available('1.12.0', []);
    expect(updates.get().kind).toBe('homebrew');
  });

  it('keeps the update after a failed download, and says why', () => {
    const updates = createUpdateState({ supported: true });
    updates.available('1.12.0', []);
    updates.downloading();
    updates.failed(new Error('net::ERR_FAILED\n    at stack'));
    expect(updates.get()).toMatchObject({ status: 'available', version: '1.12.0', message: 'net::ERR_FAILED' });
  });

  it('says a check failed, but not over a finished download', () => {
    const updates = createUpdateState({ supported: true });
    updates.checking();
    updates.failed(new Error('offline'));
    expect(updates.get()).toMatchObject({ status: 'error', message: 'offline' });
    updates.available('1.12.0', []);
    updates.downloading();
    updates.downloaded();
    updates.failed(new Error('late'));
    expect(updates.get().status).toBe('downloaded');
  });

  it('says an install failed, and clears that on another try', () => {
    const updates = createUpdateState({ supported: true, asksPassword: true });
    updates.available('1.12.0', []);
    updates.downloading();
    updates.downloaded();
    updates.installing();
    expect(updates.get().installFailed).toBe(false);
    updates.failed(new Error('Command pkexec exited with code 126'));
    expect(updates.get()).toMatchObject({ status: 'downloaded', installFailed: true, message: 'Command pkexec exited with code 126' });
    updates.installing();
    expect(updates.get()).toMatchObject({ status: 'downloaded', installFailed: false, message: null });
  });

  it('checks by itself only while that is on, and still when asked', () => {
    const updates = createUpdateState({ supported: true });
    expect(updates.canCheckAutomatically()).toBe(true);
    updates.setAutomatic(false);
    expect([updates.canCheckAutomatically(), updates.canCheck()]).toEqual([false, true]);
    updates.setAutomatic(true);
    updates.checking();
    expect(updates.canCheckAutomatically()).toBe(false);
  });

  it('can forget what a check found, keeping the choices', () => {
    const updates = createUpdateState({ supported: true });
    updates.setAutomatic(false);
    updates.setBeta(true);
    updates.checking();
    updates.available('1.12.0-beta.2', [{ version: '1.12.0-beta.2', format: 'html', text: 'New' }]);
    updates.unchecked();
    expect(updates.get()).toMatchObject({ status: 'idle', version: null, url: null, notes: [], automatic: false, beta: true });
  });

  it('tells the menus about a newer version until it is installed', () => {
    const updates = createUpdateState({ supported: true });
    const shown = () => menuUpdateOf(updates.get(), '1.11.0');
    expect(shown()).toBeNull();
    updates.available('1.12.0', []);
    expect(shown()).toEqual({ version: '1.12.0', stage: 'available' });
    updates.checking(); // a later check, and one that fails
    expect(shown()).toEqual({ version: '1.12.0', stage: 'available' });
    updates.failed(new Error('offline'));
    expect(shown()).toEqual({ version: '1.12.0', stage: 'available' });
    updates.available('1.12.0', []);
    updates.downloading();
    expect(shown().stage).toBe('downloading');
    updates.failed(new Error('offline'));
    expect(shown().stage).toBe('available');
    updates.downloading();
    updates.downloaded();
    expect(shown()).toEqual({ version: '1.12.0', stage: 'downloaded' });
  });

  it('leaves going back to a full release out of the menus', () => {
    const updates = createUpdateState({ supported: true });
    updates.available('1.12.0-beta.9', []);
    updates.current();
    expect(menuUpdateOf(updates.get(), '1.12.0-beta.8')).toBeNull();
    updates.backTo('1.11.0');
    expect(menuUpdateOf(updates.get(), '1.12.0-beta.8')).toBeNull();
    updates.downloading();
    expect(menuUpdateOf(updates.get(), '1.12.0-beta.8')).toBeNull();
  });

  it('is unavailable outside an installed build', () => {
    const updates = createUpdateState({ supported: false });
    expect(updates.get().status).toBe('unavailable');
    expect(updates.canCheck()).toBe(false);
  });

  it('gives one update its own kind, and the next the usual one', () => {
    const updates = createUpdateState({ supported: true, kind: 'homebrew' });
    updates.available('1.12.0-beta.1', [], 'mac');
    expect(updates.get().kind).toBe('mac');
    updates.available('1.12.0', []);
    expect(updates.get().kind).toBe('homebrew');
  });
});
