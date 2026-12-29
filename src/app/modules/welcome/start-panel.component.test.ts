import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_VERSION } from '../../app-version';
import { StorageService } from '../../core/services/storage.service';
import { TIPS, WHATS_NEW, minorVersion, startPanelKind } from './start-panel-content';
import { StartPanelComponent } from './start-panel.component';

describe('startPanelKind', () => {
  const kind = (state: Parameters<typeof startPanelKind>[0], recents: boolean, version = '1.11.2') =>
    startPanelKind(state, recents, version, '1.11');

  it('welcomes a first run, until there is a recent file', () => {
    expect(kind(null, false)).toBe('welcome');
    expect(kind({ welcomed: false, seen: '1.11' }, false)).toBe('welcome');
    expect(kind({ welcomed: false, seen: '1.11' }, true)).toBe('tip');
    expect(kind({ welcomed: true, seen: '1.11' }, false)).toBe('tip');
  });

  it("shows what's new after an update, once, and only when it's about this version", () => {
    expect(kind(null, true)).toBe('whats-new');
    expect(kind({ welcomed: true, seen: '1.10' }, false)).toBe('whats-new');
    expect(kind({ welcomed: true, seen: '1.11' }, true)).toBe('tip');
    expect(kind({ welcomed: true, seen: '1.11' }, true, '1.12.0')).toBe('tip');
  });
});

describe('StartPanelComponent', () => {
  let stored: Record<string, unknown>;

  function create(hasRecents: boolean) {
    const fixture = TestBed.createComponent(StartPanelComponent);
    fixture.componentRef.setInput('hasRecents', hasRecents);
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    const click = (label: string) => {
      const button = Array.from(element.querySelectorAll('button')).find((b) => b.textContent!.trim() === label || b.title === label);
      expect(button, label).toBeTruthy();
      button!.click();
      fixture.detectChanges();
    };
    return { fixture, component: fixture.componentInstance, element, click, title: () => element.querySelector('h3')!.textContent! };
  }

  beforeEach(() => {
    stored = {};
    vi.stubGlobal('mdzipStudio', { isElectron: true, platform: 'win32' });
    TestBed.configureTestingModule({
      providers: [{
        provide: StorageService,
        useValue: {
          getItem: (key: string, fallback: unknown = null) => stored[key] ?? fallback,
          setItem: (key: string, value: unknown) => { stored[key] = value; },
        },
      }],
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('welcomes a new user, then gives tips, never what is new in the version they began with', () => {
    const first = create(false);
    expect(first.title()).toBe('Welcome to MDZip Studio');
    const sample = vi.fn();
    first.component.openSample.subscribe(sample);
    first.click('Open the sample document');
    expect(sample).toHaveBeenCalled();
    expect(create(false).title()).toBe('Welcome to MDZip Studio');
    expect(create(true).title()).toBe(TIPS[0].title);
    // Clearing Recent doesn't bring the welcome back.
    expect(create(false).title()).toBe(TIPS[1].title);
  });

  it('closes the welcome for good', () => {
    const panel = create(false);
    panel.click('Close');
    expect(panel.title()).toBe(TIPS[0].title);
    expect(create(false).title()).toBe(TIPS[1].title);
  });

  it("shows someone who updated what's new until they close it", () => {
    if (minorVersion(APP_VERSION) !== WHATS_NEW.version) return;
    expect(create(true).title()).toContain(WHATS_NEW.version);
    const again = create(true);
    expect(again.element.textContent).toContain('File Explorer');
    expect(again.element.textContent).not.toContain('Finder');
    const changelog = vi.fn();
    again.component.changelog.subscribe(changelog);
    again.click('See all changes');
    expect(changelog).toHaveBeenCalled();
    again.click('Close');
    expect(again.title()).toBe(TIPS[0].title);
    expect(create(true).title()).toBe(TIPS[1].title);
  });

  it('goes round the tips, and opens the help about one', () => {
    stored['startPanel'] = { welcomed: true, seen: WHATS_NEW.version };
    const panel = create(true);
    const help = vi.fn();
    panel.component.help.subscribe(help);
    panel.click('Learn more');
    expect(help).toHaveBeenCalledWith(TIPS[0].help);
    for (let i = 0; i < TIPS.length; i++) panel.click('Next tip');
    expect(panel.title()).toBe(TIPS[0].title);
  });
});
