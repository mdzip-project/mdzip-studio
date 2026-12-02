import type { MdzipMermaidApi } from '@mdzip/editor/mermaid';

// Export's Mermaid diagrams, drawn by Studio itself: the Mermaid the preview
// uses, in this window, to PNG. Pandoc's mermaid.lua then puts the pictures
// in the Word (or other) file instead of running the Mermaid CLI, which needs
// Node.js and a browser it can drive, and some company computers allow
// neither.

/** One diagram's picture, or why it couldn't be drawn. */
export interface MermaidPicture {
  png: Uint8Array | null;
  error: string | null;
}

/** Drawn at twice their size, so they stay sharp; mermaid.lua shows them at their own size. */
export const MERMAID_PICTURE_SCALE = 2;

// As the preview draws them (labels as SVG text, so the SVG draws onto a
// canvas), but always in the light theme: a page, not the screen.
const EXPORT_CONFIG = {
  startOnLoad: false,
  securityLevel: 'strict',
  htmlLabels: false,
  flowchart: { htmlLabels: false },
  theme: 'default',
  suppressErrorRendering: true,
};

let counter = 0;

/**
 * Draws each source. One that fails gets its error instead of a picture, and
 * the rest are still drawn. One at a time: Mermaid's state is shared.
 */
export async function drawMermaidPictures(
  sources: readonly string[],
  {
    load,
    rasterize = svgToPng,
  }: { load: () => Promise<MdzipMermaidApi>; rasterize?: (svg: string, scale: number) => Promise<Uint8Array> },
): Promise<MermaidPicture[]> {
  const mermaid = await load();
  const pictures: MermaidPicture[] = [];
  for (const source of sources) {
    try {
      mermaid.initialize({ ...EXPORT_CONFIG });
      const { svg } = await mermaid.render(`mdzip-export-mermaid-${(counter += 1)}`, source);
      pictures.push({ png: await rasterize(svg, MERMAID_PICTURE_SCALE), error: null });
    } catch (error) {
      pictures.push({ png: null, error: errorText(error) });
    }
  }
  return pictures;
}

// Mermaid's message, on one line ("Parse error on line 2: ... Expecting ...").
function errorText(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(/-+\^/g, '').replace(/\s+/g, ' ').trim() || 'Mermaid couldn’t draw it.';
}

/** The diagram's size in CSS pixels, from its viewBox (Mermaid sets width="100%"). */
export function svgSize(svg: Element): { width: number; height: number } {
  const box = (svg.getAttribute('viewBox') ?? '').trim().split(/[ ,]+/).map(Number);
  let width = box[2];
  let height = box[3];
  if (!(width > 0) || !(height > 0)) {
    width = parseFloat(svg.getAttribute('width') ?? '');
    height = parseFloat(svg.getAttribute('height') ?? '');
  }
  if (!(width > 0) || !(height > 0)) throw new Error('The diagram has no size.');
  return { width, height };
}

/** An SVG, as a PNG `scale` times its size, on white. */
export async function svgToPng(svgText: string, scale: number): Promise<Uint8Array> {
  const svg = new DOMParser().parseFromString(svgText, 'image/svg+xml').documentElement;
  const { width, height } = svgSize(svg);
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(height * scale);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No canvas to draw on.');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('The picture couldn’t be made.');
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}
