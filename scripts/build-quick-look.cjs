const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

// The Quick Look preview and the thumbnails for Finder, two app extensions,
// and the importer that lets Spotlight search inside .mdz files. Built from
// mdzip-mac-prev (Swift), universal and signed, the extensions with their own
// entitlements. scripts/add-quick-look.cjs puts them into the packaged app.
// macOS only.
if (process.platform !== 'darwin') {
  console.log(`Skipping the Quick Look extensions on ${process.platform}.`);
  process.exit(0);
}

const root = path.resolve(__dirname, '..');
const macPrev = path.resolve(
  process.env.MDZIP_MAC_PREV_DIR || path.join(root, '..', 'mdzip-mac-prev')
);
const buildScript = path.join(macPrev, 'scripts', 'build.sh');
const output = path.join(root, 'build', 'quick-look');

if (!fs.existsSync(buildScript)) {
  throw new Error(
    `MDZip's Quick Look extensions not found: no ${buildScript}. `
    + 'Set MDZIP_MAC_PREV_DIR to the mdzip-mac-prev repository.'
  );
}

const { version, build } = require('../package.json');
const result = spawnSync('bash', [buildScript], {
  cwd: macPrev,
  stdio: 'inherit',
  env: { ...process.env, HOST_BUNDLE_ID: build.appId, HOST_VERSION: version },
});
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);

fs.rmSync(output, { recursive: true, force: true });
for (const name of ['MDZipPreview.appex', 'MDZipThumbnails.appex', 'MDZip.mdimporter']) {
  fs.cpSync(path.join(macPrev, 'build', name), path.join(output, name), { recursive: true });
}
console.log(`Quick Look extensions copied to ${output}`);
