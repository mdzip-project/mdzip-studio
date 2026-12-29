// The start screen's right side when no recent file is pointed at: a welcome
// on the first run, what's new after an update, and otherwise a tip.
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { NgIconComponent, provideIcons } from '@ng-icons/core';
import { lucideBookOpen, lucideCircleHelp, lucideFileInput, lucideLightbulb, lucideSettings, lucideSparkles, lucideX } from '@ng-icons/lucide';
import { APP_VERSION } from '../../app-version';
import { StorageService } from '../../core/services/storage.service';
import { Highlight, StartPanelKind, StartPanelState, TIPS, WHATS_NEW, minorVersion, startPanelKind } from './start-panel-content';

const STATE_KEY = 'startPanel';
const TIP_KEY = 'startPanelTip';

@Component({
  selector: 'app-start-panel',
  standalone: true,
  imports: [NgIconComponent],
  providers: [provideIcons({ lucideBookOpen, lucideCircleHelp, lucideFileInput, lucideLightbulb, lucideSettings, lucideSparkles, lucideX })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './start-panel.component.html',
  styleUrl: './start-panel.component.scss',
  host: { '[class.welcome]': "kind() === 'welcome'" },
})
export class StartPanelComponent {
  readonly hasRecents = input(false);
  readonly openSample = output<void>();
  readonly importDocument = output<void>();
  readonly systemIntegration = output<void>();
  readonly changelog = output<void>();
  readonly help = output<{ page: string; anchor: string | null }>();

  readonly desktop = !!window.mdzipStudio?.isElectron;
  readonly whatsNewVersion = WHATS_NEW.version;
  readonly highlights = WHATS_NEW.highlights.filter(isForThisPlatform);
  private readonly tips = TIPS.filter(isForThisPlatform);

  private readonly storage = inject(StorageService);
  private readonly state = signal(this.storage.getItem<StartPanelState>(STATE_KEY));
  readonly kind = computed<StartPanelKind>(() => startPanelKind(this.state(), this.hasRecents(), APP_VERSION));

  // The one after the last one shown.
  private readonly tipIndex = signal(this.storage.getItem<number>(TIP_KEY, 0) ?? 0);
  readonly tip = computed(() => this.tips[this.tipIndex() % this.tips.length]);

  constructor() {
    effect(() => {
      const kind = this.kind();
      untracked(() => this.shown(kind));
    });
  }

  close(): void {
    this.save({ welcomed: true, seen: this.kind() === 'whats-new' ? WHATS_NEW.version : this.state()?.seen ?? minorVersion(APP_VERSION) });
  }

  nextTip(): void {
    this.tipIndex.update((index) => (index + 1) % this.tips.length);
    this.keepNextTip();
  }

  private shown(kind: StartPanelKind): void {
    const state = this.state();
    // Someone new hasn't missed anything: no What's new for this version.
    if (kind === 'welcome') {
      if (!state) this.save({ welcomed: false, seen: minorVersion(APP_VERSION) });
      return;
    }
    // Clearing Recent later doesn't bring the welcome back.
    if (!state?.welcomed) this.save({ welcomed: true, seen: state?.seen ?? null });
    if (kind === 'tip') this.keepNextTip();
  }

  private keepNextTip(): void {
    this.storage.setItem(TIP_KEY, (this.tipIndex() + 1) % this.tips.length);
  }

  private save(state: StartPanelState): void {
    this.storage.setItem(STATE_KEY, state);
    this.state.set(state);
  }
}

function isForThisPlatform({ platform }: Highlight): boolean {
  return !platform || platform === window.mdzipStudio?.platform;
}
