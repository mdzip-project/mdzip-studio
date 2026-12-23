// The file extensions Studio opens as plain Markdown. Kept the same as
// electron/lib/markdown-extensions.js and build/installer.nsh; a test there
// checks they agree.
export const MARKDOWN_EXTENSIONS: readonly string[] = ['md', 'markdown', 'mdown', 'mkdn', 'mkd', 'mdwn', 'mdtxt', 'mdtext'];

const MARKDOWN_PATTERN = new RegExp(`\\.(?:${MARKDOWN_EXTENSIONS.join('|')})$`, 'i');
const DOCUMENT_PATTERN = new RegExp(`\\.(?:mdz|${MARKDOWN_EXTENSIONS.join('|')})$`, 'i');

/** True for a plain Markdown file name or path (not .mdz). */
export function isMarkdownFileName(name: string | null | undefined): boolean {
  return !!name && MARKDOWN_PATTERN.test(name);
}

/** The name without its .mdz or Markdown extension. */
export function withoutDocumentExtension(name: string): string {
  return name.replace(DOCUMENT_PATTERN, '');
}

/** A Markdown file's own extension, lower case ('mkd'); 'md' for anything else. */
export function markdownExtensionOf(name: string | null | undefined): string {
  return isMarkdownFileName(name) ? /\.([^.]+)$/.exec(name!)![1].toLowerCase() : 'md';
}

/** The extensions with a leading dot, for file pickers. */
export const MARKDOWN_DOT_EXTENSIONS: readonly string[] = MARKDOWN_EXTENSIONS.map((extension) => `.${extension}`);
