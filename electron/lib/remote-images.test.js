const fs = require('fs');
const os = require('os');
const path = require('path');
const { DEFAULT_SETTINGS, allowImageRequest, isValidViewSetting, loadSettings, saveSettings } = require('./remote-images');

describe('allowImageRequest', () => {
  it('loads https images only while remote images are on', () => {
    expect(allowImageRequest('https://example.com/logo.png', { remoteImages: true })).toBe(true);
    expect(allowImageRequest('https://example.com/logo.png', { remoteImages: false })).toBe(false);
  });

  it('never loads plain http images (spec §9.2)', () => {
    expect(allowImageRequest('http://example.com/logo.png', { remoteImages: true })).toBe(false);
  });

  it("always allows the app's own origin, so the dev server keeps working", () => {
    const appOrigin = 'http://localhost:4300';
    expect(allowImageRequest('http://localhost:4300/assets/icon.png', { remoteImages: false, appOrigin })).toBe(true);
    expect(allowImageRequest('http://localhost:9999/x.png', { remoteImages: true, appOrigin })).toBe(false);
  });

  it('leaves local schemes alone and refuses unparseable URLs', () => {
    expect(allowImageRequest('file:///C:/app/icon.png', { remoteImages: false })).toBe(true);
    expect(allowImageRequest('data:image/png;base64,AAAA', { remoteImages: false })).toBe(true);
    expect(allowImageRequest('not a url', { remoteImages: true })).toBe(false);
  });
});

describe('settings file', () => {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-settings-'));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('defaults to remote images on, System colors, the default page width and a closed outline on the right when there is no file', () => {
    expect(loadSettings(path.join(dir, 'missing.json'))).toEqual({ remoteImages: true, colorScheme: 'system', previewWidth: 'default', outlineVisible: false, outlinePosition: 'right', outlineWidth: null, documentStyles: true, recentPreviews: true, updateChecks: true, betaUpdates: null, trustedFolders: [] });
  });

  it('round-trips and keeps unknown keys', () => {
    const file = path.join(dir, 'settings.json');
    saveSettings(file, { remoteImages: false, colorScheme: 'dark', previewWidth: 'full', theme: 'dark' });
    expect(loadSettings(file)).toEqual({ remoteImages: false, colorScheme: 'dark', previewWidth: 'full', outlineVisible: false, outlinePosition: 'right', outlineWidth: null, documentStyles: true, recentPreviews: true, updateChecks: true, betaUpdates: null, trustedFolders: [], theme: 'dark' });
    saveSettings(file, { outlineVisible: true, outlinePosition: 'left', outlineWidth: 320 });
    expect(loadSettings(file)).toMatchObject({ outlineVisible: true, outlinePosition: 'left', outlineWidth: 320 });
  });

  it('ignores a corrupt file or a wrong type', () => {
    const file = path.join(dir, 'settings.json');
    fs.writeFileSync(file, '{ nope');
    expect(loadSettings(file)).toEqual({ ...DEFAULT_SETTINGS });
    fs.writeFileSync(file, '{"remoteImages": "no", "colorScheme": "blue", "previewWidth": 900, "outlineVisible": "yes", "outlinePosition": "top", "outlineWidth": -5, "documentStyles": "no"}');
    expect(loadSettings(file)).toEqual({ ...DEFAULT_SETTINGS });
  });
});

describe('isValidViewSetting', () => {
  it('accepts only the editor menu choices for the two view settings', () => {
    expect(isValidViewSetting('colorScheme', 'system')).toBe(true);
    expect(isValidViewSetting('previewWidth', 'wide')).toBe(true);
    expect(isValidViewSetting('colorScheme', 'wide')).toBe(false);
    expect(isValidViewSetting('previewWidth', 900)).toBe(false);
    expect(isValidViewSetting('remoteImages', true)).toBe(false);
    expect(isValidViewSetting('outlineVisible', true)).toBe(true);
    expect(isValidViewSetting('documentStyles', false)).toBe(true);
    expect(isValidViewSetting('documentStyles', 'off')).toBe(false);
    expect(isValidViewSetting('outlineVisible', 'true')).toBe(false);
    expect(isValidViewSetting('outlinePosition', 'left')).toBe(true);
    expect(isValidViewSetting('outlinePosition', 'top')).toBe(false);
    expect(isValidViewSetting('outlineWidth', 320)).toBe(true);
    expect(isValidViewSetting('outlineWidth', 320.5)).toBe(false);
    expect(isValidViewSetting('outlineWidth', '320')).toBe(false);
    expect(isValidViewSetting('__proto__', 'x')).toBe(false);
  });

  it('checks for updates automatically unless that is turned off', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mdzip-updates-')), 'settings.json');
    fs.writeFileSync(file, '{"updateChecks":"no"}');
    expect(loadSettings(file).updateChecks).toBe(true);
    fs.writeFileSync(file, '{"updateChecks":false}');
    expect(loadSettings(file).updateChecks).toBe(false);
  });

  it('keeps Get beta versions unchosen until it is on or off', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mdzip-beta-')), 'settings.json');
    expect(loadSettings(file).betaUpdates).toBeNull();
    fs.writeFileSync(file, '{"betaUpdates":"yes"}');
    expect(loadSettings(file).betaUpdates).toBeNull();
    fs.writeFileSync(file, '{"betaUpdates":false}');
    expect(loadSettings(file).betaUpdates).toBe(false);
  });
});
