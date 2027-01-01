const path = require('path');

// Whether the computer's search looks inside .mdz files on Mac and Linux, and
// the switch for it (Help > System Integration). Windows Search has its own:
// see system-integration.js. Electron-free, so it's unit-testable.
//
// The parts that read the files come with Studio: Spotlight's importer in the
// Mac app, and in the .deb and .rpm a helper for Nemo and a module for GNOME's
// LocalSearch. Each gives no words while this file is there, so the switch is
// for one person and needs no password.
const OFF_FILE = path.join('mdzip-studio', 'search-off');

const NEMO_HELPER = '/usr/share/nemo/search-helpers/mdzip.nemo_search_helper';
const GNOME_MODULE = '/usr/lib/mdzip-studio/localsearch-mdzip.so';
const GNOME_INDEXER = '/usr/libexec/localsearch-3';
const INDEXED_MDZ = 'SELECT ?url WHERE { GRAPH ?g { ?file a nfo:FileDataObject ; nie:url ?url ; nfo:fileName ?name } FILTER(STRENDS(LCASE(?name), ".mdz")) }';

// { state: 'on' | 'off' | 'not-installed' | 'unsupported', search: 'spotlight' | 'gnome' | 'nemo' | null }
// unsupported: nothing here that Studio can add to. config: where programs
// keep their settings (~/.config, or ~/Library/Application Support).
function fileSearchStatus({ platform, desktop, config, importer, fileExists }) {
  const search = platform === 'darwin' ? 'spotlight' : { cinnamon: 'nemo', gnome: 'gnome' }[desktop] ?? null;
  if (!search || (search === 'gnome' && !fileExists(GNOME_INDEXER))) return { state: 'unsupported', search };
  const part = { spotlight: importer, nemo: NEMO_HELPER, gnome: GNOME_MODULE }[search];
  if (!fileExists(part)) return { state: 'not-installed', search };
  return { state: fileExists(path.join(config, OFF_FILE)) ? 'off' : 'on', search };
}

// Turns it on or off for this person, then has the index read the .mdz files
// again, which takes their words out of it or puts them in. `start` starts a
// program that goes on after Studio is closed.
async function setFileSearch({ search, config, importer, fsp, run, start }, on) {
  const file = path.join(config, OFF_FILE);
  if (on) {
    await fsp.rm(file, { force: true });
  } else {
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await fsp.writeFile(file, '');
  }
  // Nemo keeps no index.
  if (search === 'spotlight') start('/usr/bin/mdimport', ['-r', importer]);
  if (search === 'gnome') {
    const { stdout } = await run('tinysparql', ['query', '-b', 'org.freedesktop.LocalSearch3', INDEXED_MDZ]);
    const files = indexedFiles(stdout);
    // It takes one file at a time. Some hundreds to a command, which has a longest length.
    for (let i = 0; i < files.length; i += 500) {
      start('/bin/sh', ['-c', 'for file do localsearch reset -f "$file"; done', 'sh', ...files.slice(i, i + 500)]);
    }
  }
  return { ok: true };
}

// The files in tinysparql's answer, which has a file: address on each line.
function indexedFiles(answer) {
  return [...String(answer ?? '').matchAll(/^\s*file:\/\/(\/\S+)\s*$/gm)].flatMap(([, address]) => {
    try {
      return [decodeURIComponent(address)];
    } catch {
      return [];
    }
  });
}

module.exports = { fileSearchStatus, setFileSearch, indexedFiles, OFF_FILE };
