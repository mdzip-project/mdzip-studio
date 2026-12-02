const path = require('path');

// The folder the portable version keeps its data beside, or null when this is
// an installed Studio (or not Windows). Two portable versions:
//
// - The portable .exe (electron-builder's "portable" target) unpacks itself
//   to a temp folder on each start and sets PORTABLE_EXECUTABLE_DIR to the
//   folder the .exe is in.
// - The portable .zip is the same app, unzipped once into a folder of its
//   own. It's told from an installed copy by what the installer adds: an
//   installed Studio has "Uninstall MDZip Studio.exe" beside it, and an
//   unzipped one doesn't.
function portableDirFor({ platform, env, isPackaged, execPath, exists, productName = 'MDZip Studio' }) {
  if (platform !== 'win32') return null;
  if (env.PORTABLE_EXECUTABLE_DIR) return env.PORTABLE_EXECUTABLE_DIR;
  if (!isPackaged) return null;
  const dir = path.win32.dirname(execPath);
  return exists(path.win32.join(dir, `Uninstall ${productName}.exe`)) ? null : dir;
}

module.exports = { portableDirFor };
