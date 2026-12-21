import { MdzArchiveCore, MdzPackagerCore } from '@mdzip/core-js';
import { scanArchiveWebImages } from '@mdzip/editor';
import {
  shortImageUrl,
  startWebImageDownload,
  webImageFailureText,
  webImageFetcher,
  webImageResultSummary,
} from './web-images';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

async function archiveOf(markdown: string): Promise<Uint8Array> {
  const result = await MdzPackagerCore.buildArchive(
    [{ path: 'index.md', text: markdown }, { path: 'manifest.json', text: JSON.stringify({ title: 'T', entryPoint: 'index.md' }) }],
    'T',
    { createIndex: false, mapFiles: true, filters: MdzPackagerCore.DEFAULT_FILTERS, entryPoint: 'index.md' },
  );
  return new Uint8Array(await result.blob.arrayBuffer());
}

describe('web images', () => {
  it('has no fetcher outside the desktop app', () => {
    expect(webImageFetcher(undefined)).toBeNull();
    expect(webImageFetcher({})).toBeNull();
  });

  it('turns IPC bytes (an ArrayBuffer or array) into a Uint8Array', async () => {
    const fetcher = webImageFetcher({ fetchWebImage: async () => ({ ok: true, bytes: PNG.buffer }) })!;
    const result = await fetcher('https://e.example/a.png', {});
    expect(result.ok && result.bytes).toEqual(PNG);
  });

  it('downloads through the bridge and rewrites the document', async () => {
    const bytes = await archiveOf('# Doc\n\n![a](https://e.example/a.png)\n\n![b](https://e.example/missing.png)\n');
    expect((await scanArchiveWebImages(bytes)).urls.length).toBe(2);
    const fetchWebImage = vi.fn(async (url: string) => url.endsWith('a.png')
      ? { ok: true as const, bytes: PNG }
      : { ok: false as const, reason: 'not-found' as const, status: 404 });
    const progress: number[] = [];
    const run = startWebImageDownload(bytes, { fetchWebImage }, { recordSources: true, onProgress: (p) => progress.push(p.done) });
    const result = await run.result;
    expect(result.added).toEqual([{ url: 'https://e.example/a.png', path: 'images/a.png' }]);
    expect(webImageResultSummary(result)).toBe("Added 1 image to the file. 1 couldn't be added and still loads from the web:");
    const text = await (await MdzArchiveCore.open(result.bytes)).readText('index.md');
    expect(text).toContain('![a](images/a.png)');
    expect(text).toContain('![b](https://e.example/missing.png)');
    expect(progress.at(-1)).toBe(2);
  });

  it('cancel stops the downloads in the main process too', async () => {
    const bytes = await archiveOf('![a](https://e.example/a.png)\n');
    const cancelWebImageDownloads = vi.fn(async () => ({ ok: true }));
    let release: () => void = () => {};
    const fetchWebImage = () => new Promise<{ ok: false; reason: 'canceled' }>((resolve) => { release = () => resolve({ ok: false, reason: 'canceled' }); });
    const run = startWebImageDownload(bytes, { fetchWebImage, cancelWebImageDownloads }, { recordSources: true });
    await new Promise((resolve) => setTimeout(resolve, 10));
    run.cancel();
    release();
    const result = await run.result;
    expect(cancelWebImageDownloads).toHaveBeenCalled();
    expect(result.canceled).toBe(true);
    expect(result.bytes).toBe(bytes);
  });

  it('words results and reasons plainly', () => {
    expect(webImageResultSummary({ added: [{ url: 'u', path: 'p' }, { url: 'v', path: 'q' }], failed: [] })).toBe('Added 2 images to the file.');
    expect(webImageResultSummary({ added: [], failed: [{ url: 'u', reason: 'timeout' }] })).toBe("No images were added. It couldn't be added and still loads from the web:");
    expect(webImageResultSummary({ added: [], failed: [{ url: 'u', reason: 'timeout' }, { url: 'v', reason: 'timeout' }] }))
      .toBe("No images were added. They couldn't be added and still load from the web:");
    expect(webImageFailureText('not-found', 404)).toBe('not found (404)');
    expect(webImageFailureText('not-image')).toBe("what came back isn't an image");
    expect(shortImageUrl('https://cdn.example/a/b.png?x=1')).toBe('cdn.example/a/b.png');
  });
});
