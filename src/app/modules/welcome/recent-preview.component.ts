// The start screen's preview of the recent file being pointed at, or focused
// with the keyboard (#30): the document's first screen, drawn by the editor's
// own read-only preview. It's only to look at, so it's inert: no links, no
// scrolling, no focus. Nothing is fetched from the web for it, since pointing
// at a file isn't opening it.
//
// One thing fades into the next. A page waits until it's drawn, over what was
// there before, so there's no blank moment between two files.
import { ChangeDetectionStrategy, Component, NgZone, OnDestroy, effect, inject, input, signal, untracked } from '@angular/core';
import type { MdzipColorSchemePreference, MdzipMarkdownRenderExtension } from '@mdzip/editor';
import { MdzipWorkspaceComponent } from '@mdzip/editor-ng';
import { mermaidFileAsMarkdown } from '../../mermaid-document';

export type RecentPreviewResult =
  | { format: 'mdz' | 'markdown' | 'mermaid'; bytes: Uint8Array; stamp: string }
  | { unchanged: true }
  | { error: string };

export interface RecentPreviewBridge {
  read: (filePath: string, stamp: string | null) => Promise<RecentPreviewResult>;
  image: (filePath: string, relativePath: string) => Promise<{ dataUri?: string; error?: string }>;
}

// What's in the column over the start panel: a document, or a note saying why not.
interface PreviewPage {
  document: PreviewDocument | null;
  note: string | null;
  extensions: readonly MdzipMarkdownRenderExtension[];
  // Has images from the web, which aren't loaded here.
  webImages: boolean;
  key: number;
  // Over the start panel, not over another page.
  first: boolean;
  ready: boolean;
  leaving: boolean;
}

interface PreviewDocument {
  path: string;
  fileName: string;
  sourceFormat: 'mdz' | 'markdown';
  bytes: Uint8Array;
  stamp: string;
}

// Long enough that sweeping down the list reads nothing.
export const PREVIEW_DELAY_MS = 250;
// Short, so passing between two tiles doesn't empty the column.
export const CLEAR_DELAY_MS = 200;
// As in the styles below.
export const FADE_MS = 180;
// A page that's slow to draw shows as it is.
export const DRAW_WAIT_MS = 400;
const KEPT_PREVIEWS = 5;
// The start screen's breakpoint (app.component.scss): narrower, the recent
// files take the whole width.
const TWO_COLUMNS = '(min-width: 900px)';
const RELATIVE_SOURCE = 'mdzip-preview-src';
// The box shown for an image from the web, as in the file manager previews
// (web-images.mjs in mdzip-win-prev).
const WEB_IMAGE = 'recent-preview-web-image';

const isRelative = (source: string) => !!source && !/^(?:[a-z][a-z0-9+.-]*:|[\\/])/i.test(source);
const isWeb = (source: string) => /^\s*(?:https?:|[\\/]{2})/i.test(source);

function webImageBox(doc: Document, image: Element): Element {
  const box = doc.createElement('span');
  const align = image.getAttribute('align')?.trim().toLowerCase();
  const side = align === 'middle' ? 'center' : align;
  box.className = WEB_IMAGE;
  if (side === 'left' || side === 'right' || side === 'center') box.classList.add(`${WEB_IMAGE}-${side}`);
  box.textContent = image.getAttribute('alt')?.trim() || 'Image from the web';
  return box;
}

// Takes out everything the preview would fetch from the web, with a labeled
// box in place of each image, and sets a .md
// file's own pictures aside until they're read.
export function preparePreviewHtml(html: string, markdown: boolean): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const webImages = new Set(Array.from(doc.querySelectorAll('img')).filter((image) => isWeb(image.getAttribute('src') ?? '')));
  for (const element of Array.from(doc.querySelectorAll('img, source, video, audio, image, use'))) {
    for (const attribute of ['src', 'srcset', 'poster', 'href', 'xlink:href']) {
      const value = element.getAttribute(attribute);
      if (value === null) continue;
      if (attribute === 'srcset' ? /(?:^|[\s,])(?:https?:|\/\/)/i.test(value) : isWeb(value)) element.removeAttribute(attribute);
    }
    if (element.localName !== 'img') continue;
    const source = element.getAttribute('src');
    if (webImages.has(element as HTMLImageElement)) {
      (element.closest('picture') ?? element).replaceWith(webImageBox(doc, element));
    } else if (source === null) {
      const alt = element.getAttribute('alt');
      element.replaceWith(...(alt ? [doc.createTextNode(alt)] : []));
    } else if (markdown && isRelative(source)) {
      element.setAttribute(RELATIVE_SOURCE, source);
      element.removeAttribute('src');
    }
  }
  return doc.body.innerHTML;
}

