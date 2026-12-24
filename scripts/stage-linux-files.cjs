const fs = require('fs');
const path = require('path');

// The files the .deb and .rpm install outside /opt/MDZip Studio, staged in
// build/linux-root as they go on disk; `deb.fpm` and `rpm.fpm` in
// package.json map that folder to /. They are:
//
// - the .mdz file type, with MDZip's own file icon (build/linux);
// - the GNOME Files preview: mdzip-linux-prev's plugin for Sushi, GNOME's
//   previewer (GNOME 51 or later), in /usr/lib/sushi/plugins-1. Earlier
//   GNOME versions, and other desktops, ignore it.
//
// Linux only, like the packages; the AppImage can't install system files.
if (process.platform !== 'linux') {
  console.log(`Skipping Linux system files on ${process.platform}.`);
  process.exit(0);
}

const root = path.resolve(__dirname, '..');
const linuxPrev = path.resolve(
  process.env.MDZIP_LINUX_PREV_DIR || path.join(root, '..', 'mdzip-linux-prev')
);
const plugin = path.join(linuxPrev, 'plugin');
const pluginFiles = [
  'mdzip-preview.js',
  'mdzip-preview/core.js',
  'mdzip-preview/preview.js',
  'mdzip-preview/mermaid.min.js',
];
for (const file of pluginFiles) {
  if (!fs.existsSync(path.join(plugin, file))) {
    throw new Error(
      `MDZip's Sushi plugin not found: no ${path.join(plugin, file)}. `
      + 'Set MDZIP_LINUX_PREV_DIR to the mdzip-linux-prev repository.'
    );
  }
}

const output = path.join(root, 'build', 'linux-root');
fs.rmSync(output, { recursive: true, force: true });

function copy(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  fs.chmodSync(to, 0o644);
}

copy(
  path.join(root, 'build', 'linux', 'mdzip-studio.xml'),
  path.join(output, 'usr', 'share', 'mime', 'packages', 'mdzip-studio.xml')
);
const icons = path.join(root, 'build', 'linux', 'icons');
for (const file of fs.readdirSync(icons)) {
  const size = path.basename(file, '.png');
  copy(
    path.join(icons, file),
    path.join(output, 'usr', 'share', 'icons', 'hicolor', size, 'mimetypes', 'application-vnd.mdzip+zip.png')
  );
}
for (const file of pluginFiles) {
  copy(path.join(plugin, file), path.join(output, 'usr', 'lib', 'sushi', 'plugins-1', file));
}

console.log(`Linux system files staged in ${output}`);
