import { describe, expect, it, vi } from 'vitest';
import { drawMermaidPictures, svgSize } from './mermaid-pictures';

describe('drawMermaidPictures', () => {
  it('draws each diagram in the light theme, and keeps going past one that fails', async () => {
    const initialize = vi.fn();
    const render = vi.fn(async (_id: string, text: string) => {
      if (text.includes('[[[')) throw new Error('Parse error on line 2:\nflowchart TD  A[[[\n-----^\nExpecting \'TAGEND\'');
      return { svg: `<svg>${text}</svg>` };
    });
    const rasterize = vi.fn(async (svg: string) => new TextEncoder().encode(svg));
    const pictures = await drawMermaidPictures(['flowchart LR\n A-->B', 'flowchart TD\n A[[[', 'erDiagram\n A ||--o{ B : x'], {
      load: async () => ({ initialize, render }),
      rasterize,
    });
    expect(pictures.map((picture) => picture.png !== null)).toEqual([true, false, true]);
    expect(pictures[1].error).toBe("Parse error on line 2: flowchart TD A[[[ Expecting 'TAGEND'");
    expect(initialize).toHaveBeenCalledWith(expect.objectContaining({ theme: 'default', htmlLabels: false }));
    expect(rasterize).toHaveBeenCalledWith('<svg>flowchart LR\n A-->B</svg>', 2);
    // Each render gets its own element id.
    expect(new Set(render.mock.calls.map(([id]) => id)).size).toBe(3);
  });
});

describe('svgSize', () => {
  const svg = (attributes: string) => new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg" ${attributes}></svg>`, 'image/svg+xml').documentElement;

  it('takes the size from the viewBox, not width="100%"', () => {
    expect(svgSize(svg('width="100%" viewBox="4 4 1231.5 585.25"'))).toEqual({ width: 1231.5, height: 585.25 });
  });

  it('falls back to width and height, and refuses no size', () => {
    expect(svgSize(svg('width="300" height="120"'))).toEqual({ width: 300, height: 120 });
    expect(() => svgSize(svg(''))).toThrow('no size');
  });
});
