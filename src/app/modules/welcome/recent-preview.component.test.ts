import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MdzipWorkspaceComponent } from '@mdzip/editor-ng';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLEAR_DELAY_MS, DRAW_WAIT_MS, FADE_MS, PREVIEW_DELAY_MS, RecentPreviewComponent, preparePreviewHtml, type RecentPreviewResult } from './recent-preview.component';

@Component({ selector: 'mdzip-workspace', standalone: true, template: '' })
class FakeWorkspace {
  readonly bytes = input<unknown>();
  readonly fileName = input<string>();
  readonly mode = input<string>();
  readonly sourceFormat = input<string>();
  readonly controls = input<unknown>();
  readonly initialLayout = input<string>();
  readonly contentDensity = input<string>();
  readonly initialColorScheme = input<string>();
  readonly frontMatter = input<unknown>();
  readonly markdownExtensions = input<unknown>();
}

const text = (value: string) => new TextEncoder().encode(value);

describe('RecentPreviewComponent', () => {
  const read = vi.fn<(path: string, stamp: string | null) => Promise<RecentPreviewResult>>();

  function create() {
    const fixture = TestBed.createComponent(RecentPreviewComponent);
    const point = async (path: string | null, wait: number) => {
      fixture.componentRef.setInput('path', path);
      fixture.detectChanges();
      await vi.advanceTimersByTimeAsync(wait);
      fixture.detectChanges();
    };
    return { fixture, component: fixture.componentInstance, element: fixture.nativeElement as HTMLElement, point };
  }

  beforeEach(() => {
    vi.useFakeTimers();
    read.mockReset().mockImplementation(async (path) => ({ format: 'markdown', bytes: text(`# ${path}`), stamp: '1' }));
    vi.stubGlobal('mdzipStudio', { recentPreview: { read, image: vi.fn() } });
    TestBed.overrideComponent(RecentPreviewComponent, {
      remove: { imports: [MdzipWorkspaceComponent] },
      add: { imports: [FakeWorkspace] },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('shows a file after a short wait, and nothing once the pointer leaves', async () => {
    const { component, element, point } = create();
    await point('C:\\docs\\a.md', PREVIEW_DELAY_MS - 1);
    expect(read).not.toHaveBeenCalled();
    await point('C:\\docs\\a.md', 1);
    expect(component.document()?.fileName).toBe('a.md');
    expect(element.querySelector('.recent-preview-page')?.hasAttribute('inert')).toBe(true);
    await point(null, CLEAR_DELAY_MS);
    expect(component.document()).toBeNull();
    await point(null, FADE_MS);
    expect(element.querySelector('.recent-preview-page')).toBeNull();
  });

  it('keeps what was there until the next page is drawn, then fades', async () => {
    const { component, element, point } = create();
    const pages = () => component.pages().map((page) => [page.document?.fileName ?? page.note, page.ready, page.leaving]);
    const drawn = () => {
      const own = component.pages().at(-1)!.extensions.at(-1)!;
      void own.mount!(document.createElement('div'), {} as never);
    };
    await point('/a.md', PREVIEW_DELAY_MS);
    expect(pages()).toEqual([['a.md', false, false]]);
    expect(component.covered()).toBe(false);
    drawn();
    await point('/a.md', 0);
    expect(pages()).toEqual([['a.md', true, false]]);
    expect(element.querySelector('.recent-preview-rest')?.classList.contains('away')).toBe(true);

    await point('/b.md', PREVIEW_DELAY_MS);
    expect(pages()).toEqual([['a.md', true, false], ['b.md', false, false]]);
    await point('/b.md', DRAW_WAIT_MS);
    expect(pages()).toEqual([['a.md', true, false], ['b.md', true, false]]);
    await point('/b.md', FADE_MS);
    expect(pages()).toEqual([['b.md', true, false]]);

    await point(null, CLEAR_DELAY_MS);
    expect(pages()).toEqual([['b.md', true, true]]);
    expect(component.covered()).toBe(false);
    await point(null, FADE_MS);
    expect(pages()).toEqual([]);
  });

  it('reads nothing while the pointer sweeps down the list', async () => {
    const { point } = create();
    for (const path of ['/a.md', '/b.md', '/c.md', null]) await point(path, 50);
    await vi.advanceTimersByTimeAsync(1000);
    expect(read).not.toHaveBeenCalled();
  });

  it('drops a slow read when the pointer has moved on', async () => {
    let finish: (result: RecentPreviewResult) => void = () => undefined;
    read.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const { component, point } = create();
    await point('/slow.md', PREVIEW_DELAY_MS);
    await point('/next.md', PREVIEW_DELAY_MS);
    finish({ format: 'markdown', bytes: text('slow'), stamp: '1' });
    await vi.advanceTimersByTimeAsync(0);
    expect(component.document()?.path).toBe('/next.md');
  });

  it('keeps the last few, asking only whether they changed', async () => {
    const { component, point } = create();
    await point('/a.md', PREVIEW_DELAY_MS);
    const first = component.document();
    await point(null, CLEAR_DELAY_MS);
    read.mockResolvedValueOnce({ unchanged: true });
    await point('/a.md', PREVIEW_DELAY_MS);
    expect(read.mock.calls.at(-1)).toEqual(['/a.md', '1']);
    expect(component.document()).toBe(first);
    for (const path of ['/b.md', '/c.md', '/d.md', '/e.md', '/f.md', '/a.md']) await point(path, PREVIEW_DELAY_MS);
    expect(read.mock.calls.at(-1)).toEqual(['/a.md', null]);
  });

  it('says so when a file is missing, too big or unreadable', async () => {
    const { element, point } = create();
    for (const [error, note] of [['not-found', 'moved or deleted'], ['too-large', 'Too big'], ['unreadable', "Can't preview this file"]]) {
      read.mockResolvedValueOnce({ error });
      await point(`/${error}.md`, PREVIEW_DELAY_MS);
      expect(element.textContent).toContain(note);
    }
    read.mockRejectedValueOnce(new Error('gone'));
    await point('/x.md', PREVIEW_DELAY_MS);
    expect(element.textContent).toContain("Can't preview this file");
  });

  it('draws a Mermaid file as a diagram', async () => {
    read.mockResolvedValueOnce({ format: 'mermaid', bytes: text('graph TD; A-->B\n'), stamp: '1' });
    const { component, point } = create();
    await point('/orders.mmd', PREVIEW_DELAY_MS);
    expect(component.document()?.sourceFormat).toBe('markdown');
    expect(new TextDecoder().decode(component.document()!.bytes)).toBe('```mermaid\ngraph TD; A-->B\n```\n');
  });
});

describe('preparePreviewHtml', () => {
  it('leaves nothing to fetch from the web', () => {
    const html = preparePreviewHtml(
      '<p><img src="https://x.test/a.png" alt="A chart"><img src="//x.test/b.png">'
      + '<picture><source srcset="a.png 1x, https://x.test/c.png 2x"><img src="blob:1"></picture>'
      + '<video src="http://x.test/v.mp4" poster="https://x.test/p.png"></video></p>', false);
    expect(html).not.toContain('x.test');
    expect(html).toContain('<span class="recent-preview-web-image">A chart</span>');
    expect(html).toContain('<span class="recent-preview-web-image">Image from the web</span>');
    expect(html).toContain('<img src="blob:1">');
  });

  it('keeps the side an image from the web is on, and the link around it', () => {
    expect(preparePreviewHtml('<a href="#x"><img src="https://x.test/a.png" alt="Logo" align="right"></a>', true))
      .toBe('<a href="#x"><span class="recent-preview-web-image recent-preview-web-image-right">Logo</span></a>');
  });

  it("sets a .md file's own pictures aside, and leaves an .mdz's to the editor", () => {
    expect(preparePreviewHtml('<img src="img/a.png">', true)).toBe('<img mdzip-preview-src="img/a.png">');
    expect(preparePreviewHtml('<img src="img/a.png">', false)).toBe('<img src="img/a.png">');
    expect(preparePreviewHtml('<img src="data:image/png;base64,AA">', true)).toBe('<img src="data:image/png;base64,AA">');
  });
});
