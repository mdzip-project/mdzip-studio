const fs = require('fs');
const path = require('path');

// The files the .deb and .rpm install outside /opt/MDZip Studio, staged in
// build/linux-root as they go on disk; `deb.fpm` and `rpm.fpm` in
// package.json map that folder to /. They are:
//
// - the .mdz file type, with MDZip's own file icon (build/linux);
// - the GNOME Files preview: mdzip-linux-prev's plugin for Sushi, GNOME's
//   previewer (GNOME 51 or later), in /usr/lib/sushi/plugins-1. Its folder
//   also holds the viewer for Sushi 50 and earlier (sushi50.js) and the
//   small loader that Studio's System Integration copies to the user's
//   ~/.local/share/sushi/viewers to turn it on (sushi50-loader.js); Sushi 51
//   loads only the .js files directly in plugins-1;
// - thumbnails: the same repo's thumbnailer, /usr/bin/mdzip-thumbnailer,
//   which GNOME Files, Nemo and Thunar run through
//   /usr/share/thumbnailers/mdzip.thumbnailer;
// - the Nemo preview (Space in Nemo, on Linux Mint's Cinnamon): the same
//   repo's viewer for nemo-preview, in /usr/share/nemo-preview/js/viewers,
//   with its shared files in /usr/share/nemo-preview/mdzip-preview. Without
//   nemo-preview it does nothing.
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
// The files both previewers share, in plugin/mdzip-preview.
const sharedFiles = ['core.js', 'host.js', 'preview.js', 'mermaid.min.js'];
const pluginFiles = [
  'mdzip-preview.js',
  ...sharedFiles.map((file) => `mdzip-preview/${file}`),
  'mdzip-preview/sushi50.js',
];
const sushi50Loader = path.join(linuxPrev, 'sushi-viewers', 'mdzip.js');
const nemoViewer = path.join(linuxPrev, 'nemo', 'mdzip.js');
const thumbnailer = path.join(linuxPrev, 'thumbnailer', 'mdzip-thumbnailer');
const thumbnailerEntry = path.join(linuxPrev, 'thumbnailer', 'mdzip.thumbnailer');
for (const file of [...pluginFiles.map((file) => path.join(plugin, file)), sushi50Loader, nemoViewer, thumbnailer, thumbnailerEntry]) {
  if (!fs.existsSync(file)) {
    throw new Error(
      `MDZip's Linux preview files not found: no ${file}. `
      + 'Set MDZIP_LINUX_PREV_DIR to the mdzip-linux-prev repository.'
    );
  }
}

const output = path.join(root, 'build', 'linux-root');
fs.rmSync(output, { recursive: true, force: true });

function copy(from, to, mode = 0o644) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  fs.chmodSync(to, mode);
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
copy(sushi50Loader, path.join(output, 'usr', 'lib', 'sushi', 'plugins-1', 'mdzip-preview', 'sushi50-loader.js'));
copy(thumbnailer, path.join(output, 'usr', 'bin', 'mdzip-thumbnailer'), 0o755);
copy(thumbnailerEntry, path.join(output, 'usr', 'share', 'thumbnailers', 'mdzip.thumbnailer'));
const nemoPreview = path.join(output, 'usr', 'share', 'nemo-preview');
copy(nemoViewer, path.join(nemoPreview, 'js', 'viewers', 'mdzip.js'));
for (const file of sharedFiles) {
  copy(path.join(plugin, 'mdzip-preview', file), path.join(nemoPreview, 'mdzip-preview', file));
}

console.log(`Linux system files staged in ${output}`);
