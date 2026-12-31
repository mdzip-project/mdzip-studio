const fs = require('fs');
const path = require('path');

// electron-builder's afterPack hook: puts the Quick Look preview, the thumbnails and
// the Spotlight importer into the Mac app, after its two architectures are merged and before the app is signed.
//
// The extensions arrive signed with their own entitlements, and must stay so:
// macOS silently ignores them without those. electron-builder leaves
// Contents/PlugIns alone when it signs; scripts/verify-mac-build.sh checks.
module.exports = async function addQuickLook({ electronPlatformName, appOutDir, packager }) {
  if (electronPlatformName !== 'darwin') return;
  // One architecture of a universal app, before the merge.
  if (appOutDir.endsWith('-temp')) return;

  const app = path.join(appOutDir, `${packager.appInfo.productFilename}.app`);
  for (const [name, folder] of [
    ['MDZipPreview.appex', 'PlugIns'],
    ['MDZipThumbnails.appex', 'PlugIns'],
    ['MDZip.mdimporter', 'Library/Spotlight'],
  ]) {
    const extension = path.join(__dirname, '..', 'build', 'quick-look', name);
    if (!fs.existsSync(extension)) {
      throw new Error(`No Quick Look extension at ${extension}. Run "npm run build:quick-look" first.`);
    }
    fs.cpSync(extension, path.join(app, 'Contents', folder, name), { recursive: true });
  }
};
