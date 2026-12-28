// The file extensions Studio opens as plain Markdown. Kept the same as
// electron/lib/markdown-extensions.js and build/installer.nsh; a test there
// checks they agree.
export const MARKDOWN_EXTENSIONS: readonly string[] = ['md', 'markdown', 'mdown', 'mkdn', 'mkd', 'mdwn', 'mdtxt', 'mdtext'];

/** Mermaid diagram files, opened as one diagram (same list in electron/lib). */
export const MERMAID_EXTENSIONS: readonly string[] = ['mmd', 'mermaid'];

const MARKDOWN_PATTERN = new RegExp(`\\.(?:${MARKDOWN_EXTENSIONS.join('|')})$`, 'i');
const DOCUMENT_PATTERN = new RegExp(`\\.(?:mdz|${[...MARKDOWN_EXTENSIONS, ...MERMAID_EXTENSIONS].join('|')})$`, 'i');

/** True for a plain Markdown file name or path (not .mdz). */
export function isMarkdownFileName(name: string | null | undefined): boolean {
  return !!name && MARKDOWN_PATTERN.test(name);
}

/** A Mermaid file's own extension, lower case ('mmd'); null for anything else. */
export function mermaidExtensionOf(name: string | null | undefined): string | null {
  const extension = /\.([^.\\/]+)$/.exec(name ?? '')?.[1].toLowerCase();
  return extension && MERMAID_EXTENSIONS.includes(extension) ? extension : null;
}

/** True for a file Studio opens as a document: .mdz, Markdown or Mermaid. */
export function isDocumentFileName(name: string | null | undefined): boolean {
  return !!name && DOCUMENT_PATTERN.test(name);
}

/** The name without its .mdz, Markdown or Mermaid extension. */
export function withoutDocumentExtension(name: string): string {
  return name.replace(DOCUMENT_PATTERN, '');
}

/** A Markdown file's own extension, lower case ('mkd'); 'md' for anything else. */
export function markdownExtensionOf(name: string | null | undefined): string {
  return isMarkdownFileName(name) ? /\.([^.]+)$/.exec(name!)![1].toLowerCase() : 'md';
}

/** The Markdown extensions with a leading dot, for file pickers. */
export const MARKDOWN_DOT_EXTENSIONS: readonly string[] = MARKDOWN_EXTENSIONS.map((extension) => `.${extension}`);

/** The Mermaid extensions with a leading dot, for file pickers. */
export const MERMAID_DOT_EXTENSIONS: readonly string[] = MERMAID_EXTENSIONS.map((extension) => `.${extension}`);
