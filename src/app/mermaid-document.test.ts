import { describe, expect, it } from 'vitest';
import { mermaidFileAsMarkdown, mermaidFileExtension } from './mermaid-document';

describe('mermaidFileAsMarkdown', () => {
  it('puts the source in one mermaid block', () => {
    expect(mermaidFileAsMarkdown('flowchart LR\n  A --> B\n')).toBe('```mermaid\nflowchart LR\n  A --> B\n```\n');
    expect(mermaidFileAsMarkdown('flowchart LR\r\n  A --> B\r\n')).toBe('```mermaid\nflowchart LR\r\n  A --> B\n```\n');
  });

  it('is not closed early by backticks in the source', () => {
    expect(mermaidFileAsMarkdown('flowchart LR\n  A["```x```"]')).toBe('````mermaid\nflowchart LR\n  A["```x```"]\n````\n');
  });

  it('is empty for an empty file, so there is no error to draw', () => {
    expect(mermaidFileAsMarkdown(' \n')).toBe('');
  });
});

describe('mermaidFileExtension', () => {
  const context = {} as never;

  it("leaves other documents' Markdown alone", async () => {
    const extension = mermaidFileExtension(() => false, async () => 'x');
    expect(await extension.transformMarkdown!('# Hi', context)).toBe('# Hi');
  });

  it("keeps the diagram's own --- block, which the editor took out", async () => {
    const source = '---\ntitle: Orders\n---\nflowchart LR\n  A --> B\n';
    const extension = mermaidFileExtension(() => true, async () => source);
    expect(await extension.transformMarkdown!('flowchart LR\n  A --> B\n', context))
      .toBe('```mermaid\n---\ntitle: Orders\n---\nflowchart LR\n  A --> B\n```\n');
  });

  it("draws the text it was given when the file's text has moved on", async () => {
    const extension = mermaidFileExtension(() => true, async () => 'pie\n');
    expect(await extension.transformMarkdown!('flowchart LR\n', context)).toBe('```mermaid\nflowchart LR\n```\n');
  });
});
