const fsp = require('fs').promises;
const path = require('path');
const { MARKDOWN_EXTENSIONS, MERMAID_EXTENSIONS } = require('./markdown-extensions');

// The start screen's preview of a recent file (#30): the file's start, read
// only while its tile is pointed at or focused. Electron-free, so it's
// unit-testable. Nothing here opens, watches or changes the file.

// Enough for the first screen of a long Markdown file, many times over.
const MAX_TEXT_BYTES = 256 * 1024;
// A .mdz has to be read whole (its index is at the end), so a very big one
// says so instead.
const MAX_ARCHIVE_BYTES = 50 * 1024 * 1024;

const extensionOf = (filePath) => path.extname(filePath).slice(1).toLowerCase();

// Only files in Recent can be asked for.
function isRecentFile(filePath, recentFiles) {
  if (typeof filePath !== 'string' || !filePath || !Array.isArray(recentFiles)) return false;
  const resolved = path.resolve(filePath);
  return recentFiles.some((recent) => typeof recent === 'string' && path.resolve(recent) === resolved);
}

// The first `limit` bytes, back to the last whole line.
async function readStart(filePath, limit) {
  const handle = await fsp.open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(limit);
    const { bytesRead } = await handle.read(buffer, 0, limit, 0);
    const lastLine = buffer.lastIndexOf(0x0a, bytesRead - 1);
    return buffer.subarray(0, lastLine > 0 ? lastLine + 1 : bytesRead);
  } finally {
    await handle.close();
  }
}

// { format: 'mdz' | 'markdown' | 'mermaid', bytes, stamp }, { unchanged: true }
// when the file still has the stamp the window kept, or { error }.
async function readRecentPreview(filePath, { recentFiles, stamp = null, maxText = MAX_TEXT_BYTES, maxArchive = MAX_ARCHIVE_BYTES }) {
  if (!isRecentFile(filePath, recentFiles)) return { error: 'not-recent' };
  const extension = extensionOf(filePath);
  const format = extension === 'mdz' ? 'mdz'
    : MARKDOWN_EXTENSIONS.includes(extension) ? 'markdown'
      : MERMAID_EXTENSIONS.includes(extension) ? 'mermaid' : null;
  if (!format) return { error: 'unsupported' };
  try {
    const stat = await fsp.stat(filePath);
    if (!stat.isFile()) return { error: 'unreadable' };
    const current = `${stat.mtimeMs}:${stat.size}`;
    if (stamp === current) return { unchanged: true };
    if (format === 'mdz' && stat.size > maxArchive) return { error: 'too-large' };
    // Half a diagram can't be drawn.
    if (format === 'mermaid' && stat.size > maxText) return { error: 'too-large' };
    const bytes = format === 'markdown' && stat.size > maxText
      ? await readStart(filePath, maxText)
      : await fsp.readFile(filePath);
    return { format, bytes: new Uint8Array(bytes), stamp: current };
  } catch (error) {
    return { error: error?.code === 'ENOENT' || error?.code === 'ENOTDIR' ? 'not-found' : 'unreadable' };
  }
}

module.exports = { isRecentFile, readRecentPreview };
