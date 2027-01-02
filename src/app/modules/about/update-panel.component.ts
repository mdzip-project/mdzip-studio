// Help > About: whether a newer Studio is out, what's new in it, and getting
// it. The main process keeps the state (electron/lib/update-state.js), shared
// with Help > Check for Updates; nothing downloads until you click.
import { Component, NgZone, OnDestroy, computed, inject, signal } from '@angular/core';
import { MdzipRenderingService, sanitizeMdzipHtml } from '@mdzip/editor';
import { ButtonModule } from 'primeng/button';
import { APP_VERSION } from '../../app-version';
import { notesForPlatform } from './platform-notes';

export interface UpdateNotes {
  version: string;
  format: 'html' | 'markdown';
  text: string;
}

export interface UpdateState {
  status: 'unavailable' | 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'downloaded' | 'error';
  kind: 'install' | 'mac' | 'homebrew' | 'portable';
  asksPassword: boolean;
  needsReopen: boolean;
  installFailed: boolean;
  automatic: boolean;
  beta: boolean;
  back: boolean;
  version: string | null;
  url: string | null;
  notes: UpdateNotes[];
  percent: number;
  message: string | null;
}

export type UpdateAction = 'check' | 'download' | 'install' | 'back';

export interface UpdatesBridge {
  get: () => Promise<UpdateState>;
  act: (action: UpdateAction) => Promise<void>;
  setAutomatic: (on: boolean) => Promise<void>;
  setBeta: (on: boolean) => Promise<void>;
  onChange: (callback: (state: UpdateState) => void) => () => void;
}

const RELEASES_URL = 'https://github.com/mdzip-project/mdzip-studio/releases';

@Component({
  selector: 'app-update-panel',
  standalone: true,
  imports: [ButtonModule],
  templateUrl: './update-panel.component.html',
  styleUrl: './update-panel.component.scss',
})
export class UpdatePanelComponent implements OnDestroy {
  readonly releasesUrl = RELEASES_URL;
  readonly state = signal<UpdateState | null>(null);
  readonly copied = signal(false);

  readonly hasUpdate = computed(() => {
    const status = this.state()?.status;
    return status === 'available' || status === 'downloading' || status === 'downloaded';
  });

  readonly notes = computed(() => (this.state()?.notes ?? []).map((entry) => ({
    version: entry.version,
    html: notesForPlatform(entry.format === 'markdown'
      ? new MdzipRenderingService().render({ markdown: entry.text }).html
      : sanitizeMdzipHtml(entry.text), window.mdzipStudio?.platform),
  })).filter((entry) => entry.html));

  // In a beta, unless it's offered already or an update is on its way.
  readonly canGoBack = computed(() => {
    const state = this.state();
    return !!state && this.version.includes('-') && !state.back && ['idle', 'current', 'available', 'error'].includes(state.status);
  });

  // The button for how this copy updates, or null when there's nothing to do.
  readonly action = computed<{ label: string; run: UpdateAction } | null>(() => {
    const state = this.state();
    if (state?.needsReopen) return null;
    if (state?.status === 'available') {
      if (state.kind === 'portable') return { label: 'Open download page', run: 'download' };
      if (state.kind === 'homebrew') return { label: this.copied() ? 'Copied' : 'Copy command', run: 'download' };
      return { label: state.back ? `Download version ${state.version}` : 'Download update', run: 'download' };
    }
    if (state?.status === 'downloaded') {
      return { label: state.kind === 'mac' ? 'Open installer and quit' : 'Restart and install', run: 'install' };
    }
    return null;
  });

  readonly hint = computed(() => {
    const state = this.state();
    if (state?.needsReopen && (state.status === 'available' || state.status === 'downloaded')) {
      return 'To install it, quit Studio and open it again first. Studio’s last update reopened it in a way that can’t ask for your password.';
    }
    if (state?.status === 'available' && state.back) {
      const keeps = 'Your documents and settings stay, but the beta’s new features go.';
      return state.kind === 'portable'
        ? `Replace this portable version with it. ${keeps}`
        : `It replaces this beta. ${keeps}`;
    }
    if (state?.status === 'available') {
      if (state.kind === 'homebrew') return 'You installed Studio with Homebrew. To update, run this in Terminal: brew upgrade --cask mdzip-studio';
      if (state.kind === 'portable') return 'This is the portable version, which doesn’t update itself. Replace it with the new one; your settings stay in the folder beside it.';
      return null;
    }
    if (state?.status === 'downloaded') {
      if (state.kind === 'mac') return `Drag ${state.back ? 'MDZip Studio' : 'the new MDZip Studio'} onto the Applications folder to replace this one.`;
      return `It also installs the next time you quit Studio.${state.asksPassword ? ' You may be asked for your password.' : ''}`;
    }
    return null;
  });

  readonly betaHint = computed(() => {
    if (this.state()?.beta) return 'New features before everyone else gets them. A beta may have bugs, so keep copies of important files.';
    return this.version.includes('-') && !this.state()?.back ? 'You keep this beta until a newer full release is out, or you go back.' : null;
  });

  protected version = APP_VERSION;
  private readonly zone = inject(NgZone);
  private readonly bridge: UpdatesBridge | undefined = window.mdzipStudio?.updates;
  private readonly stopListening = this.bridge?.onChange((state) => this.zone.run(() => this.state.set(state)));

  constructor() {
    void this.start();
  }

  ngOnDestroy(): void {
    this.stopListening?.();
  }

  // Shows the last check's result; checks only if there hasn't been one yet and
  // automatic checks are on.
  private async start(): Promise<void> {
    const state = await this.bridge?.get().catch(() => null);
    if (!state) return;
    this.state.set(state);
    if (state.status === 'idle' && state.automatic) this.act('check');
  }

  setAutomatic(event: Event): void {
    void this.bridge?.setAutomatic((event.target as HTMLInputElement).checked).catch(() => undefined);
  }

  setBeta(event: Event): void {
    void this.bridge?.setBeta((event.target as HTMLInputElement).checked).catch(() => undefined);
  }

  act(action: UpdateAction): void {
    void this.bridge?.act(action).catch(() => undefined);
    if (action === 'download' && this.state()?.kind === 'homebrew') {
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    }
  }
}
