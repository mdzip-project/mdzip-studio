// The file extensions Studio opens as plain Markdown: the ones Windows'
// Markdown previewers (PowerToys', and MDZip's) handle. The installer lists
// Studio under "Open with" for each (build/installer.nsh), and the renderer
// keeps the same list (src/app/markdown-extensions.ts), as do the Mac app's
// file types (build.mac in package.json); a test checks they all agree.
const MARKDOWN_EXTENSIONS = Object.freeze(['md', 'markdown', 'mdown', 'mkdn', 'mkd', 'mdwn', 'mdtxt', 'mdtext']);

// Mermaid diagram files, opened as one diagram (same list in the renderer and
// the installer).
const MERMAID_EXTENSIONS = Object.freeze(['mmd', 'mermaid']);

const MARKDOWN_PATTERN = new RegExp(`\\.(?:${MARKDOWN_EXTENSIONS.join('|')})$`, 'i');
const DOCUMENT_PATTERN = new RegExp(`\\.(?:mdz|${[...MARKDOWN_EXTENSIONS, ...MERMAID_EXTENSIONS].join('|')})$`, 'i');

// True for a plain Markdown file name or path (not .mdz).
function isMarkdownFile(filePath) {
  return typeof filePath === 'string' && MARKDOWN_PATTERN.test(filePath);
}

// A Mermaid file's own extension, lower case ('mmd'), or null.
function mermaidExtensionOf(filePath) {
  const extension = /\.([^.\\/]+)$/.exec(String(filePath ?? ''))?.[1].toLowerCase();
  return MERMAID_EXTENSIONS.includes(extension) ? extension : null;
}

// True for anything Studio opens as a document: .mdz, plain Markdown or Mermaid.
function isDocumentFile(filePath) {
  return typeof filePath === 'string' && DOCUMENT_PATTERN.test(filePath);
}

// The name without its .mdz, Markdown or Mermaid extension.
function withoutDocumentExtension(fileName) {
  return String(fileName).replace(DOCUMENT_PATTERN, '');
}

// A Markdown file's own extension, lower case ('mkd'), or null.
function markdownExtensionOf(filePath) {
  return isMarkdownFile(filePath) ? /\.([^.]+)$/.exec(filePath)[1].toLowerCase() : null;
}

module.exports = {
  MARKDOWN_EXTENSIONS,
  MERMAID_EXTENSIONS,
  isMarkdownFile,
  mermaidExtensionOf,
  isDocumentFile,
  withoutDocumentExtension,
  markdownExtensionOf,
};
