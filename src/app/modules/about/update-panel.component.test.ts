import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UpdatePanelComponent, type UpdateState } from './update-panel.component';

const base: UpdateState = {
  status: 'idle', kind: 'install', asksPassword: false, needsReopen: false, installFailed: false, automatic: true, beta: false, back: false, version: null, url: null, notes: [], percent: 0, message: null,
};

async function open(state: Partial<UpdateState>, version?: string) {
  let change: (state: UpdateState) => void = () => undefined;
  const act = vi.fn().mockResolvedValue(undefined);
  const setAutomatic = vi.fn().mockResolvedValue(undefined);
  const setBeta = vi.fn().mockResolvedValue(undefined);
  const stop = vi.fn();
  vi.stubGlobal('mdzipStudio', {
    platform: 'win32',
    updates: {
      get: async () => ({ ...base, ...state }),
      act,
      setAutomatic,
      setBeta,
      onChange: (callback: typeof change) => { change = callback; return stop; },
    },
  });
  const fixture = TestBed.createComponent(UpdatePanelComponent);
  (fixture.componentInstance as unknown as { version: string }).version = version ?? '1.11.0';
  await fixture.whenStable();
  fixture.detectChanges();
  const element: HTMLElement = fixture.nativeElement;
  return {
    act,
    setAutomatic,
    setBeta,
    stop,
    fixture,
    text: () => element.textContent!.replace(/\s+/g, ' ').trim(),
    button: () => element.querySelector<HTMLButtonElement>('.update-actions button'),
    element,
    to: (next: Partial<UpdateState>) => { change({ ...base, ...next }); fixture.detectChanges(); },
  };
}

