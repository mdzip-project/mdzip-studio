// The start screen's preview of the recent file being pointed at, or focused
// with the keyboard (#30): the document's first screen, drawn by the editor's
// own read-only preview. It's only to look at, so it's inert: no links, no
// scrolling, no focus. Nothing is fetched from the web for it, since pointing
// at a file isn't opening it.
import { ChangeDetectionStrategy, Component, ElementRef, NgZone, OnDestroy, effect, inject, input, signal, untracked } from '@angular/core';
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
const KEPT_PREVIEWS = 5;
const RELATIVE_SOURCE = 'mdzip-preview-src';

const isRelative = (source: string) => !!source && !/^(?:[a-z][a-z0-9+.-]*:|[\\/])/i.test(source);
const isWeb = (source: string) => /^\s*(?:https?:|[\\/]{2})/i.test(source);

// Takes out everything the preview would fetch from the web, and sets a .md
// file's own pictures aside until they're read.
export function preparePreviewHtml(html: string, markdown: boolean): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  for (const element of Array.from(doc.querySelectorAll('img, source, video, audio, image, use'))) {
    for (const attribute of ['src', 'srcset', 'poster', 'href', 'xlink:href']) {
      const value = element.getAttribute(attribute);
      if (value === null) continue;
      if (attribute === 'srcset' ? /(?:^|[\s,])(?:https?:|\/\/)/i.test(value) : isWeb(value)) element.removeAttribute(attribute);
    }
    if (element.localName !== 'img') continue;
    const source = element.getAttribute('src');
    if (source === null) {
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
    @if (document(); as doc) {
      <div class="recent-preview-page" inert aria-hidden="true">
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
          [markdownExtensions]="extensions()"
          (failed)="onFailed()"
        />
      </div>
    } @else if (note()) {
      <p class="recent-preview-note">{{ note() }}</p>
    }
  `,
  styles: `
    :host { display: block; min-width: 0; min-height: 0; }
    .recent-preview-page {
      height: 100%;
      overflow: hidden;
      border: 1px solid #dfe3e8;
      border-radius: 7px;
      background: #ffffff;
    }
    /* It doesn't scroll, so no scrollbar. */
    .recent-preview-page ::ng-deep .preview-pane { overflow: hidden !important; }
    .recent-preview-note { margin: 0; padding: 24px; text-align: center; color: #68717d; }
    /* With no room for a second column the tiles take the whole width. */
    @media (max-width: 899px) { :host { display: none; } }
    @media (prefers-color-scheme: dark) {
      .recent-preview-page { border-color: #3c3c3c; background: #1e1e1e; }
      .recent-preview-note { color: #9aa0a6; }
    }
  `,
})
export class RecentPreviewComponent implements OnDestroy {
  readonly path = input<string | null>(null);
  readonly colorScheme = input<MdzipColorSchemePreference>('system');
  // Studio's own (Mermaid, HTML picture sizes).
  readonly markdownExtensions = input<readonly MdzipMarkdownRenderExtension[]>([]);

  readonly document = signal<PreviewDocument | null>(null);
  readonly note = signal<string | null>(null);

  readonly controls = { preset: 'preview', toolbar: false, navigation: false, contextMenu: false, codeBlockTools: false } as const;
  readonly frontMatter = { enabled: false };

  private readonly zone = inject(NgZone);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly bridge = window.mdzipStudio?.recentPreview;
  private readonly kept = new Map<string, PreviewDocument>();
  private imageUrls: string[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private run = 0;

  private readonly ownExtension: MdzipMarkdownRenderExtension = {
    name: 'studio-recent-preview',
    sanitize: { addAttr: [RELATIVE_SOURCE] },
    transformHtml: (html, context) => preparePreviewHtml(html, context.sourceFormat === 'markdown'),
    mount: (container) => this.loadPictures(container),
  };
  readonly extensions = signal<readonly MdzipMarkdownRenderExtension[]>([this.ownExtension]);

  constructor() {
    effect(() => {
      const extensions = [...this.markdownExtensions(), this.ownExtension];
      untracked(() => this.extensions.set(extensions));
    });
    effect(() => {
      const path = this.path();
      untracked(() => this.follow(path));
    });
  }

  ngOnDestroy(): void {
    clearTimeout(this.timer);
    this.run++;
    this.releasePictures();
  }

  onFailed(): void {
    this.show(null, "Can't preview this file");
  }

  private follow(path: string | null): void {
    clearTimeout(this.timer);
    const run = ++this.run;
    this.timer = path
      ? setTimeout(() => void this.load(path, run), PREVIEW_DELAY_MS)
      : setTimeout(() => this.show(null, null), CLEAR_DELAY_MS);
  }

  private async load(path: string, run: number): Promise<void> {
    if (!this.bridge || getComputedStyle(this.host.nativeElement).display === 'none') return;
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
    if (document !== this.document()) this.releasePictures();
    this.document.set(document);
    this.note.set(note);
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
