const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

// The preview handler is a Windows shell (COM) component: one native DLL,
// mdz_win_prev.dll, built from mdzip-win-prev's Rust crate. It needs no
// runtime of its own (only Windows and the WebView2 runtime). It has no
// meaning on other platforms and is only bundled into the Windows build (see
// `win.extraResources` in package.json), so skip it elsewhere and
// `npm run build` works on Linux/macOS.
if (process.platform !== 'win32') {
  console.log(`Skipping Windows preview-handler build on ${process.platform}.`);
  process.exit(0);
}

const root = path.resolve(__dirname, '..');
const previewRoot = path.resolve(
  process.env.MDZIP_WIN_PREV_DIR || path.join(root, '..', 'mdzip-win-prev')
);
const buildScript = path.join(previewRoot, 'rust', 'build.ps1');
const built = path.join(previewRoot, 'rust', 'target', 'release', 'mdz_win_prev.dll');
const output = path.join(root, 'build', 'preview-handler');

if (!fs.existsSync(buildScript)) {
  throw new Error(
    `MDZip preview handler's Rust crate not found at ${path.dirname(buildScript)}. `
    + 'Set MDZIP_WIN_PREV_DIR to its repository root.'
  );
}

// build.ps1 picks the toolchain (rust-toolchain.toml) and runs cargo build --release.
const result = spawnSync(
  'powershell',
  ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', buildScript],
  { cwd: previewRoot, stdio: 'inherit' }
);

if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
if (!fs.existsSync(built)) {
  throw new Error(`Preview handler build did not produce ${built}.`);
}

fs.rmSync(output, { recursive: true, force: true });
fs.mkdirSync(output, { recursive: true });
fs.copyFileSync(built, path.join(output, 'mdz_win_prev.dll'));

console.log(`Preview handler copied to ${output}`);
