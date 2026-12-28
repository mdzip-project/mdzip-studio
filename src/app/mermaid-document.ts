import type { MdzipMarkdownRenderExtension } from '@mdzip/editor';

/** A whole .mmd file as Markdown: its Mermaid source in one fenced block. */
export function mermaidFileAsMarkdown(source: string): string {
  if (!source.trim()) return '';
  // Longer than any run of backticks in the source, so none closes the block.
  const longest = Math.max(2, ...[...source.matchAll(/`+/g)].map((run) => run[0].length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}mermaid\n${source.replace(/\r?\n$/, '')}\n${fence}\n`;
}

/**
 * Draws an open .mmd file as a diagram: the preview sees the file's text as one
 * mermaid block, while the editor and Save keep the plain source. `active` says
 * whether the open document is such a file; `fullText` reads its text.
 */
export function mermaidFileExtension(
  active: () => boolean,
  fullText: () => Promise<string | null>,
): MdzipMarkdownRenderExtension {
  return {
    name: 'studio-mermaid-file',
    async transformMarkdown(markdown) {
      if (!active()) return markdown;
      // The editor takes a leading `---` block out first, as a document's front
      // matter. In a .mmd it's Mermaid's own (title, config), so put it back.
      const full = await fullText();
      return mermaidFileAsMarkdown(full !== null && full.endsWith(markdown) ? full : markdown);
    },
    updateColorScheme() {
      // The mermaid extension redraws the diagram itself.
    },
  };
}
