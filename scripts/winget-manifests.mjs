// Makes a release's WinGet manifests from our own last ones, and opens the
// pull request for them at microsoft/winget-pkgs. winget.yml runs it.
//
//   node scripts/winget-manifests.mjs write v1.12.0 <setup.exe> <out folder> [yyyy-mm-dd]
//   node scripts/winget-manifests.mjs submit v1.12.0 <folder>     (needs GH_TOKEN)
//
// Komac, which did this for 1.9.1, rebuilds the installer entries from the
// .exe and dropped both scopes and their switches, so --scope machine (what
// Studio's own Install button asks for) found nothing to install. Here,
// everything stays as it is in winget/MDZip.Studio/<newest>/ except the
// version, URLs, checksum, date and release notes.
//
// For a release that changes the installer's switches, scopes or
// dependencies, add winget/MDZip.Studio/<that version>/ before tagging it.
// Those files are used as written; only the checksum and date are filled in.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { changelogSection } from './release-downloads.mjs';

const PACKAGE = 'MDZip.Studio';
const FILES = [`${PACKAGE}.installer.yaml`, `${PACKAGE}.locale.en-US.yaml`, `${PACKAGE}.yaml`];
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HEADER = '# Made by mdzip-studio\'s scripts/winget-manifests.mjs.\n';
// WinGet's limit for ReleaseNotes.
const NOTES_MAX = 10000;

const byVersion = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
};

// The folder to start from: the version's own, or the newest before it.
export function templateVersion(folders, version) {
  const older = folders.filter((name) => /^\d+\.\d+\.\d+$/.test(name) && byVersion(name, version) <= 0);
  if (!older.length) throw new Error(`No manifests to start from for ${version}.`);
  return older.sort(byVersion).at(-1);
}

