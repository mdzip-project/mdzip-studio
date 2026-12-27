const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

// The Quick Look preview for Finder: an app extension built from
// mdzip-mac-prev (Swift), universal and signed with its own entitlements.
// scripts/add-quick-look.cjs puts it into the packaged app. macOS only.
if (process.platform !== 'darwin') {
  console.log(`Skipping the Quick Look preview on ${process.platform}.`);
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
    `MDZip's Quick Look preview not found: no ${buildScript}. `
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
fs.cpSync(path.join(macPrev, 'build', 'MDZipPreview.appex'), path.join(output, 'MDZipPreview.appex'), { recursive: true });
console.log(`Quick Look preview copied to ${output}`);
