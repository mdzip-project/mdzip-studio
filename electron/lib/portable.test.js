const { portableDirFor } = require('./portable');

describe('portableDirFor', () => {
  const base = { platform: 'win32', env: {}, isPackaged: true, execPath: 'D:\\Apps\\MDZip Studio\\MDZip Studio.exe' };

  it('uses the folder of the portable .exe', () => {
    expect(portableDirFor({ ...base, env: { PORTABLE_EXECUTABLE_DIR: 'E:\\USB' }, execPath: 'C:\\Temp\\x\\MDZip Studio.exe', exists: () => false })).toBe('E:\\USB');
  });

  it('tells an unzipped copy from an installed one by the uninstaller beside it', () => {
    expect(portableDirFor({ ...base, exists: () => false })).toBe('D:\\Apps\\MDZip Studio');
    const seen = [];
    expect(portableDirFor({ ...base, exists: (file) => { seen.push(file); return true; } })).toBeNull();
    expect(seen).toEqual(['D:\\Apps\\MDZip Studio\\Uninstall MDZip Studio.exe']);
  });

  it('is never portable off Windows or when run from source', () => {
    expect(portableDirFor({ ...base, platform: 'darwin', exists: () => false })).toBeNull();
    expect(portableDirFor({ ...base, isPackaged: false, exists: () => false })).toBeNull();
  });
});
