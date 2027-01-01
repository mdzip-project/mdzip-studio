import { NgTemplateOutlet } from '@angular/common';
import { Component, EventEmitter, Input, OnChanges, OnDestroy, Output, SimpleChanges, computed, signal } from '@angular/core';
import { HELP_SECTIONS } from './help-sections';
import type { MenuItem } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { MenuModule } from 'primeng/menu';
import { SplitButtonModule } from 'primeng/splitbutton';
import { TabsModule } from 'primeng/tabs';
import { NgIconComponent, provideIcons } from '@ng-icons/core';
import { lucideCircleArrowUp, lucideCircleCheck, lucideCircleHelp, lucideCircleX } from '@ng-icons/lucide';

// What the main process reports for Help > System Integration… (studio#11);
// see electron/lib/system-integration.js.
export interface SystemIntegrationHelperCard {
  id: string;
  name: string;
  purpose: string;
  url: string;
  installCommand: string | null;
  // The command that removes it, and what it leaves behind, if anything.
  uninstallCommand?: string | null;
  uninstallNote?: string | null;
  // What installing it costs ("About 45 MB to download."), if known.
  size?: string | null;
  // What its install command needs first ('Python', 'Node.js', 'winget'...),
  // and whether the card names it even when it's there.
  requires?: string | null;
  requiresAlways?: boolean;
  // `requires` names several package managers, any one of which would do
  // ("winget, Scoop or Chocolatey"), and none is here: no Get button, just
  // its download page.
  requiresOneOf?: boolean;
}

export interface SystemIntegrationHelper extends SystemIntegrationHelperCard {
  installed: boolean;
  version: string | null;
  // Kinds of file it can't read for want of a package ('docx', 'pptx', ...):
  // markitdown-mdz without MarkItDown's readers. Absent or [] when it has them.
  missingReaders?: string[];
  // Not installed, and neither is what installs it (`requires`).
  requirementMissing?: boolean;
  // Several ways to install (Windows: winget, Scoop, Chocolatey): the one
  // Studio picked (null: none it trusts), and each one for the Install menu.
  installVia?: string | null;
  installChoices?: InstallChoice[];
  // Installed: what installed it ("Scoop", "winget"), when Studio can tell.
  installedWith?: string | null;
}

// A way to install a helper, in its Install menu. present: the package
// manager runs here, so it can be picked; usable: Studio would pick it itself
// (for winget, its source also answers).
export interface InstallChoice {
  kind: string;
  name: string;
  present: boolean;
  usable: boolean;
  command: string | null;
  // Not here, but Studio can install it first (Scoop: no administrator rights).
  bootstrap?: boolean;
}

// The Install menu's entries: the ways that can be picked, in Studio's order
// (winget when it runs but its source didn't answer says it may not work);
// then a missing Scoop, offered with Scoop installed first; then the rest,
// shown but not pickable. Each one's command is its tooltip.
export function installMenuItems(choices: readonly InstallChoice[], programName: string, pick: (kind: string) => void): MenuItem[] {
  const item = (choice: InstallChoice, label: string): MenuItem => ({
    label,
    title: choice.command ?? undefined,
    disabled: !choice.present && !choice.bootstrap,
    command: () => pick(choice.kind),
  });
  return [
    ...choices.filter((choice) => choice.present).map((choice) => item(choice, `Install with ${choice.name}${choice.usable ? '' : ' (may not work here)'}`)),
    ...choices.filter((choice) => !choice.present && choice.bootstrap).map((choice) => item(choice, `Install ${choice.name}, then ${programName}`)),
    ...choices.filter((choice) => !choice.present && !choice.bootstrap).map((choice) => item(choice, `Install with ${choice.name} (not installed)`)),
  ];
}

// The missing readers in words: ['docx', 'pptx', 'xlsx', 'xls'] -> "Word,
// PowerPoint and Excel". Unknown kinds by their extension.
const READER_NAMES: Record<string, string> = { docx: 'Word', pptx: 'PowerPoint', xlsx: 'Excel', xls: 'Excel', pdf: 'PDF' };
// The line under a helper's purpose: what it needs (Python, Node.js; winget
// or Homebrew only when missing) and what installing it costs.
export function helperFacts(helper: SystemIntegrationHelper): string {
  const parts: string[] = [];
  if (helper.requires && (helper.requiresAlways || (!helper.installed && helper.requirementMissing))) {
    parts.push(`Needs ${helper.requires}.`);
  }
  if (helper.size && !helper.installed) parts.push(helper.size);
  return parts.join(' ');
}