// A changelog section as WinGet's plain-text notes, without what's only for
// Mac or Linux.
export function plainNotes(section) {
  const groups = section.replace(/\r\n/g, '\n').split(/^### /m).slice(1).map((group) => {
    const [title, ...lines] = group.trim().split('\n');
    const items = lines
      .filter((line) => line.trim() && !/^- On (a )?(Mac|macOS|Linux)\b/.test(line))
      .map((line) => line.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*\*|`/g, ''));
    return items.length ? [title, ...items].join('\n') : '';
  });
  let notes = groups.filter(Boolean).join('\n\n');
  if (notes.length > NOTES_MAX) notes = notes.slice(0, notes.lastIndexOf('\n', NOTES_MAX)).trimEnd();
  return notes;
}

function replaceAll(text, pattern, replacement, what) {
  if (!pattern.test(text)) throw new Error(`No ${what} in the manifest.`);
  return text.replace(pattern, () => replacement);
}

// The three manifests for `version`, from `files` ({ name: text }) of `from`.
export function manifestsFor({ files, from, version, sha256, date, notes }) {
  const own = from === version;
  const out = {};
  for (const name of FILES) {
    let text = files[name].replace(/\r\n/g, '\n');
    if (!own) {
      text = HEADER + text.replace(/^(#(?! yaml-language-server).*\n)+/, '');
      text = replaceAll(text, /^PackageVersion: .*$/m, `PackageVersion: ${version}`, 'PackageVersion');
      text = text.replaceAll(`/v${from}/`, `/v${version}/`).replaceAll(`-Setup-${from}.exe`, `-Setup-${version}.exe`)
        .replaceAll(`/tag/v${from}`, `/tag/v${version}`).replace(/^(\s*DisplayVersion: ).*$/gm, `$1${version}`);
    }
    if (name.includes('.installer.')) {
      text = replaceAll(text, /(?<=^\s*(?:- )?InstallerSha256: ).*$/gm, sha256.toUpperCase(), 'InstallerSha256');
      text = replaceAll(text, /^ReleaseDate: .*$/m, `ReleaseDate: ${date}`, 'ReleaseDate');
    }
    if (name.includes('.locale.') && !own) {
      const block = `ReleaseNotes: |-\n${notes.split('\n').map((line) => (line ? `  ${line}` : '')).join('\n')}\n`;
      text = replaceAll(text, /^ReleaseNotes: \|-\n(?:(?: .*)?\n)*/m, block, 'ReleaseNotes');
    }
    out[name] = text;
  }
  check(out, version);
  return out;
}

// What must be true of every submission, wherever the files came from.
function check(files, version) {
  const installer = files[FILES[0]];
  const url = `https://github.com/mdzip-project/mdzip-studio/releases/download/v${version}/MDZip-Studio-Setup-${version}.exe`;
  const urls = [...installer.matchAll(/InstallerUrl: (.*)/g)].map((m) => m[1].trim());
  if (!urls.length || urls.some((u) => u !== url)) throw new Error(`Wrong InstallerUrl: ${urls.join(', ')}`);
  for (const scope of ['user', 'machine']) {
    if (!new RegExp(`Scope: ${scope}\\b`).test(installer)) throw new Error(`The ${scope} scope is missing.`);
  }
  if (!installer.includes('/mdzipExplorerIntegration')) throw new Error('/mdzipExplorerIntegration is missing.');
  for (const name of FILES) {
    if (!files[name].includes(`\nPackageVersion: ${version}\n`)) throw new Error(`Wrong PackageVersion in ${name}.`);
    if (/REPLACE-WITH/.test(files[name])) throw new Error(`A placeholder is left in ${name}.`);
  }
}

function write(version, setup, outDir, date) {
  const base = path.join(root, 'winget', PACKAGE);
  const from = templateVersion(readdirSync(base), version);
  const files = Object.fromEntries(FILES.map((name) => [name, readFileSync(path.join(base, from, name), 'utf8')]));
  const sha256 = createHash('sha256').update(readFileSync(setup)).digest('hex');
  const notes = from === version ? '' : plainNotes(changelogSection(readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8'), version));
  if (from !== version && !notes) throw new Error(`CHANGELOG.md has nothing for ${version}.`);
  const made = manifestsFor({ files, from, version, sha256, date, notes });
  mkdirSync(outDir, { recursive: true });
  for (const name of FILES) writeFileSync(path.join(outDir, name), made[name].replace(/\n/g, '\r\n'));
  console.log(`Wrote the ${version} manifests to ${outDir}, from ${from}'s.`);
}

function api(endpoint, body) {
  const args = ['api', endpoint, ...(body ? ['--input', '-'] : [])];
  return JSON.parse(execFileSync('gh', args, { input: body ? JSON.stringify(body) : '', encoding: 'utf8', maxBuffer: 1 << 26 }));
}

// One commit on winget-pkgs' current master, in the fork of the account
// GH_TOKEN belongs to. No clone: winget-pkgs is huge.
export function submit(version, dir, call = api) {
  const files = Object.fromEntries(FILES.map((name) => [name, readFileSync(path.join(dir, name), 'utf8').replace(/\r\n/g, '\n')]));
  check(files, version);
  const upstream = 'repos/microsoft/winget-pkgs';
  const owner = call('user').login;
  const fork = `repos/${owner}/winget-pkgs`;
  const title = `New version: ${PACKAGE} version ${version}`;
  const branch = `${PACKAGE}-${version}-${process.env.GITHUB_RUN_ID ?? Date.now()}`;
  const parent = call(`${upstream}/git/ref/heads/master`).object.sha;
  const tree = FILES.map((name) => ({
    path: `manifests/m/MDZip/Studio/${version}/${name}`, mode: '100644', type: 'blob',
    sha: call(`${fork}/git/blobs`, { content: readFileSync(path.join(dir, name)).toString('base64'), encoding: 'base64' }).sha,
  }));
  const newTree = call(`${fork}/git/trees`, { base_tree: call(`${upstream}/git/commits/${parent}`).tree.sha, tree });
  const commit = call(`${fork}/git/commits`, { message: title, tree: newTree.sha, parents: [parent] });
  call(`${fork}/git/refs`, { ref: `refs/heads/${branch}`, sha: commit.sha });
  const pull = call(`${upstream}/pulls`, {
    title, head: `${owner}:${branch}`, base: 'master',
    body: `${title}\n\nSubmitted by [mdzip-studio's release workflow](https://github.com/mdzip-project/mdzip-studio/blob/main/.github/workflows/winget.yml). Release: https://github.com/mdzip-project/mdzip-studio/releases/tag/v${version}`,
  });
  console.log(`::notice::WinGet pull request: ${pull.html_url}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, tag = '', ...rest] = process.argv.slice(2);
  const version = tag.replace(/^v/, '');
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Not a release version: "${tag}"`);
  if (command === 'write' && rest.length >= 2 && existsSync(rest[0])) {
    write(version, rest[0], rest[1], rest[2] || new Date().toISOString().slice(0, 10));
  } else if (command === 'submit' && rest.length === 1) submit(version, rest[0]);
  else throw new Error('Usage: write <tag> <setup.exe> <out folder> [date] | submit <tag> <folder>');
}
