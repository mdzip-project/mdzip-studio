// What Studio knows about updates, in one place: About shows and changes it, and
// the menus show it, so there is one check and one download at a time. Electron-free so it's unit-testable; main.js feeds it.
//
// status: 'unavailable' (not an installed build), 'idle' (not checked yet),
// 'checking', 'current', 'available', 'downloading', 'downloaded', 'error'.
// kind: how this copy updates: 'install' (Studio does it), 'mac' (a .dmg to
// open), 'homebrew' (a command to run) or 'portable' (the download page).
// automatic: whether Check for updates automatically is on.
// beta: whether Get beta versions is on.
// back: whether `version` is the full release to go back to from a beta.

const { isNewerVersion, isPrerelease } = require('./updater');

const RELEASES_URL = 'https://github.com/mdzip-project/mdzip-studio/releases';

function releaseUrl(version) {
  return `${RELEASES_URL}/tag/v${encodeURIComponent(version)}`;
}

// Each release's notes end with a table of its downloads, which Studio's own
// update doesn't need.
function withoutDownloads(text) {
  return text.split(/^(?:<h2[^>]*>|##)\s*Which file do I need\?/im)[0].trimEnd();
}

// The release notes electron-updater found: one string, or with fullChangelog
// one entry per version since this one, newest first. GitHub's are HTML. A full
// release's notes cover its betas, and the feed can list betas nobody was offered.
function releaseNotesOf(info) {
  const entries = Array.isArray(info?.releaseNotes)
    ? info.releaseNotes
    : [{ version: info?.version, note: info?.releaseNotes }];
  return entries
    .filter((entry) => typeof entry?.note === 'string' && entry.version)
    .filter((entry) => isPrerelease(info.version) || !isPrerelease(entry.version))
    .map((entry) => ({ version: String(entry.version), format: 'html', text: withoutDownloads(entry.note) }))
    .filter((entry) => entry.text);
}

// The Mac check reads the release itself, whose text is Markdown.
function markdownNotes(version, body) {
  const text = typeof body === 'string' ? withoutDownloads(body) : '';
  return text.trim() ? [{ version, format: 'markdown', text }] : [];
}

// What the menus say about an update: its version and how far along it is, or
// null. It stays while a later check runs or fails. The full release offered in
// place of a beta isn't one: only About, which was asked for it, shows that.
function menuUpdateOf({ status, version }, currentVersion) {
  if (!version || !isNewerVersion(version, currentVersion)) return null;
  return { version, stage: status === 'downloading' || status === 'downloaded' ? status : 'available' };
}

function createUpdateState({ supported, kind = 'install', asksPassword = false, needsReopen = false, onChange = () => {} }) {
  let state = {
    status: supported ? 'idle' : 'unavailable',
    kind,
    asksPassword,
    // This copy can't ask for the password until it's closed and opened again
    // (lib/linux-relaunch.js).
    needsReopen,
    installFailed: false,
    automatic: true,
    beta: false,
    back: false,
    version: null,
    url: null,
    notes: [],
    percent: 0,
    message: null,
  };
  let installing = false;
  const set = (patch) => {
    const next = { ...state, ...patch };
    if (Object.keys(next).every((key) => next[key] === state[key])) return;
    state = next;
    onChange(state);
  };
  const canCheck = () => !['unavailable', 'checking', 'downloading', 'downloaded'].includes(state.status);
  return {
    get: () => state,
    // Whether a check may start: not twice at once, and not over a download.
    canCheck,
    // The same for a check nobody asked for.
    canCheckAutomatically: () => state.automatic && canCheck(),
    canDownload: () => state.status === 'available',
    checking: () => set({ status: 'checking', back: false, message: null }),
    current: () => set({ status: 'current', version: null, url: null, notes: [], message: null }),
    setAutomatic: (automatic) => set({ automatic }),
    setBeta: (beta) => set({ beta }),
    // What the last check found no longer holds, and there's no new one yet.
    unchecked: () => set({ status: 'idle', back: false, version: null, url: null, notes: [], message: null }),
    // `updateKind` when this one update works differently (a beta over a
    // Homebrew install, which Homebrew doesn't have).
    available: (version, notes, updateKind = kind) => set({ status: 'available', kind: updateKind, back: false, version, url: releaseUrl(version), notes, message: null }),
    // The full release before this beta. Its notes say nothing about going back.
    // Homebrew already has that version, so it can't put it back: a .dmg does.
    backTo: (version) => set({ status: 'available', kind: kind === 'homebrew' ? 'mac' : kind, back: true, version, url: releaseUrl(version), notes: [], message: null }),
    downloading: () => set({ status: 'downloading', percent: 0, message: null }),
    progress: (percent) => {
      if (state.status !== 'downloading' || !Number.isFinite(percent)) return;
      set({ percent: Math.max(0, Math.min(100, Math.floor(percent))) });
    },
    downloaded: () => {
      installing = false;
      set({ status: 'downloaded', percent: 100, message: null, installFailed: false });
    },
    installing: () => {
      installing = true;
      set({ message: null, installFailed: false });
    },
    // A failed download leaves the update there to try again; a failed check
    // says only that. A failed install (a closed password window, say) leaves
    // it ready to try again.
    failed: (error) => {
      const message = error?.message ? String(error.message).split('\n')[0].slice(0, 300) : null;
      if (state.status === 'downloading') set({ status: 'available', percent: 0, message: message ?? 'The download failed.' });
      else if (state.status !== 'downloaded') set({ status: 'error', message });
      else if (installing) set({ installFailed: true, message });
    },
  };
}

module.exports = { RELEASES_URL, createUpdateState, markdownNotes, menuUpdateOf, releaseNotesOf, releaseUrl };