@Component({
  selector: 'app-recent-preview',
  standalone: true,
  imports: [MdzipWorkspaceComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="recent-preview-rest" [class.away]="covered()"><ng-content /></div>
    @for (page of pages(); track page.key) {
      @if (page.document; as doc) {
        <div class="recent-preview-page" [class.ready]="page.ready" [class.leaving]="page.leaving" [class.first]="page.first" inert aria-hidden="true">
          @if (page.webImages) {
            <p class="recent-preview-web-images">
              <svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" stroke-width="1.2"/><rect x="7.4" y="7" width="1.2" height="4.5" fill="currentColor"/><circle cx="8" cy="5" r="0.8" fill="currentColor"/></svg>
              <span>Images from the web aren't shown in this preview.{{ showsWhenOpened ? ' Open the file to see them.' : '' }}</span>
            </p>
          }
          <mdzip-workspace
            [bytes]="doc.bytes"
            [fileName]="doc.fileName"
            mode="read-only"
            [sourceFormat]="doc.sourceFormat"
            [controls]="controls"
            initialLayout="preview"
            contentDensity="compact"
            [initialColorScheme]="colorScheme()"
            [frontMatter]="frontMatter"
            [markdownExtensions]="page.extensions"
            (failed)="onFailed(page.key)"
          />
        </div>
      } @else {
        <p class="recent-preview-note" [class.leaving]="page.leaving">{{ page.note }}</p>
      }
    }
  `,
  styles: `
    :host { display: block; position: relative; min-width: 0; min-height: 0; overflow: hidden; }
    .recent-preview-rest {
      height: 100%;
      overflow-y: auto;
      transition: opacity 180ms ease-out, visibility 180ms;
    }
    .recent-preview-rest.away { opacity: 0; visibility: hidden; }
    .recent-preview-page {
      position: absolute;
      inset: 0;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      opacity: 0;
      transition: opacity 180ms ease-out, transform 180ms ease-out;
      border: 1px solid #dfe3e8;
      border-radius: 7px;
      background: #ffffff;
    }
    .recent-preview-page.first { transform: translateY(8px); }
    .recent-preview-page.ready { opacity: 1; transform: none; }
    .recent-preview-page.leaving { opacity: 0; }
    .recent-preview-page mdzip-workspace { flex: 1 1 auto; min-height: 0; }
    .recent-preview-web-images {
      flex: none;
      display: flex;
      gap: 8px;
      margin: 0;
      padding: 5px 12px;
      font-size: 12px;
      line-height: 18px;
      color: #1f2328;
      background: #e8f2fc;
      border-bottom: 1px solid #b6d4f0;
    }
    .recent-preview-web-images svg { flex: none; width: 16px; height: 16px; margin-top: 1px; color: #0969da; }
    .recent-preview-page ::ng-deep .recent-preview-web-image {
      display: inline-block;
      box-sizing: border-box;
      max-width: 100%;
      padding: 2px 8px;
      border: 1px dashed rgba(128, 128, 128, 0.7);
      border-radius: 4px;
      font-size: 0.9em;
      opacity: 0.85;
      overflow-wrap: anywhere;
    }
    .recent-preview-page ::ng-deep .recent-preview-web-image-left { float: left; margin-right: 8px; }
    .recent-preview-page ::ng-deep .recent-preview-web-image-right { float: right; margin-left: 8px; }
    .recent-preview-page ::ng-deep .recent-preview-web-image-center { display: block; width: fit-content; margin-left: auto; margin-right: auto; }
    /* It doesn't scroll, so no scrollbar. */
    .recent-preview-page ::ng-deep .preview-pane { overflow: hidden !important; }
    .recent-preview-note {
      position: absolute;
      inset: 0;
      margin: 0;
      padding: 24px;
      text-align: center;
      color: #68717d;
      animation: recent-preview-in 180ms ease-out;
      transition: opacity 180ms ease-out;
    }
    .recent-preview-note.leaving { opacity: 0; }
    @keyframes recent-preview-in { from { opacity: 0; } }
    @media (prefers-reduced-motion: reduce) {
      .recent-preview-rest, .recent-preview-page, .recent-preview-note { transition: none; animation: none; }
    }
    @media (prefers-color-scheme: dark) {
      .recent-preview-page { border-color: #3c3c3c; background: #1e1e1e; }
      .recent-preview-note { color: #9aa0a6; }
      .recent-preview-web-images { color: #d4d4d4; background: #1b2b3a; border-bottom-color: #2f4a63; }
      .recent-preview-web-images svg { color: #6cb6ff; }
    }
  `,
})
export class RecentPreviewComponent implements OnDestroy {
  readonly path = input<string | null>(null);
  readonly colorScheme = input<MdzipColorSchemePreference>('system');
  // Studio's own (Mermaid, HTML picture sizes).
  readonly markdownExtensions = input<readonly MdzipMarkdownRenderExtension[]>([]);

  readonly document = signal<PreviewDocument | null>(null);
  // The last one is the newest; one before it is on its way out.
  readonly pages = signal<readonly PreviewPage[]>([]);
  // Whether the start panel is out of sight.
  readonly covered = signal(false);

  readonly controls = { preset: 'preview', toolbar: false, navigation: false, contextMenu: false, codeBlockTools: false } as const;
  readonly frontMatter = { enabled: false };
  // Whether opening the file loads them (View > Load Remote Images).
  readonly showsWhenOpened = window.mdzipStudio?.remoteImagesOn?.() ?? true;

  private readonly zone = inject(NgZone);
  private readonly bridge = window.mdzipStudio?.recentPreview;
  private readonly kept = new Map<string, PreviewDocument>();
  private imageUrls: string[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private pageTimer: ReturnType<typeof setTimeout> | undefined;
  private lastKey = 0;
  private run = 0;

  constructor() {
    effect(() => {
      const path = this.path();
      untracked(() => this.follow(path));
    });
  }

  ngOnDestroy(): void {
    clearTimeout(this.timer);
    clearTimeout(this.pageTimer);
    this.run++;
    this.releasePictures();
  }

  onFailed(key: number): void {
    if (key === this.pages().at(-1)?.key) this.show(null, "Can't preview this file");
  }

  private follow(path: string | null): void {
    clearTimeout(this.timer);
    const run = ++this.run;
    this.timer = path
      ? setTimeout(() => void this.load(path, run), PREVIEW_DELAY_MS)
      : setTimeout(() => this.show(null, null), CLEAR_DELAY_MS);
  }

  private async load(path: string, run: number): Promise<void> {
    if (!this.bridge || window.matchMedia?.(TWO_COLUMNS).matches === false) return;
    const kept = this.kept.get(path);
    const result = await this.bridge.read(path, kept?.stamp ?? null).catch((): RecentPreviewResult => ({ error: 'unreadable' }));
    if (run !== this.run) return;
    this.zone.run(() => {
      if ('error' in result) {
        this.kept.delete(path);
        this.show(null, result.error === 'not-found' ? "Can't preview this file: it's been moved or deleted"
          : result.error === 'too-large' ? 'Too big to preview here'
            : "Can't preview this file");
        return;
      }
      const document = 'unchanged' in result ? kept! : this.toDocument(path, result);
      // Most recently shown last, so the oldest goes first.
      this.kept.delete(path);
      this.kept.set(path, document);
      if (this.kept.size > KEPT_PREVIEWS) this.kept.delete(this.kept.keys().next().value!);
      this.show(document, null);
    });
  }

  private toDocument(path: string, result: { format: string; bytes: Uint8Array; stamp: string }): PreviewDocument {
    const name = path.split(/[\\/]/).pop() ?? path;
    const mermaid = result.format === 'mermaid';
    return {
      path,
      fileName: mermaid ? `${name}.md` : name,
      sourceFormat: result.format === 'mdz' ? 'mdz' : 'markdown',
      bytes: mermaid
        ? new TextEncoder().encode(mermaidFileAsMarkdown(new TextDecoder().decode(result.bytes)))
        : new Uint8Array(result.bytes),
      stamp: result.stamp,
    };
  }

  private show(document: PreviewDocument | null, note: string | null): void {
    const newest = this.pages().at(-1);
    if (newest && !newest.leaving && newest.document === document && newest.note === note) return;
    if (document !== this.document()) this.releasePictures();
    this.document.set(document);
    clearTimeout(this.pageTimer);
    // One that was still being drawn was never seen.
    const seen = this.pages().filter((page) => page.ready && !page.leaving).slice(-1);
    if (!document && !note) {
      this.covered.set(false);
      this.pages.set(seen.map((page) => ({ ...page, leaving: true })));
      this.pageTimer = setTimeout(() => this.pages.set([]), FADE_MS);
      return;
    }
    const key = ++this.lastKey;
    this.pages.set([...seen, { key, document, note, extensions: this.extensionsFor(key), webImages: false, first: !seen.length, ready: false, leaving: false }]);
    if (document) this.pageTimer = setTimeout(() => this.reveal(key), DRAW_WAIT_MS);
    else this.reveal(key);
  }

  // Fades a page in, now that it's drawn, and what was there before out.
  private reveal(key: number): void {
    const page = this.pages().at(-1);
    if (page?.key !== key || page.ready || page.leaving) return;
    clearTimeout(this.pageTimer);
    this.covered.set(true);
    // A page covers the one below it; a note doesn't.
    this.pages.update((pages) => pages.map((each) => each === page ? { ...each, ready: true } : { ...each, leaving: !page.document }));
    this.pageTimer = setTimeout(() => this.pages.update((pages) => pages.slice(-1)), FADE_MS);
  }

  // Studio's own, and the one that prepares this page and says when it's drawn.
  private extensionsFor(key: number): readonly MdzipMarkdownRenderExtension[] {
    return [...this.markdownExtensions(), {
      name: 'studio-recent-preview',
      sanitize: { addAttr: [RELATIVE_SOURCE] },
      transformHtml: (html, context) => preparePreviewHtml(html, context.sourceFormat === 'markdown'),
      mount: (container) => {
        if (container.querySelector(`.${WEB_IMAGE}`)) this.noteWebImages(key);
        void this.loadPictures(container).finally(() => this.reveal(key));
      },
    }];
  }

  private noteWebImages(key: number): void {
    this.pages.update((pages) => pages.map((page) => page.key === key && !page.webImages ? { ...page, webImages: true } : page));
  }

  // A .md file's pictures, which are files beside it.
  private async loadPictures(container: HTMLElement): Promise<void> {
    const document = this.document();
    if (!document || !this.bridge) return;
    await Promise.all(Array.from(container.querySelectorAll(`img[${RELATIVE_SOURCE}]`)).map(async (image) => {
      let source = image.getAttribute(RELATIVE_SOURCE)!.split(/[?#]/)[0];
      try { source = decodeURI(source); } catch { /* as it is */ }
      const { dataUri } = await this.bridge!.image(document.path, source).catch(() => ({ dataUri: undefined }));
      if (!dataUri || this.document() !== document) return;
      const url = URL.createObjectURL(await (await fetch(dataUri)).blob());
      if (this.document() !== document) {
        URL.revokeObjectURL(url);
        return;
      }
      this.imageUrls.push(url);
      image.setAttribute('src', url);
    }));
  }

  private releasePictures(): void {
    for (const url of this.imageUrls.splice(0)) URL.revokeObjectURL(url);
  }
}
