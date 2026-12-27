const fs = require('fs');
const path = require('path');

// electron-builder's afterPack hook: puts the Quick Look preview into the Mac
// app, after its two architectures are merged and before the app is signed.
//
// The extension arrives signed with its own entitlements, and must stay so:
// macOS silently ignores it without them. electron-builder leaves
// Contents/PlugIns alone when it signs; scripts/verify-mac-build.sh checks.
module.exports = async function addQuickLook({ electronPlatformName, appOutDir, packager }) {
  if (electronPlatformName !== 'darwin') return;
  // One architecture of a universal app, before the merge.
  if (appOutDir.endsWith('-temp')) return;

  const extension = path.join(__dirname, '..', 'build', 'quick-look', 'MDZipPreview.appex');
  if (!fs.existsSync(extension)) {
    throw new Error(`No Quick Look preview at ${extension}. Run "npm run build:quick-look" first.`);
  }
  const app = path.join(appOutDir, `${packager.appInfo.productFilename}.app`);
  fs.cpSync(extension, path.join(app, 'Contents', 'PlugIns', 'MDZipPreview.appex'), { recursive: true });
};
