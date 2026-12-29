// The file previews come from three sibling repos. preview-versions.json
// records the commit of each that a release is built with, so a change there
// can't alter or break a Studio build, and an old tag rebuilds as it was.
//
//   node scripts/preview-versions.mjs                       what's recorded, and whether main is ahead
//   node scripts/preview-versions.mjs update [repo ...]     record main's commit (all three by default)
//   node scripts/preview-versions.mjs ref <repo>            print the recorded commit (for the builds)
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPOS = ['mdzip-win-prev', 'mdzip-linux-prev', 'mdzip-mac-prev'];
const FILE = path.join(import.meta.dirname, '..', 'preview-versions.json');

const read = () => JSON.parse(readFileSync(FILE, 'utf8'));

// Only a full commit id will do: a branch name would move, and
// actions/checkout takes an empty ref to mean the newest commit.
export function refFor(versions, repo) {
  if (!REPOS.includes(repo)) throw new Error(`Unknown preview repo "${repo}" (expected ${REPOS.join(', ')}).`);
  const ref = versions[repo];
  if (!/^[0-9a-f]{40}$/.test(ref ?? '')) throw new Error(`preview-versions.json has no full commit id for ${repo}.`);
  return ref;
}

export function updated(versions, repos, latest) {
  const next = { ...versions };
  for (const repo of repos.length ? repos : REPOS) next[repo] = latest(repo);
  for (const repo of REPOS) refFor(next, repo);
  for (const repo of repos) refFor(next, repo);
  return next;
}

function latestOnMain(repo) {
  const url = `https://github.com/mdzip-project/${repo}.git`;
  return execFileSync('git', ['ls-remote', '--exit-code', url, 'refs/heads/main'], { encoding: 'utf8' }).split(/\s/)[0];
}

function main([command, ...args]) {
  if (command === 'ref' && args.length === 1) {
    console.log(refFor(read(), args[0]));
  } else if (command === 'update') {
    const before = read();
    const after = updated(before, args, latestOnMain);
    writeFileSync(FILE, `${JSON.stringify(after, null, 2)}\n`);
    for (const repo of REPOS) {
      console.log(before[repo] === after[repo] ? `${repo}: unchanged` : `${repo}: ${before[repo]?.slice(0, 7)} -> ${after[repo].slice(0, 7)}`);
    }
  } else if (!command) {
    const versions = read();
    for (const repo of REPOS) {
      const ref = refFor(versions, repo);
      const latest = latestOnMain(repo);
      console.log(ref === latest
        ? `${repo}: ${ref.slice(0, 7)}, same as main`
        : `${repo}: ${ref.slice(0, 7)}, main is at ${latest.slice(0, 7)}\n  https://github.com/mdzip-project/${repo}/compare/${ref.slice(0, 12)}...main`);
    }
  } else {
    throw new Error('Usage: preview-versions.mjs [ref <repo> | update [repo ...]]');
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
