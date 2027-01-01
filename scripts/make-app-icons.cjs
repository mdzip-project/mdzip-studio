// Makes Studio's app icon files from the drawings in build/icon-src:
//   studio-icon.svg     32 pixels and up
//   studio-icon-24.svg  24 pixels: Windows' taskbar, or a title bar at 150%
//   studio-icon-20.svg  20 pixels: a title bar at 125%
//   studio-icon-16.svg  16 pixels
// The small ones are drawn to whole pixels, and 20 and 24 leave out the arrow.
// and the installer's side picture from installer-sidebar.svg (run it on
// Windows, which has the font the picture uses).
//
//   npx electron scripts/make-app-icons.cjs
//
// These are Studio's own icons. .mdz files keep the MDZip mark
// (build/file-icons, build/mdz.icns, build/linux/icons).
const { app, BrowserWindow } = require('electron');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..');
const at = (...parts) => path.join(root, ...parts);
const drawing = (size) => (size <= 24 ? `studio-icon-${size}.svg` : 'studio-icon.svg');

// Mac app icons leave a margin around the tile, so they match others in the Dock.
const MAC_SCALE = 0.875;

function ico(pngs) {
  const header = Buffer.alloc(6 + 16 * pngs.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  let offset = header.length;
  pngs.forEach(({ size, png }, i) => {
    const entry = 6 + 16 * i;
    header.writeUInt8(size % 256, entry);
    header.writeUInt8(size % 256, entry + 1);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(png.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...pngs.map(({ png }) => png)]);
}

// 24-bit BMP, the format NSIS takes, from a canvas's RGBA pixels.
function bmp(width, height, rgba) {
  const row = Math.ceil((width * 3) / 4) * 4;
  const out = Buffer.alloc(54 + row * height);
  out.write('BM');
  out.writeUInt32LE(out.length, 2);
  out.writeUInt32LE(54, 10);
  out.writeUInt32LE(40, 14);
  out.writeInt32LE(width, 18);
  out.writeInt32LE(height, 22);
  out.writeUInt16LE(1, 26);
  out.writeUInt16LE(24, 28);
  out.writeUInt32LE(row * height, 34);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 4;
      const to = 54 + (height - 1 - y) * row + x * 3;
      out[to] = rgba[from + 2];
      out[to + 1] = rgba[from + 1];
      out[to + 2] = rgba[from];
    }
  }
  return out;
}

async function main() {
  const win = new BrowserWindow({ show: false });
  await win.loadURL('about:blank');
  const render = async (size, scale = 1) => {
    const svg = fs.readFileSync(at('build', 'icon-src', drawing(size))).toString('base64');
    const url = await win.webContents.executeJavaScript(`(async () => {
      const image = new Image(${size}, ${size});
      image.src = 'data:image/svg+xml;base64,${svg}';
      await image.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: ${size}, height: ${size} });
      const side = ${size} * ${scale}, edge = (${size} - side) / 2;
      canvas.getContext('2d').drawImage(image, edge, edge, side, side);
      return canvas.toDataURL('image/png');
    })()`);
    return Buffer.from(url.split(',')[1], 'base64');
  };

  const windows = [];
  for (const size of [16, 20, 24, 32, 40, 48, 64, 128, 256]) windows.push({ size, png: await render(size) });
  for (const file of [at('build', 'icon.ico'), at('electron', 'icons', 'studio.ico'), at('src', 'favicon.ico')]) {
    fs.writeFileSync(file, ico(windows));
  }

  for (const size of [16, 24, 32, 48, 64, 128, 256, 512]) {
    fs.writeFileSync(at('build', 'icons', `${size}x${size}.png`), await render(size));
  }
  const large = await render(512);
  fs.writeFileSync(at('build', 'icon.png'), large);
  fs.writeFileSync(at('electron', 'icons', 'studio.png'), large);

  const sidebar = fs.readFileSync(at('build', 'icon-src', 'installer-sidebar.svg')).toString('base64');
  const pixels = await win.webContents.executeJavaScript(`(async () => {
    const image = new Image();
    image.src = 'data:image/svg+xml;base64,${sidebar}';
    await image.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: 164, height: 314 });
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    return Array.from(context.getImageData(0, 0, 164, 314).data);
  })()`);
  fs.writeFileSync(at('build', 'installerSidebar.bmp'), bmp(164, 314, pixels));

  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-icons-'));
  const mac = [];
  for (const size of [16, 32, 64, 128, 256, 512, 1024]) {
    const file = path.join(temp, `${size}.png`);
    fs.writeFileSync(file, await render(size, size > 16 ? MAC_SCALE : 1));
    mac.push(file);
  }
  execFileSync(process.execPath, [at('scripts', 'make-icns.cjs'), '--set', at('build', 'icon.icns'), ...mac], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    stdio: 'inherit',
  });
  fs.rmSync(temp, { recursive: true });
}

app.whenReady().then(main).then(() => app.exit(0), (error) => {
  console.error(error);
  app.exit(1);
});