export function readerNames(kinds: readonly string[]): string {
  const names = [...new Set(kinds.map((kind) => READER_NAMES[kind] ?? `.${kind}`))];
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

// studio: the portable version only (installing Studio itself).
export type WindowsCardId = 'studio' | 'markdown' | 'preview' | 'search' | 'outlook';

// The cards, at once; each one's state is checked on its own
// (checkSystemIntegration), so a slow check doesn't hold up the others.
export interface SystemIntegrationCards {
  platform: string;
  portable: boolean;
  windows: WindowsCardId[];
  // Linux: 'linux-preview', the file manager's preview, and 'file-search'.
  linux?: string[];
  // Mac: 'file-search', Spotlight.
  mac?: string[];
  helpers: SystemIntegrationHelperCard[];
  // AI apps the MDZip MCP server can be connected to; ids are 'ai:<app>'.
  aiTools?: AiToolCard[];
}

// An AI app's card: `json` and `toml` apps are connected by changing their
// settings file, `cli` ones (Claude Code) by their own command in a terminal window.
export interface AiToolCard {
  id: string;
  name: string;
  kind: 'json' | 'toml' | 'cli';
  // What to do for a change to take effect.
  restart: string;
  // Where to get it; its card's title links there.
  url?: string;
}

// An AI app's state (electron/lib/ai-tools.js aiToolStatus). server: the
// MDZip server it has, and whether it's the standalone one Studio adds
// (which Studio may remove). node: whether Node.js 20 or later is there.
export interface AiToolStatus {
  state: 'not-found' | 'unsupported' | 'connected' | 'not-connected' | 'unreadable';
  file?: string | null;
  server?: { name: string; standalone: boolean } | null;
  node?: { ok: boolean; version: string | null } | null;
  command?: string | null;
}

// Linux: whether the file manager previews .mdz files (electron/lib/
// system-integration.js linuxPreviewStatus). previewer: Sushi for GNOME
// Files, nemo-preview for Nemo. command: what installs a missing previewer.
export interface LinuxPreviewStatus {
  // off: Sushi 50 or earlier, where the preview is turned on for each user.
  state: 'on' | 'off' | 'previewer-missing' | 'previewer-old' | 'not-installed' | 'unsupported';
  desktop: 'gnome' | 'cinnamon' | 'other';
  previewer?: 'sushi' | 'nemo-preview';
  version?: string | null;
  needs?: string;
  // previewer-old: the newer Sushi the package manager offers, if any.
  available?: string;
  // on with Sushi 50 or earlier: on for this user only.
  perUser?: boolean;
  command?: string | null;
  name?: string | null;
}

// Mac and Linux: whether the computer's search looks inside .mdz files
// (electron/lib/file-search.js fileSearchStatus).
export interface FileSearchStatus {
  state: 'on' | 'off' | 'not-installed' | 'unsupported';
  search: 'spotlight' | 'gnome' | 'nemo' | 'kde' | null;
}

// The name Windows shows for Studio (package.json's productName).
const STUDIO_APP_NAME = 'MDZip Studio';

export interface SystemIntegrationStatus {
  platform: string;
  portable: boolean;
  // via: how the choice is made: Windows 11's Settings page, or Windows 10's dialog.
  // unregistered: not an all-users install with Explorer integration, so
  // Windows doesn't offer Studio for .md files.
  // opener, mdzOpener: the app Windows opens .md and .mdz files with. A null
  // name: no app is chosen. Null, or missing: Windows didn't say.
  markdownDefault: {
    state: 'default' | 'not-default' | 'unregistered' | 'unsupported';
    via?: 'settings' | 'dialog';
    opener?: { name: string | null } | null;
    mdzOpener?: { name: string | null } | null;
  } | null;
  previewHandler:
    | { state: 'not-installed' | 'portable' }
    // off: turned off for everyone on the computer (File Explorer ignores
    // per-user settings). other: another program's .mdz preview, which
    // Explorer shows while Studio's is off.
    | { state: 'installed' | 'off'; other?: { clsid: string; name: string | null } | null }
    | { state: 'other'; handler: string }
    | { state: 'broken'; reason: 'files' }
    | null;
  // Whether Windows Search finds .mdz files by the words inside them. other:
  // another program's search filter is set up for .mdz.
  search?: { state: 'installed' | 'off' | 'not-installed' | 'portable' | 'other' | 'broken' } | null;
  outlook:
    | { state: 'not-found' }
    | { state: 'allowed' | 'blocked' | 'managed'; version: string; managed: boolean }
    | null;
  // The portable version only: whether Studio is also installed ('machine'
  // for all users, 'user' for one), and if not, the package manager that can
  // install it (winget, else Chocolatey) and its command.
  studio?: { installed: 'machine' | 'user' | null; via: 'winget' | 'choco' | null; command: string | null } | null;
  helpers: SystemIntegrationHelper[];
}

export type SystemIntegrationAction =
  | 'markdown-default'
  | 'outlook-allow'
  | 'outlook-undo'
  | 'preview-off'
  | 'preview-on'
  | 'search-off'
  | 'search-on'
  | 'linux-preview-on'
  | 'linux-preview-off'
  | 'file-search-on'
  | 'file-search-off'
  | 'install-helper'
  | 'upgrade-helper'
  | 'uninstall-helper'
  | 'install-studio'
  | 'open-studio'
  | 'ai-connect'
  | 'ai-disconnect'
  | 'open-page';

// Each helper program's newest published version (null when it couldn't be
// found out) and the command that updates it here.
export type HelperLatestVersions = Record<string, { latest: string | null; upgradeCommand: string | null }>;

export interface SystemIntegrationActionResult {
  ok: boolean;
  error?: string;
  command?: string;
  // A terminal window was opened (Claude Code), and reports when it's done.
  started?: boolean;
}

// The dialog's tabs: Windows, Mac or Linux (this computer's), Import &
// export (the helper programs) and AI tools (when Studio knows any AI apps).
export type SystemIntegrationTab = 'windows' | 'mac' | 'linux' | 'helpers' | 'ai';

const TAB_LABELS: Record<SystemIntegrationTab, string> = { windows: 'Windows', mac: 'Mac', linux: 'Linux', helpers: 'Import & export', ai: 'AI tools' };
const SEARCH_TITLE = 'Search inside .mdz files';
// The tab last looked at, for the next time the dialog opens.
const LAST_TAB_KEY = 'mdzip.systemIntegration.tab';

// good: a check; warn: a red X; off: a grey X; update: an arrow (a newer
// version of a helper program is out); checking: a spinner, until its check
// answers. Each has its own shape.
type Tone = 'good' | 'warn' | 'off' | 'update' | 'checking';

const TONE_ICONS: Record<Tone, string> = {
  good: 'lucideCircleCheck',
  warn: 'lucideCircleX',
  off: 'lucideCircleX',
  update: 'lucideCircleArrowUp',
  checking: '',
};

const WINDOWS_TITLES: Record<WindowsCardId, string> = {
  studio: 'Install MDZip Studio',
  markdown: 'Open .md files with MDZip Studio',
  preview: 'Previews in File Explorer',
  search: 'Search inside .mdz files',
  outlook: '.mdz attachments in Outlook',
};

interface HelperRow {
  helper: SystemIntegrationHelper;
  tone: Tone;
  status: string;
  // The command the row's button runs, shown so you can see what it does.
  command: string | null;
  // install-choose: no way Studio trusts, but some are here: the Install
  // menu, from a plain button.
  action: 'install' | 'install-choose' | 'update' | 'readers' | 'requires' | null;
  // Several ways to install: the Install button's label ("Install with
  // Scoop") and its menu of all of them.
  installLabel?: string;
  installMenu?: MenuItem[];
  // What it needs and costs, under its purpose: "Needs Python. About 115 MB to download."
  facts: string;
}

interface Row {
  id: string;
  title: string;
  // Where the title links (open-page with the row's id): an AI app's site.
  url?: string | null;
  tone: Tone;
  status: string;
  detail: string;
  action?: { label: string; run: () => void; secondary?: boolean };
  // A second, lesser button, after the first.
  more?: { label: string; run: () => void };
  // The command the button runs, shown so you can see what it does.
  command?: string | null;
  // A note under it, after a change ("Restart Grok Build for this to take effect.").
  note?: string | null;
}

@Component({
  selector: 'app-system-integration-dialog',
  standalone: true,
  imports: [ButtonModule, DialogModule, MenuModule, NgIconComponent, NgTemplateOutlet, SplitButtonModule, TabsModule],
  providers: [provideIcons({ lucideCircleArrowUp, lucideCircleCheck, lucideCircleHelp, lucideCircleX })],
  template: `
    <p-dialog
      header="System Integration"
      [visible]="visible"
      (visibleChange)="visibleChange.emit($event)"
      [modal]="true"
      [style]="{ width: 'min(94vw, 680px)' }"
      styleClass="si-dialog"
    >
      <div class="si">
        @if (loading() && !status()) {
          <p class="si-loading">Checking this computer…</p>
        }
        @if (error()) {
          <p class="si-error">{{ error() }}</p>
        }
        @if (status(); as s) {
          <p-tabs [value]="currentTab()" (valueChange)="selectTab($any($event))" styleClass="si-tabs">
            <p-tablist>
              @for (tab of tabs(); track tab.id) {
                <p-tab [value]="tab.id">
                  {{ tab.label }}
                  @if (tab.attention; as attention) {
                    <span [class]="'si-dot si-dot-' + attention" role="img" [attr.aria-label]="attention === 'warn' ? 'Needs attention' : 'Update available'" [attr.title]="attention === 'warn' ? 'Needs attention' : 'Update available'"></span>
                  }
                </p-tab>
              }
            </p-tablist>
            <p-tabpanels>
              @if (windowsRows().length) {
                <p-tabpanel value="windows">
                  <p class="si-intro">How Windows, File Explorer and Outlook handle Markdown and .mdz files.</p>
                  <ul class="si-rows">
                    @for (row of windowsRows(); track row.id) {
                      <ng-container *ngTemplateOutlet="cardRow; context: { $implicit: row }" />
                    }
                  </ul>
                </p-tabpanel>
              }
              @if (macRows().length) {
                <p-tabpanel value="mac">
                  <p class="si-intro">How your Mac finds .mdz files.</p>
                  <ul class="si-rows">
                    @for (row of macRows(); track row.id) {
                      <ng-container *ngTemplateOutlet="cardRow; context: { $implicit: row }" />
                    }
                  </ul>
                </p-tabpanel>
              }
              @if (linuxRows().length) {
                <p-tabpanel value="linux">
                  <p class="si-intro">How your file manager shows and finds Markdown and .mdz files.</p>
                  <ul class="si-rows">
                    @for (row of linuxRows(); track row.id) {
                      <ng-container *ngTemplateOutlet="cardRow; context: { $implicit: row }" />
                    }
                  </ul>
                </p-tabpanel>
              }
              <p-tabpanel value="helpers">
                <p class="si-intro">
                  Studio works without these. File &gt; Import… and File &gt; Export… use them when they're installed.
                  <button type="button" class="si-help" title="Help: Helper programs" aria-label="Help: Helper programs" (click)="showHelp('helpers')">
                    <ng-icon name="lucideCircleHelp" size="15" aria-hidden="true" />
                  </button>
                </p>
                <ul class="si-rows">
                  @for (row of helperRows(); track row.helper.id) {
                    @let helper = row.helper;
                    <li class="si-row">
                      <div class="si-main">
                        <div class="si-title">
                          <button type="button" class="si-title-link" [attr.title]="helper.url" [disabled]="locked()" (click)="openPage(helper.id)">{{ helper.name }}</button>
                          <button type="button" class="si-help" [attr.title]="'Help: ' + helper.name" [attr.aria-label]="'Help: ' + helper.name" (click)="showHelp(helper.id)">
                            <ng-icon name="lucideCircleHelp" size="15" aria-hidden="true" />
                          </button>
                        </div>
                        <div [class]="'si-status si-' + row.tone">
                          @if (row.tone === 'checking') {
                            <span class="si-spinner" aria-hidden="true"></span>
                          } @else {
                            <ng-icon [name]="toneIcon(row.tone)" size="15" aria-hidden="true" />
                          }
                          {{ row.status }}
                        </div>
                        <p class="si-detail">{{ helper.purpose }}</p>
                        @if (row.facts) {
                          <p class="si-detail si-facts">{{ row.facts }}</p>
                        }
                        @if (row.command) {
                          <code class="si-command">{{ row.command }}</code>
                        }
                        @if (confirmUninstall() === helper.id) {
                          <div class="si-confirm" role="group" [attr.aria-label]="'Uninstall ' + helper.name">
                            <p class="si-confirm-title">Uninstall {{ helper.name }}?</p>
                            <p class="si-detail">Studio's Import and Export can't use it afterwards, and neither can other programs that do.@if (helper.uninstallNote) { {{ helper.uninstallNote }}}</p>
                            <code class="si-command">{{ helper.uninstallCommand }}</code>
                            <div class="si-confirm-actions">
                              <p-button label="Uninstall" size="small" severity="danger" [disabled]="locked()" (onClick)="uninstall(helper)" />
                              <p-button label="Cancel" size="small" severity="secondary" [text]="true" [disabled]="locked()" (onClick)="confirmUninstall.set(null)" />
                            </div>
                          </div>
                        }
                        @if (copyHint() === helper.id) {
                          <p class="si-note">Run this command in a terminal, then click Check Again.</p>
                        }
                      </div>
                      <div class="si-actions">
                        @if (row.action === 'install' && row.installMenu) {
                          <p-splitbutton
                            [label]="row.installLabel"
                            [model]="row.installMenu"
                            size="small"
                            [disabled]="locked()"
                            [expandAriaLabel]="'Other ways to install ' + helper.name"
                            (onClick)="install(helper)"
                          />
                        } @else if (row.action === 'install-choose') {
                          <p-button label="Install with…" size="small" [disabled]="locked()" (onClick)="installMenu.toggle($event)" />
                          <p-menu #installMenu [model]="row.installMenu" [popup]="true" appendTo="body" />
                        } @else if (row.action === 'install') {
                          <p-button label="Install" size="small" [disabled]="locked()" (onClick)="install(helper)" />
                        } @else if (row.action === 'update') {
                          <p-button label="Update" size="small" [disabled]="locked()" (onClick)="update(helper)" />
                        } @else if (row.action === 'requires') {
                          <p-button [label]="'Get ' + helper.requires" size="small" [disabled]="locked()" (onClick)="openPage('requires:' + helper.id)" />
                        } @else if (row.action === 'readers') {
                          <p-button label="Add Readers" size="small" [disabled]="locked()" (onClick)="install(helper)" />
                        }
                        <!-- Nothing here can install it: the download page is the way, as a button. -->
                        @if (!row.installMenu && !helper.installed && !helper.installCommand) {
                          <p-button
                            label="Download Page"
                            size="small"
                            severity="secondary"
                            [outlined]="true"
                            [disabled]="locked()"
                            (onClick)="openPage(helper.id)"
                          />
                        }
                        @if (helper.installed && helper.uninstallCommand && confirmUninstall() !== helper.id) {
                          <p-button label="Uninstall…" size="small" severity="secondary" [text]="true" [disabled]="locked()" (onClick)="confirmUninstall.set(helper.id)" />
                        }
                      </div>
                    </li>
                  }
                </ul>
              </p-tabpanel>
              @if (aiTools().length) {
                <p-tabpanel value="ai">
                  <p class="si-intro">
                    Let AI apps read, search and edit .mdz files with the MDZip MCP server. Each app starts the server when it needs it.
                    <button type="button" class="si-help" title="Help: AI tools" aria-label="Help: AI tools" (click)="showHelp('ai-tools')">
                      <ng-icon name="lucideCircleHelp" size="15" aria-hidden="true" />
                    </button>
                  </p>
                  @if (aiRows().length) {
                    <ul class="si-rows">
                      @for (row of aiRows(); track row.id) {
                        <ng-container *ngTemplateOutlet="cardRow; context: { $implicit: row }" />
                      }
                    </ul>
                    @if (aiMissing().length) {
                      <p class="si-detail">Studio can also connect <ng-container *ngTemplateOutlet="aiLinks" />.</p>
                    }
                  } @else {
                    <p class="si-detail">None of the AI apps Studio can connect is on this computer: <ng-container *ngTemplateOutlet="aiLinks" />.</p>
                  }
                  <!-- The missing apps' names, each a link to get it: "Codex, Grok Build". -->
                  <ng-template #aiLinks>
                    @for (tool of aiMissing(); track tool.id; let last = $last) {
                      <button type="button" class="si-link" [attr.title]="tool.url" [disabled]="locked()" (click)="openPage(tool.id)">{{ tool.name }}</button>@if (!last) {, }
                    }
                  </ng-template>
                </p-tabpanel>
              }
            </p-tabpanels>
          </p-tabs>
          @if (installStarted()) {
            <p class="si-note">It runs in its own window. This page checks again when it's done.</p>
          }
          @if (finished(); as done) {
            <p [class]="done.ok ? 'si-note si-done' : 'si-note'" role="status">{{ done.text }}</p>
          }
        }
      </div>
      <ng-template #cardRow let-row>
        <li class="si-row">
          <div class="si-main">
            <div class="si-title">
              @if (row.url) {
                <button type="button" class="si-title-link" [attr.title]="row.url" [disabled]="locked()" (click)="openPage(row.id)">{{ row.title }}</button>
              } @else {
                {{ row.title }}
              }
              <button type="button" class="si-help" [attr.title]="'Help: ' + row.title" [attr.aria-label]="'Help: ' + row.title" (click)="showHelp(row.id)">
                <ng-icon name="lucideCircleHelp" size="15" aria-hidden="true" />
              </button>
            </div>
            <div [class]="'si-status si-' + row.tone">
              @if (row.tone === 'checking') {
              <span class="si-spinner" aria-hidden="true"></span>
            } @else {
              <ng-icon [name]="toneIcon(row.tone)" size="15" aria-hidden="true" />
            }
              {{ row.status }}
            </div>
            @if (row.detail) {
              <p class="si-detail">{{ row.detail }}</p>
            }
            @if (row.id === 'outlook' && outlookChanged()) {
              <p class="si-note">Restart Outlook for this to take effect.</p>
            }
            @if (row.id === 'preview' && previewChanged()) {
              <p class="si-note">Open a new File Explorer window for this to take effect.</p>
            }
            @if (row.note) {
              <p class="si-note">{{ row.note }}</p>
            }
            @if (row.command) {
              <code class="si-command">{{ row.command }}</code>
            }
          </div>
          @if (row.action; as action) {
            <div class="si-actions">
              <p-button
                [label]="action.label"
                size="small"
                [severity]="action.secondary ? 'secondary' : undefined"
                [outlined]="!!action.secondary"
                [disabled]="locked()"
                (onClick)="action.run()"
              />
              @if (row.more; as more) {
                <p-button [label]="more.label" size="small" severity="secondary" [outlined]="true" [disabled]="locked()" (onClick)="more.run()" />
              }
            </div>
          }
        </li>
      </ng-template>

      <ng-template pTemplate="footer">
        <p-button [label]="loading() ? 'Checking…' : 'Check Again'" severity="secondary" [text]="true" [loading]="loading()" [disabled]="locked()" (onClick)="refresh()" />
        <p-button label="Close" (onClick)="visibleChange.emit(false)" />
      </ng-template>
    </p-dialog>
  `,
  styles: [`
    .si { display: grid; gap: 4px; }
    /* Context help: a small blue (?) after a card's title, opening its section of the help page. */
    .si-help {
      display: inline-flex; vertical-align: -2px; margin-left: 4px; padding: 1px; border: 0; border-radius: 50%;
      background: none; color: #2563c9; cursor: pointer; opacity: 0.85;
    }
    .si-help:hover { opacity: 1; background: rgba(37, 99, 201, 0.1); }
    .si-help:focus-visible { outline: 2px solid #2563c9; outline-offset: 1px; }
    /* Room under the last card, so a row cut off by scrolling reads as scrolled. */
    .si { padding-bottom: 8px; }
    ::ng-deep .si-dialog .si-tabs .p-tabpanels { padding: 12px 0 0; }
    ::ng-deep .si-dialog .si-tabs .p-tab { display: inline-flex; align-items: center; gap: 6px; }
    /* A dot on a tab with a card to fix (red) or an update (amber), so it isn't missed behind another tab. */
    .si-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; }
    .si-dot-warn { background: #b42318; }
    .si-dot-update { background: #9a6700; }
    /* minmax(0, 1fr): a long word (a file path) wraps instead of widening every card. */
    .si-rows { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
    /* Tinted cards, so they stand apart from the white dialog and its headings. */
    .si-row {
      display: flex; gap: 12px; align-items: flex-start; justify-content: space-between;
      padding: 10px 12px; border: 1px solid #e3e6ea; border-radius: 8px; background: #f6f7f9;
    }
    /* A line between the scrolling list and the dialog's buttons. */
    ::ng-deep .si-dialog .p-dialog-footer {
      border-top: 1px solid #e3e6ea;
      padding-top: 12px;
    }
    .si-main { min-width: 0; flex: 1; }
    .si-title { font-weight: 600; }
    .si-status {
      display: flex; align-items: center; gap: 6px;
      margin-top: 3px; font-size: 13px; font-weight: 600;
    }
    /* A check or an X before the status, so it reads by shape, not only color. */
    .si-status ng-icon { flex: none; }
    .si-good { color: #1a7f37; }
    .si-warn { color: #b42318; }
    .si-off { color: #68717d; }
    .si-update { color: #9a6700; }
    .si-detail, .si-intro, .si-note { margin: 4px 0 0; font-size: 12.5px; line-height: 1.45; color: #4c5663; overflow-wrap: anywhere; }
    .si-detail.si-facts { margin-top: 2px; }
    /* A card's title, linking to where to get the program or app. */
    .si-title-link { padding: 0; border: 0; background: none; font: inherit; color: inherit; cursor: pointer; text-decoration: underline; text-decoration-color: rgba(127, 127, 127, 0.5); text-underline-offset: 3px; }
    .si-title-link:hover { text-decoration-color: currentColor; }
    .si-title-link:focus-visible { outline: 2px solid #2563c9; outline-offset: 1px; }
    /* The AI apps not on this computer, as links. */
    .si-link { padding: 0; border: 0; background: none; font: inherit; color: #2563c9; text-decoration: underline; cursor: pointer; }
    .si-link:focus-visible { outline: 2px solid #2563c9; outline-offset: 1px; }
    .si-note.si-done { color: #1a7f37; }
    /* Uninstall's question, inside its card. */
    .si-confirm { margin-top: 8px; padding: 8px 10px; border: 1px solid #d1242f; border-radius: 6px; background: rgba(209, 36, 47, 0.06); }
    .si-confirm-title { margin: 0; font-size: 13px; font-weight: 600; }
    .si-confirm-actions { display: flex; gap: 6px; margin-top: 8px; }
    .si-intro { margin: 0 0 8px; }
    .si-note { color: #9a6700; }
    .si-command {
      display: inline-block; margin-top: 6px; padding: 2px 6px; border-radius: 4px;
      background: #ffffff; border: 1px solid #e3e6ea; font-size: 12px; user-select: all; overflow-wrap: anywhere;
    }
    .si-actions { display: flex; flex-direction: column; gap: 6px; align-items: stretch; }
    .si-loading, .si-checking { color: #68717d; }
    /* A card still being checked: a small ring turning where its icon goes. */
    .si-spinner {
      flex: none; width: 11px; height: 11px; margin: 0 2px; border-radius: 50%;
      border: 2px solid currentColor; border-right-color: transparent;
      animation: si-spin 0.8s linear infinite;
    }
    @keyframes si-spin { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { .si-spinner { animation-duration: 2.4s; } }
    .si-error { color: #b42318; }
    @media (prefers-color-scheme: dark) {
      .si-dot-warn { background: #f97066; }
      .si-dot-update { background: #d29922; }
      .si-help, .si-link { color: #6ea8fe; }
      .si-help:hover { background: rgba(110, 168, 254, 0.15); }
      .si-off, .si-loading, .si-checking { color: #9aa0a6; }
      .si-row { border-color: #3c3c3c; background: #262628; }
      ::ng-deep .si-dialog .p-dialog-footer { border-top-color: #3c3c3c; }
      .si-detail, .si-intro { color: #c4cad2; }
      .si-good { color: #4ac26b; }
      .si-warn { color: #f97066; }
      .si-note, .si-update { color: #d29922; }
      .si-note.si-done { color: #4ac26b; }
      .si-confirm { background: rgba(249, 112, 102, 0.08); border-color: #f97066; }
      .si-command { background: #1e1e1e; border-color: #3c3c3c; }
      .si-error { color: #f97066; }
    }
  `],
})
export class SystemIntegrationDialogComponent implements OnChanges, OnDestroy {
  @Input() visible = false;
  // The tab to open on (the Import and Export dialogs' "Set it up" link asks
  // for Import & export); otherwise the one last looked at.
  @Input() initialTab: SystemIntegrationTab | null = null;
  @Output() readonly visibleChange = new EventEmitter<boolean>();
  // A card's "Learn more": the heading id of its section on the help page.
  @Output() readonly learnMore = new EventEmitter<string | null>();

  readonly cards = signal<SystemIntegrationCards | null>(null);
  // Each card's last answer, by id ('markdown', 'pandoc'...). Kept while it's
  // checked again, so Check Again doesn't blank the cards.
  readonly results = signal<Readonly<Record<string, unknown>>>({});
  // Everything known so far, as one status; a card not checked yet is null
  // (Windows) or not installed (helpers), and shows a spinner instead.
  readonly status = computed<SystemIntegrationStatus | null>(() => {
    const cards = this.cards();
    if (!cards) return null;
    const results = this.results();
    const field = <T>(id: WindowsCardId) => (cards.windows.includes(id) ? (results[id] as T | undefined) ?? null : null);
    return {
      platform: cards.platform,
      portable: cards.portable,
      markdownDefault: field<SystemIntegrationStatus['markdownDefault']>('markdown'),
      previewHandler: field<SystemIntegrationStatus['previewHandler']>('preview'),
      search: field<SystemIntegrationStatus['search']>('search'),
      outlook: field<SystemIntegrationStatus['outlook']>('outlook'),
      studio: field<SystemIntegrationStatus['studio']>('studio'),
      helpers: cards.helpers.map((helper) => ({
        ...helper,
        ...((results[helper.id] as Partial<SystemIntegrationHelper> & { installed: boolean; version: string | null } | undefined) ?? { installed: false, version: null }),
      })),
    };
  });
  private round = 0;
  readonly loading = signal(false);
  readonly busy = signal(false);
  // Buttons wait while an action starts or the cards are being checked, so
  // none acts on a card's old state (just after an install, say).
  readonly locked = computed(() => this.busy() || this.loading());
  readonly error = signal<string | null>(null);
  readonly outlookChanged = signal(false);
  readonly previewChanged = signal(false);
  readonly installStarted = signal(false);
  readonly copyHint = signal<string | null>(null);
  // The helper whose card is asking "Uninstall …?", if any.
  readonly confirmUninstall = signal<string | null>(null);
  readonly latestVersions = signal<HelperLatestVersions>({});
  // AI apps connected or disconnected since the dialog opened: their card
  // says what to do for it to take effect.
  readonly aiChanged = signal<ReadonlySet<string>>(new Set());

  readonly aiTools = computed<AiToolCard[]>(() => this.cards()?.aiTools ?? []);

  // The tabs this computer has, each with what a dot on it says: a card to
  // fix (warn) or, failing that, an update (update).
  readonly tabs = computed<{ id: SystemIntegrationTab; label: string; attention: 'warn' | 'update' | null }[]>(() => {
    const attention = (tones: Tone[]): 'warn' | 'update' | null =>
      (tones.includes('warn') ? 'warn' : tones.includes('update') ? 'update' : null);
    const tabs: { id: SystemIntegrationTab; label: string; attention: 'warn' | 'update' | null }[] = [];
    if (this.cards()?.windows.length) {
      tabs.push({ id: 'windows', label: TAB_LABELS.windows, attention: attention(this.windowsRows().map((row) => row.tone)) });
    }
    if (this.cards()?.mac?.length) {
      tabs.push({ id: 'mac', label: TAB_LABELS.mac, attention: attention(this.macRows().map((row) => row.tone)) });
    }
    if (this.cards()?.linux?.length) {
      tabs.push({ id: 'linux', label: TAB_LABELS.linux, attention: attention(this.linuxRows().map((row) => row.tone)) });
    }
    tabs.push({ id: 'helpers', label: TAB_LABELS.helpers, attention: attention(this.helperRows().map((row) => row.tone)) });
    if (this.aiTools().length) {
      tabs.push({ id: 'ai', label: TAB_LABELS.ai, attention: attention(this.aiRows().map((row) => row.tone)) });
    }
    return tabs;
  });
  // The tab asked for, if this computer has it, else the first.
  private readonly tab = signal<SystemIntegrationTab | null>(null);
  readonly currentTab = computed<SystemIntegrationTab>(() => {
    const ids = this.tabs().map((tab) => tab.id);
    const wanted = this.tab();
    return wanted && ids.includes(wanted) ? wanted : ids[0] ?? 'helpers';
  });

  selectTab(tab: SystemIntegrationTab): void {
    this.tab.set(tab);
    try {
      localStorage.setItem(LAST_TAB_KEY, tab);
    } catch {
      // No storage: the dialog opens on its first tab next time.
    }
  }

  private lastTab(): SystemIntegrationTab | null {
    try {
      const saved = localStorage.getItem(LAST_TAB_KEY);
      return saved === 'windows' || saved === 'mac' || saved === 'linux' || saved === 'helpers' || saved === 'ai' ? saved : null;
    } catch {
      return null;
    }
  }
  // The AI apps whose check found them not on this computer, to link to where
  // to get them (under the cards, or in the "none" line).
  readonly aiMissing = computed<AiToolCard[]>(() => {
    const results = this.results();
    return this.aiTools().filter((tool) => (results[tool.id] as AiToolStatus | null | undefined)?.state === 'not-found');
  });
  // Only the apps that are here (and still being checked); none at all says so.
  readonly aiRows = computed<Row[]>(() => {
    const results = this.results();
    return this.aiTools()
      .map((tool) => (results[tool.id] === undefined
        ? { id: tool.id, title: tool.name, url: tool.url ?? null, tone: 'checking' as const, status: 'Checking…', detail: '' }
        : this.aiRow(tool, results[tool.id] as AiToolStatus | null)))
      .filter((row): row is Row => row !== null);
  });

  readonly helperRows = computed<HelperRow[]>(() => {
    const results = this.results();
    return (this.status()?.helpers ?? []).map((helper) => results[helper.id] === undefined
      // Still checking: just what it always needs; the size waits until it's known not to be installed.
      ? { helper, tone: 'checking', status: 'Checking…', command: null, action: null, facts: helper.requiresAlways && helper.requires ? `Needs ${helper.requires}.` : '' }
      : this.helperRow(helper, this.latestVersions()[helper.id]));
  });

  readonly windowsRows = computed<Row[]>(() => {
    const s = this.status();
    const cards = this.cards();
    if (!s || !cards) return [];
    const results = this.results();
    const rowFor: Record<WindowsCardId, (status: SystemIntegrationStatus) => Row | null> = {
      studio: (status) => this.studioRow(status),
      markdown: (status) => this.markdownRow(status),
      preview: (status) => this.previewRow(status),
      search: (status) => this.searchRow(status),
      outlook: (status) => this.outlookRow(status),
    };
    return cards.windows
      .map((id) => (results[id] === undefined
        ? { id, title: WINDOWS_TITLES[id], tone: 'checking' as const, status: 'Checking…', detail: '' }
        : rowFor[id](s)))
      .filter((row): row is Row => row !== null);
  });

  readonly linuxRows = computed<Row[]>(() => this.desktopRows(this.cards()?.linux ?? []));
  readonly macRows = computed<Row[]>(() => this.desktopRows(this.cards()?.mac ?? []));

  private desktopRows(ids: string[]): Row[] {
    const results = this.results();
    this.copyHint();
    return ids.map((id) => {
      const search = id === 'file-search';
      if (results[id] === undefined) {
        return { id, title: search ? SEARCH_TITLE : 'Previews in Files', tone: 'checking' as const, status: 'Checking…', detail: '' };
      }
      return search
        ? this.fileSearchRow(id, results[id] as FileSearchStatus | null)
        : this.linuxPreviewRow(id, results[id] as LinuxPreviewStatus | null);
    });
  }

  // Choices made outside Studio (Windows Settings, an installer's terminal
  // window) show up when Studio's window gets the focus back.
  // Not after a link to a web page: coming back from the browser isn't news.
  private readonly handleWindowFocus = () => {
    if (this.openedPage) {
      this.openedPage = false;
      return;
    }
    if (this.visible && !this.loading()) void this.refresh();
  };
  private openedPage = false;

  // What the last Install, Update or Uninstall's terminal window did, once
  // its command finished.
  readonly finished = signal<{ ok: boolean; text: string } | null>(null);
  private readonly stopFinished: (() => void) | undefined;

  constructor() {
    window.addEventListener('focus', this.handleWindowFocus);
    this.stopFinished = window.mdzipStudio?.onSystemIntegrationFinished?.((data) => this.onFinished(data));
  }

  ngOnDestroy(): void {
    window.removeEventListener('focus', this.handleWindowFocus);
    this.stopFinished?.();
  }

  // A terminal command finished: say so, and check every card again (even
  // when Studio never lost the focus, or got it back before the command was done).
  onFinished(data: { action: SystemIntegrationAction; id: string; code: number | null }): void {
    const cards = this.cards();
    const name = data.id === 'studio'
      ? 'MDZip Studio'
      : cards?.helpers.find((helper) => helper.id === data.id)?.name ?? cards?.aiTools?.find((tool) => tool.id === data.id)?.name ?? data.id;
    const [verb, done] = {
      'uninstall-helper': ['uninstall', 'uninstalled'],
      'upgrade-helper': ['update', 'updated'],
      'ai-connect': ['connection', 'connected'],
      'ai-disconnect': ['disconnection', 'disconnected'],
    }[data.action as string] ?? ['install', 'installed'];
    if (data.code === 0 && (data.action === 'ai-connect' || data.action === 'ai-disconnect')) {
      this.aiChanged.update((ids) => new Set([...ids, data.id]));
    }
    this.installStarted.set(false);
    // Its card shows Checking… until the new check answers, not its old state.
    this.results.update((results) => {
      const { [data.id]: _old, ...rest } = results;
      return rest;
    });
    this.finished.set(data.code === 0
      ? { ok: true, text: `${name} was ${done}.` }
      : { ok: false, text: `The ${name} ${verb} didn't finish: its window says why.` });
    if (this.visible) void this.refresh();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['visible'] && this.visible) {
      this.tab.set(this.initialTab ?? this.lastTab());
      this.outlookChanged.set(false);
      this.aiChanged.set(new Set());
      this.installStarted.set(false);
      this.copyHint.set(null);
      void this.refresh();
    }
  }

  async refresh(): Promise<void> {
    const bridge = window.mdzipStudio;
    const getCards = bridge?.getSystemIntegrationCards;
    const check = bridge?.checkSystemIntegration;
    if (!getCards || !check) {
      this.error.set('System integration is available in the desktop app.');
      return;
    }
    // A newer round (Check Again, the window's focus) wins over a slower old one.
    const round = ++this.round;
    this.loading.set(true);
    this.error.set(null);
    try {
      const cards = await getCards();
      if (round !== this.round) return;
      this.cards.set(cards);
      // Newest versions come from the internet, alongside the local checks;
      // a slow or missing network holds up nothing.
      void this.loadLatestVersions();
      // Every card at once; each fills in when its own check answers.
      const answer = (id: string, value: unknown) => {
        if (round === this.round) this.results.update((results) => ({ ...results, [id]: value }));
      };
      await Promise.all([
        ...cards.windows.map((id) => check(id).then((value) => answer(id, value ?? null), () => answer(id, null))),
        ...[...(cards.linux ?? []), ...(cards.mac ?? [])].map((id) => check(id).then((value) => answer(id, value ?? null), () => answer(id, null))),
        ...cards.helpers.map((helper) => check(helper.id).then(
          (value) => answer(helper.id, value),
          () => answer(helper.id, { installed: false, version: null }),
        )),
        ...(cards.aiTools ?? []).map((tool) => check(tool.id).then((value) => answer(tool.id, value ?? null), () => answer(tool.id, null))),
      ]);
    } catch (error) {
      if (round === this.round) this.error.set(error instanceof Error ? error.message : 'Could not check this computer.');
    } finally {
      if (round === this.round) this.loading.set(false);
    }
  }

  private async loadLatestVersions(): Promise<void> {
    try {
      const latest = await window.mdzipStudio?.getHelperLatestVersions?.();
      if (latest) this.latestVersions.set(latest);
    } catch {
      // Unknown newest versions just leave the rows without "latest".
    }
  }

  showHelp(id: string): void {
    this.learnMore.emit(HELP_SECTIONS[id] ?? null);
  }

  toneIcon(tone: Tone): string {
    return TONE_ICONS[tone];
  }

  // After the card's "Uninstall …?": runs in a terminal window, as Install does.
  async uninstall(helper: SystemIntegrationHelper): Promise<void> {
    this.finished.set(null);
    const result = await this.run('uninstall-helper', helper.id);
    if (result?.ok) {
      this.confirmUninstall.set(null);
      this.installStarted.set(true);
    } else if (result?.error === 'no-terminal') {
      // The question stays open: it shows the command to run.
      this.copyHint.set(helper.id);
    }
  }

  async update(helper: SystemIntegrationHelper): Promise<void> {
    this.finished.set(null);
    const result = await this.run('upgrade-helper', helper.id);
    if (result?.ok) {
      this.installStarted.set(true);
    } else if (result?.error === 'no-terminal') {
      this.copyHint.set(helper.id);
    }
  }

  private helperRow(helper: SystemIntegrationHelper, newest?: { latest: string | null; upgradeCommand: string | null }): HelperRow {
    return { ...this.helperState(helper, newest), facts: helperFacts(helper) };
  }

  private helperState(helper: SystemIntegrationHelper, newest?: { latest: string | null; upgradeCommand: string | null }): Omit<HelperRow, 'facts'> {
    if (!helper.installed) {
      // Its install command would fail without what runs it: get that first.
      if (helper.requirementMissing && helper.requires && !helper.requiresOneOf) {
        return { helper, tone: 'off', status: `Not installed. Needs ${helper.requires} first`, command: helper.installCommand, action: 'requires' };
      }
      const choices = helper.installChoices ?? [];
      if (choices.length) {
        // The program's website is the menu's last entry, instead of a button of its own.
        const installMenu: MenuItem[] = [
          ...installMenuItems(choices, helper.name, (kind) => void this.install(helper, kind)),
          { separator: true },
          { label: 'Go to the website', title: helper.url, command: () => void this.openPage(helper.id) },
        ];
        const picked = choices.find((choice) => choice.kind === helper.installVia);
        if (picked && helper.installCommand) {
          return { helper, tone: 'off', status: 'Not installed', command: helper.installCommand, action: 'install', installLabel: `Install with ${picked.name}`, installMenu };
        }
        if (choices.some((choice) => choice.present || choice.bootstrap)) {
          return { helper, tone: 'off', status: 'Not installed', command: null, action: 'install-choose', installMenu };
        }
      }
      return { helper, tone: 'off', status: 'Not installed', command: helper.installCommand, action: helper.installCommand ? 'install' : null };
    }
    // "Installed with Scoop": what installed it, when Studio can tell.
    const installed = helper.installedWith ? `Installed with ${helper.installedWith}` : 'Installed';
    // Installed, but MarkItDown can't read some kinds of file: say which, and
    // offer the install command, which adds them ([all]).
    const missing = helper.missingReaders ?? [];
    if (missing.length) {
      const version = helper.version ? `, version ${helper.version}` : '';
      return {
        helper,
        tone: 'warn',
        status: `${installed}${version}, but can't read ${readerNames(missing)} files`,
        command: helper.installCommand,
        action: helper.installCommand ? 'readers' : null,
      };
    }
    if (!helper.version) {
      return { helper, tone: 'good', status: installed, command: null, action: null };
    }
    const latest = newest?.latest ?? null;
    if (latest && compareVersions(latest, helper.version) > 0) {
      const upgrade = newest?.upgradeCommand ?? null;
      return {
        helper,
        tone: 'update',
        status: `Version ${helper.version} installed${helper.installedWith ? ` with ${helper.installedWith}` : ''}; ${latest} is available`,
        command: upgrade,
        action: upgrade ? 'update' : null,
      };
    }
    return {
      helper,
      tone: 'good',
      status: latest ? `${installed}, version ${helper.version} (the latest)` : `${installed}, version ${helper.version}`,
      command: null,
      action: null,
    };
  }

  // `via`: the package manager picked from the Install menu; without it, the
  // one Studio picked.
  async install(helper: SystemIntegrationHelper, via?: string): Promise<void> {
    this.finished.set(null);
    const result = await this.run('install-helper', helper.id, via);
    if (result?.ok) {
      this.installStarted.set(true);
    } else if (result?.error === 'no-terminal') {
      this.copyHint.set(helper.id);
    }
  }

  async openPage(id: string): Promise<void> {
    // The browser may take the focus; getting it back isn't a reason to check.
    this.openedPage = true;
    await this.run('open-page', id);
  }

  private async run(action: SystemIntegrationAction, id?: string, via?: string): Promise<SystemIntegrationActionResult | null> {
    const bridge = window.mdzipStudio;
    if (!bridge?.runSystemIntegrationAction) return null;
    this.busy.set(true);
    this.error.set(null);
    try {
      const result = await bridge.runSystemIntegrationAction(via ? { action, id, via } : { action, id });
      if (!result.ok && result.error && result.error !== 'no-terminal') this.error.set(result.error);
      return result;
    } finally {
      this.busy.set(false);
    }
  }

  private async runAndRefresh(action: SystemIntegrationAction): Promise<void> {
    const result = await this.run(action);
    if (result?.ok && (action === 'outlook-allow' || action === 'outlook-undo')) this.outlookChanged.set(true);
    if (result?.ok && (action === 'preview-off' || action === 'preview-on')) this.previewChanged.set(true);
    await this.refresh();
  }

  // Connects or disconnects an AI app: Studio changes its settings file at
  // once, or opens a terminal window for Claude Code's own command.
  async setAiConnected(tool: AiToolCard, connect: boolean): Promise<void> {
    this.finished.set(null);
    const result = await this.run(connect ? 'ai-connect' : 'ai-disconnect', tool.id);
    if (result?.ok && result.started) {
      this.installStarted.set(true);
      return;
    }
    if (result?.ok) this.aiChanged.update((ids) => new Set([...ids, tool.id]));
    await this.refresh();
  }

  private aiRow(tool: AiToolCard, status: AiToolStatus | null): Row | null {
    if (!status || status.state === 'not-found' || status.state === 'unsupported') return null;
    const note = this.aiChanged().has(tool.id) ? tool.restart : null;
    const base = { id: tool.id, title: tool.name, url: tool.url ?? null, note, command: status.command ?? null };
    // The settings file a 'json' app's Connect changes, shown under it.
    const file = tool.kind !== 'cli' ? status.file ?? null : null;
    switch (status.state) {
      case 'connected':
        return status.server?.standalone
          ? {
            ...base, tone: 'good', status: 'Connected',
            detail: `${tool.name} can read, search and edit .mdz files with the MDZip MCP server.`,
            action: { label: 'Disconnect', secondary: true, run: () => void this.setAiConnected(tool, false) },
          }
          : {
            ...base, tone: 'good', status: 'Connected',
            detail: `${tool.name} already has an MDZip server, “${status.server?.name ?? 'MDZip'}”, such as the one the MDZip VS Code extension adds. Studio leaves it as it is.`,
          };
      case 'unreadable':
        return {
          ...base, tone: 'warn', status: 'Can’t read its settings',
          detail: `${status.file ?? 'Its settings file'} isn’t valid JSON, so Studio leaves it as it is. Fix it in ${tool.name}, then click Check Again.`,
        };
      case 'not-connected': {
        const node = status.node;
        if (!node?.ok) {
          return {
            ...base, tone: 'off', command: null,
            status: node?.version ? `Not connected. Needs Node.js 20 or later (this is ${node.version})` : 'Not connected. Needs Node.js first',
            detail: `${tool.name} runs the MDZip MCP server with Node.js 20 or later. Install it, then click Check Again.`,
            action: { label: 'Get Node.js', run: () => void this.openPage('node') },
          };
        }
        return {
          ...base, tone: 'off', status: 'Not connected',
          detail: tool.kind !== 'cli'
            ? `Connect adds the MDZip MCP server to ${tool.name}’s settings file, below. Nothing else in it changes, and the old file stays beside it as .bak.`
            : `Connect adds the MDZip MCP server to ${tool.name} with its own command, below, in a terminal window.`,
          command: file ?? base.command,
          action: { label: 'Connect', run: () => void this.setAiConnected(tool, true) },
        };
      }
      default:
        return null;
    }
  }

  // The portable version only: what installing Studio adds, and where to get it.
  private studioRow(s: SystemIntegrationStatus): Row | null {
    const studio = s.studio;
    if (!studio) return null;
    const title = WINDOWS_TITLES.studio;
    const getInstaller = { label: 'Get the Installer', run: () => void this.openPage('studio') };
    const keep = 'Your documents aren’t affected; settings made in the portable version stay with it.';
    if (studio.installed) {
      // Not "Open MDZip Studio": this is Studio, already open.
      return {
        id: 'studio', title: 'Installed version', tone: 'good',
        status: studio.installed === 'machine' ? 'Installed for all users' : 'Installed for you',
        detail: `You’re running the portable version. MDZip Studio is also installed on this computer, as a separate copy with its own settings. Your documents aren’t affected.`,
        action: { label: 'Open Installed Version', run: () => void this.runAndRefresh('open-studio') },
      };
    }
    const adds = 'The installed version opens .mdz files from File Explorer, can open .md files, shows previews in File Explorer, and can download and install a new version when you choose to (the portable version only tells you about it).';
    if (studio.via) {
      const manager = studio.via === 'winget' ? 'winget' : 'Chocolatey';
      return {
        id: 'studio', title, tone: 'off', status: 'This is the portable version',
        detail: `${adds} Install installs it for all users with ${manager}, with Windows Explorer integration; Windows asks for administrator rights. ${keep}`,
        action: { label: 'Install', run: () => void this.installStudio() },
        more: { label: 'Get the Installer', run: getInstaller.run },
        command: studio.command,
      };
    }
    return {
      id: 'studio', title, tone: 'off', status: 'This is the portable version',
      detail: `${adds} For all of these, install it for all users with the Windows Explorer integration option. ${keep}`,
      action: getInstaller,
    };
  }

  // Installs Studio in a terminal window (winget or Chocolatey); the card
  // checks again when it's done.
  async installStudio(): Promise<void> {
    this.finished.set(null);
    const result = await this.run('install-studio');
    if (result?.ok) this.installStarted.set(true);
  }

  private markdownRow(s: SystemIntegrationStatus): Row | null {
    const state = s.markdownDefault?.state;
    if (!state) return null;
    const { opener, mdzOpener } = s.markdownDefault!;
    const mdzNote = mdzOpener?.name === STUDIO_APP_NAME
      ? ' .mdz files already open in MDZip Studio.'
      : mdzOpener?.name ? ` .mdz files open in ${mdzOpener.name}.` : '';
    if (state === 'unsupported') {
      return {
        id: 'markdown',
        title: 'Open .md files with MDZip Studio',
        tone: 'off',
        status: 'Not available in the portable version',
        detail: 'The portable version doesn’t register with Windows, so it can’t be the default app.',
      };
    }
    if (state === 'unregistered') {
      return {
        id: 'markdown',
        title: 'Open .md files with MDZip Studio',
        tone: 'off',
        status: 'Needs an all-users install',
        detail: 'Windows offers MDZip Studio for .md files when it’s installed for all users with the installer’s Windows Explorer integration option.' + mdzNote,
        action: { label: 'Get the Installer', secondary: true, run: () => void this.openPage('studio') },
      };
    }
    // Windows can open .md with Studio without anyone having chosen it.
    const isDefault = state === 'default' || opener?.name === STUDIO_APP_NAME;
    const viaSettings = s.markdownDefault?.via === 'settings';
    return {
      id: 'markdown',
      title: 'Open .md files with MDZip Studio',
      tone: isDefault ? 'good' : 'off',
      status: isDefault ? 'MDZip Studio opens .md files'
        : opener?.name ? `${opener.name} opens .md files`
        : opener ? 'No app chosen for .md files' : 'Another app opens .md files',
      detail: (viaSettings
        ? 'Opens MDZip Studio’s page in Windows Settings: click .md, then choose MDZip Studio.'
        : 'Windows asks you to confirm the choice.') + mdzNote,
      action: {
        label: viaSettings ? 'Open Settings…' : isDefault ? 'Change…' : 'Choose…',
        secondary: isDefault,
        run: () => void this.runAndRefresh('markdown-default'),
      },
    };
  }

  private previewRow(s: SystemIntegrationStatus): Row | null {
    const preview = s.previewHandler;
    if (!preview) return null;
    const title = 'Previews in File Explorer';
    const getInstaller = { label: 'Get the Installer', secondary: true, run: () => void this.openPage('studio') };
    switch (preview.state) {
      case 'installed':
        return {
          id: 'preview', title, tone: 'good', status: 'On',
          detail: 'Select an .mdz file in File Explorer to see it in the preview pane. If the pane is hidden, press Alt+P (or View → Show → Preview pane). With larger icons, each file shows a thumbnail. Turning it off turns off both, applies to everyone who uses this computer, and Windows asks for an administrator’s permission.',
          action: { label: 'Turn Off…', secondary: true, run: () => void this.runAndRefresh('preview-off') },
        };
      case 'off': {
        const other = preview.other;
        return {
          id: 'preview', title, tone: 'off', status: 'Off',
          detail: (other
            ? `File Explorer shows ${other.name ? `“${other.name}”` : 'another program’s preview'} for .mdz files instead. `
            : 'File Explorer doesn’t preview .mdz files or show their thumbnails. ')
            + 'Turning it on or off applies to everyone who uses this computer, and Windows asks for an administrator’s permission.',
          action: { label: 'Turn On…', run: () => void this.runAndRefresh('preview-on') },
        };
      }
      case 'portable':
        return {
          id: 'preview', title, tone: 'off', status: 'Not available in the portable version',
          detail: 'Explorer previews come with the MDZip Studio installer, installed for all users.',
          action: getInstaller,
        };
      case 'not-installed':
        return {
          id: 'preview', title, tone: 'off', status: 'Off',
          detail: 'Explorer previews come with an all-users install of MDZip Studio, with the installer’s Windows Explorer integration option.',
          action: getInstaller,
        };
      case 'other':
        return {
          id: 'preview', title, tone: 'warn', status: 'Another program previews .mdz files',
          detail: 'Reinstalling MDZip Studio for all users makes its preview the one Explorer uses.',
          action: getInstaller,
        };
      case 'broken':
        return {
          id: 'preview', title, tone: 'warn', status: 'Not working',
          detail: 'The preview’s files are missing. Reinstall MDZip Studio for all users.',
          action: getInstaller,
        };
    }
  }

  private searchRow(s: SystemIntegrationStatus): Row | null {
    const search = s.search;
    if (!search) return null;
    const title = WINDOWS_TITLES.search;
    const getInstaller = { label: 'Get the Installer', secondary: true, run: () => void this.openPage('studio') };
    const everyone = 'Turning it on or off applies to everyone who uses this computer, and Windows asks for an administrator’s permission.';
    switch (search.state) {
      case 'installed':
        return {
          id: 'search', title, tone: 'good', status: 'On',
          detail: `Windows Search finds .mdz files by the words in their documents, in the folders Windows indexes. It keeps those words in its index on this computer, as it does for other documents. It may not look inside files you already had until Windows restarts. ${everyone}`,
          action: { label: 'Turn Off…', secondary: true, run: () => void this.runAndRefresh('search-off') },
        };
      case 'off':
        return {
          id: 'search', title, tone: 'off', status: 'Off',
          detail: `Windows Search doesn’t look inside .mdz files, and finds new ones by name only. Files it had already read can still be found by their words until they change, or until you rebuild its index. ${everyone}`,
          action: { label: 'Turn On…', run: () => void this.runAndRefresh('search-on') },
        };
      case 'portable':
        return {
          id: 'search', title, tone: 'off', status: 'Not available in the portable version',
          detail: 'It comes with the MDZip Studio installer, installed for all users.',
          action: getInstaller,
        };
      case 'not-installed':
        return {
          id: 'search', title, tone: 'off', status: 'Off',
          detail: 'It comes with an all-users install of MDZip Studio, with the installer’s Windows Explorer integration option.',
          action: getInstaller,
        };
      case 'other':
        return {
          id: 'search', title, tone: 'off', status: 'Set up by another program',
          detail: 'Another program tells Windows Search what’s in .mdz files, so Studio leaves it alone.',
        };
      case 'broken':
        return {
          id: 'search', title, tone: 'warn', status: 'Not working',
          detail: 'The search filter’s file is missing. Reinstall MDZip Studio for all users.',
          action: getInstaller,
        };
    }
  }

  // A command to run yourself (sudo asks for your password): copied, with a
  // note on what to do next.
  async copyCommand(id: string, command: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(command);
    } catch {
      // Not copied: the command is still on the card to select.
    }
    this.copyHint.set(id);
  }

  private fileSearchRow(id: string, status: FileSearchStatus | null): Row {
    const title = SEARCH_TITLE;
    if (!status) {
      return { id, title, tone: 'warn', status: 'Couldn’t check', detail: 'Studio couldn’t find out whether your computer’s search looks inside .mdz files.' };
    }
    const finds = { spotlight: 'Spotlight and Finder’s search find', gnome: 'Files and the Activities search find', nemo: 'Nemo’s search finds', kde: 'Dolphin and KDE’s search find' }[status.search ?? 'gnome'];
    const index = status.search === 'spotlight' ? 'Spotlight keeps those words in its index on this Mac, as it does for other documents.'
      : status.search === 'gnome' ? 'GNOME keeps those words in its index on this computer, as it does for other documents.'
        : status.search === 'kde' ? 'KDE keeps those words in its index on this computer, as it does for other documents.'
        : 'Nemo reads the files as it searches, and keeps nothing.';
    switch (status.state) {
      case 'on':
        return {
          id, title, tone: 'good', status: 'On',
          detail: `${finds} .mdz files by the words in their documents${status.search === 'gnome' ? ', in the folders GNOME indexes' : status.search === 'kde' ? ', in the folders KDE indexes' : ''}. ${index}`
            + `${status.search === 'nemo' ? '' : ' Turning it off takes them out, which can take a few minutes.'} This is for your account only.`,
          action: { label: 'Turn Off', secondary: true, run: () => void this.runAndRefresh('file-search-off') },
        };
      case 'off':
        return {
          id, title, tone: 'off', status: 'Off',
          detail: `${finds} .mdz files by name only. This is for your account only.`,
          action: { label: 'Turn On', run: () => void this.runAndRefresh('file-search-on') },
        };
      case 'not-installed':
        return status.search === 'spotlight'
          ? { id, title, tone: 'warn', status: 'Not working', detail: 'The part of MDZip Studio that Spotlight uses is missing. Install Studio again.' }
          : {
              id, title, tone: 'off', status: 'Off',
              detail: 'It comes with MDZip Studio’s .deb and .rpm packages. The AppImage can’t install it.',
              action: { label: 'Get the Packages', secondary: true, run: () => void this.openPage('linux-packages') },
            };
      case 'unsupported':
        return {
          id, title, tone: 'off', status: 'Not available here',
          detail: status.search === 'gnome'
            ? 'This version of GNOME has no search index that Studio can add to, so Files finds .mdz files by name.'
            : status.search === 'kde' ? 'KDE’s file search (Baloo 6) isn’t installed, so Dolphin finds .mdz files by name.'
            : 'This desktop has no search that Studio can add to. GNOME’s, KDE’s and Nemo’s do. Your file manager finds .mdz files by name.',
        };
    }
  }

  private linuxPreviewRow(id: string, preview: LinuxPreviewStatus | null): Row {
    const name = preview?.desktop === 'cinnamon' ? 'Nemo' : 'Files';
    const title = `Previews in ${name}`;
    const copied = this.copyHint() === id ? 'Copied. Paste it in a terminal, then click Check Again.' : null;
    if (!preview) {
      return { id, title, tone: 'warn', status: 'Couldn’t check', detail: 'Studio couldn’t find out whether your file manager previews .mdz files.' };
    }
    switch (preview.state) {
      case 'on':
        return {
          id, title, tone: 'good', status: 'On',
          detail: `Select an .mdz or Markdown file in ${name} and press Space to see it without opening it.`
            + (preview.perUser ? ` With Sushi ${preview.version}, it’s on for your account only.` : ''),
          action: preview.perUser
            ? { label: 'Turn Off', secondary: true, run: () => void this.runAndRefresh('linux-preview-off') }
            : undefined,
        };
      case 'off':
        return {
          id, title, tone: 'warn', status: 'Off',
          detail: `Pressing Space in ${name} shows GNOME’s own preview. With Sushi ${preview.version}, MDZip’s preview is turned on for each account: Turn On adds it for yours.`
            + (preview.command ? ` Or update to Sushi ${preview.available}, which turns it on for everyone: ${preview.command}` : ''),
          action: { label: 'Turn On', run: () => void this.runAndRefresh('linux-preview-on') },
        };
      case 'previewer-missing': {
        const previewer = preview.previewer === 'nemo-preview' ? 'nemo-preview, Linux Mint’s previewer,' : 'Sushi, GNOME’s previewer,';
        return {
          id, title, tone: 'warn', status: 'Needs the previewer',
          detail: `Pressing Space in ${name} opens ${previewer} which isn’t installed.`
            + (preview.command ? ' Install it with this command:' : ' Install it with your distribution’s package manager.'),
          command: preview.command ?? null,
          note: copied,
          action: preview.command ? { label: 'Copy Command', run: () => void this.copyCommand(id, preview.command!) } : undefined,
        };
      }
      case 'previewer-old': {
        const needs = `MDZip’s preview needs Sushi ${preview.needs ?? '51'} or later. This computer has Sushi ${preview.version}, so pressing Space shows GNOME’s own preview instead.`;
        if (preview.command) {
          return {
            id, title, tone: 'warn', status: 'Needs a newer Sushi',
            detail: `${needs} Your distribution has Sushi ${preview.available}. Update it with this command:`,
            command: preview.command,
            note: copied,
            action: { label: 'Copy Command', run: () => void this.copyCommand(id, preview.command!) },
          };
        }
        return {
          id, title, tone: 'off', status: 'Needs a newer Sushi',
          detail: `${needs} Your distribution doesn’t offer Sushi ${preview.needs ?? '51'} yet; it comes with a later GNOME update.`,
        };
      }
      case 'not-installed':
        return {
          id, title, tone: 'off', status: 'Off',
          detail: 'Previews come with MDZip Studio’s .deb and .rpm packages. The AppImage can’t install them.',
          action: { label: 'Get the Packages', secondary: true, run: () => void this.openPage('linux-packages') },
        };
      case 'unsupported':
        return {
          id, title: 'File previews', tone: 'off', status: 'Not available here',
          detail: preview.desktop === 'cinnamon'
            ? 'Nemo here has no previewer to show .mdz files in.'
            : `${preview.name ? preview.name + '’s' : 'This desktop’s'} file manager has no preview MDZip Studio can add to. GNOME Files and Linux Mint’s Nemo do.`,
        };
    }
  }

  private outlookRow(s: SystemIntegrationStatus): Row | null {
    const outlook = s.outlook;
    if (!outlook) return null;
    const title = '.mdz attachments in Outlook';
    switch (outlook.state) {
      case 'not-found':
        return {
          id: 'outlook', title, tone: 'off', status: 'Classic Outlook not found',
          detail: 'Classic Outlook for Windows blocks .mdz attachments until it’s told they’re safe. It isn’t set up for you on this computer.',
        };
      case 'blocked':
        return {
          id: 'outlook', title, tone: 'warn', status: 'Blocked',
          detail: 'Classic Outlook blocks .mdz attachments you receive. Allowing them makes them normal attachments you can save and open; nothing else changes.',
          action: { label: 'Allow .mdz', run: () => void this.runAndRefresh('outlook-allow') },
        };
      case 'allowed':
        return {
          id: 'outlook', title, tone: 'good', status: 'Allowed',
          detail: outlook.managed
            ? 'Your organization allows .mdz attachments in classic Outlook.'
            : 'Classic Outlook delivers .mdz attachments as normal attachments.',
          action: outlook.managed ? undefined : { label: 'Block Again', secondary: true, run: () => void this.runAndRefresh('outlook-undo') },
        };
      case 'managed':
        return {
          id: 'outlook', title, tone: 'warn', status: 'Blocked by your organization',
          detail: 'Your organization manages which attachments classic Outlook blocks. Ask your IT department to allow .mdz.',
        };
    }
  }
}

// Compares dotted version numbers ("3.6.4" vs "3.14"): negative, 0 or
// positive; missing parts count as 0. (The same rule as compareVersions in
// electron/lib/system-integration.js.)
export function compareVersions(a: string, b: string): number {
  const left = a.split('.').map((part) => Number.parseInt(part, 10) || 0);
  const right = b.split('.').map((part) => Number.parseInt(part, 10) || 0);
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}
