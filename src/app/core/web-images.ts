// Studio's side of copying a document's web images into it (studio#45). The
// finding and rewriting are @mdzip/editor's; the download is the main
// process's (window.mdzipStudio.fetchWebImage), so this only joins them and
// words the result for the dialogs.
import {
  downloadWebImagesIntoArchive,
  type MdzipWebImageDownloadResult,
  type MdzipWebImageFailureReason,
  type MdzipWebImageFetcher,
} from '@mdzip/editor';

export interface WebImageBridge {
  fetchWebImage?: (url: string) => Promise<
    { ok: true; bytes: Uint8Array | ArrayBuffer | number[] } | { ok: false; reason: MdzipWebImageFailureReason; status?: number }
  >;
  cancelWebImageDownloads?: () => Promise<unknown>;
}

/** The download function for @mdzip/editor, or null outside the desktop app. */
export function webImageFetcher(bridge: WebImageBridge | undefined): MdzipWebImageFetcher | null {
  const fetchOne = bridge?.fetchWebImage;
  if (!fetchOne) return null;
  return async (url) => {
    const result = await fetchOne(url);
    if (!result.ok) return result;
    const bytes = result.bytes instanceof Uint8Array ? result.bytes : new Uint8Array(result.bytes as ArrayBuffer);
    return { ok: true, bytes };
  };
}

export interface WebImageRun {
  result: Promise<MdzipWebImageDownloadResult>;
  cancel: () => void;
}

/** Starts downloading an .mdz's web images into it. */
export function startWebImageDownload(
  bytes: Uint8Array,
  bridge: WebImageBridge,
  options: { recordSources: boolean; onProgress?: (progress: { done: number; total: number }) => void }
): WebImageRun {
  const fetcher = webImageFetcher(bridge);
  if (!fetcher) throw new Error('Downloading images needs the desktop app.');
  const controller = new AbortController();
  const result = downloadWebImagesIntoArchive(bytes, fetcher, {
    recordSources: options.recordSources,
    signal: controller.signal,
    onProgress: options.onProgress,
  });
  return {
    result,
    cancel: () => {
      controller.abort();
      void bridge.cancelWebImageDownloads?.();
    },
  };
}

/** "6 images" / "1 image". */
export function imageCount(count: number): string {
  return `${count} image${count === 1 ? '' : 's'}`;
}

/** Why one image couldn't be copied, in plain words. */
export function webImageFailureText(reason: MdzipWebImageFailureReason, status?: number): string {
  switch (reason) {
    case 'not-https': return "not a secure (https) address, so it wasn't downloaded";
    case 'local-address': return 'on this computer or your local network';
    case 'not-found': return 'not found' + (status ? ` (${status})` : '');
    case 'refused':
      return status === 429
        ? 'the website said too many requests (429); try again later'
        : 'the website refused' + (status ? ` (${status})` : '');
    case 'server-error': return 'the website had a problem' + (status ? ` (${status})` : '');
    case 'timeout': return 'took too long';
    case 'too-large': return 'too large (over 20 MB)';
    case 'total-too-large': return 'over the 100 MB limit for all images together';
    case 'too-many': return 'over the limit of 200 images';
    case 'not-image': return "what came back isn't an image";
    case 'canceled': return 'canceled';
    case 'network': return "couldn't connect";
  }
}

/** A short line for the address in the result list: host and path, no scheme or query. */
export function shortImageUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const text = `${parsed.host}${parsed.pathname}`;
    return text.length > 70 ? `${text.slice(0, 40)}…${text.slice(-28)}` : text;
  } catch {
    return url;
  }
}

/** The result dialog's first sentence. */
export function webImageResultSummary(result: Pick<MdzipWebImageDownloadResult, 'added' | 'failed'>): string {
  const added = result.added.length;
  const failed = result.failed.length;
  if (!added && !failed) return 'There were no images to download.';
  if (!failed) return `Added ${imageCount(added)} to the file.`;
  const rest = failed === 1
    ? "1 couldn't be added and still loads from the web:"
    : `${failed} couldn't be added and still load from the web:`;
  return added ? `Added ${imageCount(added)} to the file. ${rest}` : `No images were added. ${rest.replace(/^1 couldn't/, "It couldn't").replace(/^\d+ couldn't/, "They couldn't")}`;
}