describe('UpdatePanelComponent', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('checks when there has been no check yet, and not again when there has', async () => {
    expect((await open({ status: 'idle' })).act).toHaveBeenCalledWith('check');
    const checked = await open({ status: 'current' });
    expect(checked.act).not.toHaveBeenCalled();
    expect(checked.text()).toContain("You're up to date.");
    checked.element.querySelector<HTMLButtonElement>('.update-link')!.click();
    expect(checked.act).toHaveBeenCalledWith('check');
  });

  it('goes from available to downloading to ready, one click each', async () => {
    const panel = await open({ status: 'available', version: '1.12.0' });
    expect(panel.text()).toContain('Version 1.12.0 is available.');
    expect(panel.button()!.textContent).toContain('Download update');
    panel.button()!.click();
    expect(panel.act).toHaveBeenLastCalledWith('download');
    panel.to({ status: 'downloading', version: '1.12.0', percent: 42 });
    expect(panel.text()).toContain('42%');
    expect(panel.button()).toBeNull();
    panel.to({ status: 'downloaded', version: '1.12.0', asksPassword: true });
    expect(panel.text()).toContain('You may be asked for your password.');
    expect(panel.button()!.textContent).toContain('Restart and install');
    panel.button()!.click();
    expect(panel.act).toHaveBeenLastCalledWith('install');
  });

  it("shows every skipped version's notes, without anything that could run", async () => {
    const panel = await open({
      status: 'available',
      version: '1.12.0',
      url: 'https://github.com/mdzip-project/mdzip-studio/releases/tag/v1.12.0',
      notes: [
        { version: '1.12.0', format: 'html', text: '<p>Newest</p><img src="x" onerror="alert(1)"><script>alert(2)</script>' },
        { version: '1.11.0', format: 'markdown', text: '**Older**' },
      ],
    });
    expect(Array.from(panel.element.querySelectorAll('.update-notes-version')).map((h) => h.textContent)).toEqual(['1.12.0', '1.11.0']);
    expect(panel.element.querySelector('.update-notes strong')!.textContent).toBe('Older');
    expect(panel.element.querySelector('.update-notes script')).toBeNull();
    expect(panel.element.querySelector('.update-notes')!.innerHTML).not.toContain('onerror');
    expect(panel.element.querySelector<HTMLAnchorElement>('.update-notes-heading a')!.href).toMatch(/\/releases\/tag\/v1\.12\.0$/);
  });

  it("leaves out other systems' changes, in either format", async () => {
    const panel = await open({
      status: 'available',
      version: '1.12.0',
      notes: [
        { version: '1.12.0', format: 'html', text: '<ul><li>On Windows, thumbnails</li><li>On Mac, Spotlight</li></ul>' },
        { version: '1.11.1', format: 'markdown', text: '- Math\n- On Linux, **search**' },
        { version: '1.11.0', format: 'markdown', text: '### Fixed\n\n- On Mac, a font' },
      ],
    });
    const notes = panel.element.querySelector('.update-notes')!.textContent!;
    expect(notes).toMatch(/1\.12\.0[\s\S]*thumbnails[\s\S]*1\.11\.1[\s\S]*Math/);
    expect(notes).not.toMatch(/Spotlight|search|1\.11\.0|Fixed/);
  });

  it('offers what each kind of copy can do', async () => {
    const label = async (state: Partial<UpdateState>) => (await open({ version: '1.12.0', ...state })).button()?.textContent?.trim();
    expect(await label({ status: 'available', kind: 'portable' })).toBe('Open download page');
    expect(await label({ status: 'available', kind: 'homebrew' })).toBe('Copy command');
    expect(await label({ status: 'available', kind: 'mac' })).toBe('Download update');
    expect(await label({ status: 'downloaded', kind: 'mac' })).toBe('Open installer and quit');
  });

  it('says so when a check or download fails, and lets you try again', async () => {
    expect((await open({ status: 'error', message: 'offline' })).text()).toContain("Couldn't check for updates.Try again");
    const failed = await open({ status: 'available', version: '1.12.0', message: 'net::ERR_FAILED' });
    expect(failed.text()).toContain("The download didn't finish.");
    expect(failed.button()!.textContent).toContain('Download update');
  });

  it('says so when an install fails, and lets you try again', async () => {
    const panel = await open({ status: 'downloaded', version: '1.12.0', asksPassword: true, installFailed: true });
    expect(panel.text()).toContain("The update wasn't installed. Studio needs your password to install it. You can try again.");
    expect(panel.button()!.textContent).toContain('Restart and install');
    panel.to({ status: 'downloaded', version: '1.12.0', installFailed: false });
    expect(panel.text()).not.toContain("wasn't installed");
  });

  it('asks you to open Studio again when it can’t ask for a password', async () => {
    const panel = await open({ status: 'available', version: '1.12.0', asksPassword: true, needsReopen: true });
    expect(panel.text()).toContain('quit Studio and open it again first');
    expect(panel.button()).toBeNull();
    expect((await open({ status: 'current', needsReopen: true })).text()).not.toContain('open it again');
  });

  it('shows nothing in the browser, and stops listening when About closes', async () => {
    vi.stubGlobal('mdzipStudio', undefined);
    const fixture = TestBed.createComponent(UpdatePanelComponent);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent.trim()).toBe('');
    const panel = await open({ status: 'current' });
    panel.fixture.destroy();
    expect(panel.stop).toHaveBeenCalled();
  });

  it('leaves GitHub alone with automatic checks off, until asked', async () => {
    const panel = await open({ status: 'idle', automatic: false });
    expect(panel.act).not.toHaveBeenCalled();
    expect(panel.text()).toContain("Studio hasn't checked for updates.");
    panel.element.querySelector<HTMLButtonElement>('.update-link')!.click();
    expect(panel.act).toHaveBeenCalledWith('check');
    const box = panel.element.querySelector<HTMLInputElement>('.update-automatic input')!;
    expect(box.checked).toBe(false);
    box.click();
    expect(panel.setAutomatic).toHaveBeenLastCalledWith(true);
    panel.to({ status: 'current', automatic: true });
    expect(panel.text()).not.toContain('only when you choose');
    box.click();
    expect(panel.setAutomatic).toHaveBeenLastCalledWith(false);
  });

  it('turns beta versions on and off, and says what that means', async () => {
    const panel = await open({ status: 'current' });
    const box = () => panel.element.querySelector<HTMLInputElement>('.update-beta input')!;
    expect(box().checked).toBe(false);
    expect(panel.text()).not.toContain('A beta may have bugs');
    box().click();
    expect(panel.setBeta).toHaveBeenLastCalledWith(true);
    panel.to({ status: 'current', beta: true });
    expect(box().checked).toBe(true);
    expect(panel.text()).toContain('A beta may have bugs');
    box().click();
    expect(panel.setBeta).toHaveBeenLastCalledWith(false);
  });

  it('goes back from a beta to the latest full release, in the same steps as an update', async () => {
    const panel = await open({ status: 'current', beta: true }, '1.12.0-beta.7');
    const back = () => panel.element.querySelector<HTMLButtonElement>('.update-back');
    back()!.click();
    expect(panel.act).toHaveBeenLastCalledWith('back');
    panel.to({ status: 'checking' });
    expect(back()).toBeNull();
    panel.to({ status: 'available', back: true, version: '1.11.0' });
    expect(panel.text()).toContain('Version 1.11.0 is the latest full release.');
    expect(panel.text()).toContain('Your documents and settings stay');
    expect(panel.text()).not.toContain('You keep this beta');
    expect(panel.element.querySelector('.update-notes')).toBeNull();
    expect(back()).toBeNull();
    expect(panel.button()!.textContent).toContain('Download version 1.11.0');
    panel.button()!.click();
    expect(panel.act).toHaveBeenLastCalledWith('download');
    panel.to({ status: 'downloaded', back: true, version: '1.11.0' });
    expect(panel.button()!.textContent).toContain('Restart and install');
    // A newer beta on offer doesn't take the choice away; a full release has none.
    panel.to({ status: 'available', beta: true, version: '1.12.0-beta.8' });
    expect(back()).not.toBeNull();
    expect((await open({ status: 'current' })).element.querySelector('.update-back')).toBeNull();
  });

  it('says a beta stays after turning them off, and has no choice where there are no updates', async () => {
    const panel = await open({ status: 'current' });
    panel.fixture.destroy();
    const fixture = TestBed.createComponent(UpdatePanelComponent);
    (fixture.componentInstance as unknown as { version: string }).version = '1.12.0-beta.1';
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('You keep this beta until a newer full release is out, or you go back.');
    expect((await open({ status: 'unavailable' })).element.querySelector('.update-beta')).toBeNull();
  });
});
