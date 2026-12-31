// Adds a "Which file do I need?" table to a release's notes, just above the
// list of assets GitHub shows, saying what each download is and linking to it.
// GitHub's own list has names and sizes only, and Studio has a dozen files.
//
//   node scripts/release-downloads.mjs v1.9.1
//
// release.yml runs it (via release-downloads.yml) once every file is on the
// draft. It rewrites only the part between its markers, so the rest of the
// notes stay as written; run it again after editing them if the table went
// missing. With no notes yet, it starts them with the version's CHANGELOG.md
// section, or for a beta what's under [Unreleased] so far.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const START = '<!-- downloads -->';
const END = '<!-- /downloads -->';

// [test, platform, description], in the order the table lists them.
const KINDS = [
  [(n) => /^MDZip-Studio-Setup-.*\.exe$/.test(n), 'Windows',
    '**The installer. Start here if you\'re not sure.** Opens `.mdz` files from File Explorer, shows them in its preview pane, and updates itself.'],
  [(n) => /-portable\.exe$/.test(n), 'Windows',
    'The portable version: runs without installing, from any folder or a USB stick, and keeps its settings in a folder beside it. It unpacks itself each time, so it takes a few seconds to start.'],
  [(n) => /-portable\.zip$/.test(n), 'Windows',
    'The same portable version, already unpacked, so it starts faster. Unzip it into a folder of its own and run `MDZip Studio.exe`.'],
  [(n) => /-universal\.dmg$/.test(n), 'macOS',
    '**For a Mac** (Apple silicon or Intel). Open it and drag MDZip Studio to Applications.'],
  [(n) => /-universal\.zip$/.test(n), 'macOS',
    'The Mac app in a `.zip`, for automatic updates. Use the `.dmg` instead.'],
  [(n) => /\.AppImage$/.test(n), 'Linux',
    'Runs on most Linux systems without installing: make it executable and run it.'],
  [(n) => /\.deb$/.test(n), 'Linux',
    'Installs on Debian, Ubuntu, Linux Mint and the like.'],
  [(n) => /\.rpm$/.test(n), 'Linux',
    'Installs on Fedora, openSUSE and the like.'],
  [(n) => n === 'SHA256SUMS.txt', 'Any',
    'Checksums, to check that a download arrived intact.'],
];

// Files people don't download themselves.
const isUpdaterFile = (name) => /\.ya?ml$/.test(name) || /\.blockmap$/.test(name);

export function downloadsTable(tag, assetNames, repo = 'mdzip-project/mdzip-studio') {
  const link = (name) => `[${name}](https://github.com/${repo}/releases/download/${tag}/${encodeURIComponent(name)})`;
  const rows = [];
  for (const [test, platform, description] of KINDS) {
    for (const name of assetNames.filter(test).sort()) rows.push(`| ${link(name)} | ${platform} | ${description} |`);
  }
  const known = (name) => KINDS.some(([test]) => test(name)) || isUpdaterFile(name);
  for (const name of assetNames.filter((n) => !known(n)).sort()) rows.push(`| ${link(name)} | | |`);
  if (assetNames.some(isUpdaterFile)) {
    rows.push('| `latest.yml`, `.blockmap` and the other `.yml` files | | Used by automatic updates. You don\'t need these. |');
  }
  rows.push('| Source code (`.zip`, `.tar.gz`) | | Studio\'s source code, which GitHub adds to every release. You don\'t need it to use Studio. |');
  return [
    START,
    '## Which file do I need?',
    '',
    '| File | For | What it is |',
    '|---|---|---|',
    ...rows,
    END,
  ].join('\n');
}

// The notes with the table in place of the old one, or added at the end.
export function withDownloads(body, table) {
  const text = String(body ?? '').replace(/\r\n/g, '\n');
  const start = text.indexOf(START);
  const end = text.indexOf(END);
  if (start !== -1 && end > start) return text.slice(0, start) + table + text.slice(end + END.length);
  return text.trim() ? `${text.trimEnd()}\n\n${table}\n` : `${table}\n`;
}

// The CHANGELOG.md section for a version, without its heading.
export function changelogSection(changelog, version) {
  const lines = changelog.replace(/\r\n/g, '\n').split('\n');
  const first = lines.findIndex((line) => line.startsWith(`## [${version}]`));
  if (first === -1) return '';
  const rest = lines.slice(first + 1);
  const next = rest.findIndex((line) => line.startsWith('## ['));
  return (next === -1 ? rest : rest.slice(0, next)).join('\n').trim();
}

// What a release's notes start with.
export function startingNotes(changelog, version) {
  const own = changelogSection(changelog, version);
  return own || !version.includes('-') ? own : changelogSection(changelog, 'Unreleased');
}

function main(tag) {
  const repo = process.env.GITHUB_REPOSITORY || 'mdzip-project/mdzip-studio';
  const gh = (args) => execFileSync('gh', args, { encoding: 'utf8' });
  const release = JSON.parse(gh(['release', 'view', tag, '--repo', repo, '--json', 'assets,body']));
  let body = release.body ?? '';
  if (!body.trim()) {
    const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
    body = startingNotes(readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8'), tag.replace(/^v/, ''));
  }
  const notes = withDownloads(body, downloadsTable(tag, release.assets.map((asset) => asset.name), repo));
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'notes-')), 'notes.md');
  writeFileSync(file, notes);
  gh(['release', 'edit', tag, '--repo', repo, '--notes-file', file]);
  console.log(notes);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const tag = process.argv[2];
  if (!/^v\d/.test(tag ?? '')) {
    console.error('Usage: node scripts/release-downloads.mjs v<version>');
    process.exit(1);
  }
  main(tag);
}
