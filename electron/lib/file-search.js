const path = require('path');

// Whether the computer's search looks inside .mdz files on Mac and Linux, and
// the switch for it (Help > System Integration). Windows Search has its own:
// see system-integration.js. Electron-free, so it's unit-testable.
//
// The parts that read the files come with Studio: Spotlight's importer in the
// Mac app, and in the .deb and .rpm a helper for Nemo, a module for GNOME's
// LocalSearch and an extractor for KDE's Baloo. Each gives no words while this file is there, so the switch is
// for one person and needs no password.
const OFF_FILE = path.join('mdzip-studio', 'search-off');

const NEMO_HELPER = '/usr/share/nemo/search-helpers/mdzip.nemo_search_helper';
const GNOME_MODULE = '/usr/lib/mdzip-studio/localsearch-mdzip.so';
const GNOME_INDEXER = '/usr/libexec/localsearch-3';
// Each distribution has its own folder for it; the packages fill them all.
const KDE_EXTRACTORS = ['/usr/libexec', '/usr/lib/x86_64-linux-gnu/libexec', '/usr/lib/aarch64-linux-gnu/libexec']
  .map((folder) => `${folder}/kf6/kfilemetadata/externalextractors/mdzip/extract`);
const KDE_INDEXER = '/usr/bin/balooctl6';
const INDEXED_MDZ = 'SELECT ?url WHERE { GRAPH ?g { ?file a nfo:FileDataObject ; nie:url ?url ; nfo:fileName ?name } FILTER(STRENDS(LCASE(?name), ".mdz")) }';

// { state: 'on' | 'off' | 'not-installed' | 'unsupported', search: 'spotlight' | 'gnome' | 'nemo' | 'kde' | null }
// unsupported: nothing here that Studio can add to. config: where programs
// keep their settings (~/.config, or ~/Library/Application Support).
function fileSearchStatus({ platform, desktop, config, importer, fileExists }) {
  const search = platform === 'darwin' ? 'spotlight' : { cinnamon: 'nemo', gnome: 'gnome', kde: 'kde' }[desktop] ?? null;
  const indexer = { gnome: GNOME_INDEXER, kde: KDE_INDEXER }[search];
  if (!search || (indexer && !fileExists(indexer))) return { state: 'unsupported', search };
  const parts = { spotlight: [importer], nemo: [NEMO_HELPER], gnome: [GNOME_MODULE], kde: KDE_EXTRACTORS }[search];
  if (!parts.some(fileExists)) return { state: 'not-installed', search };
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
    forEachFile(start, 'localsearch reset -f "$file"', indexedFiles(stdout));
  }
  if (search === 'kde') {
    // No limit: it stops at some number of files otherwise.
    const { stdout } = await run('baloosearch6', ['-l', '100000', 'filename:mdz']);
    forEachFile(start, 'balooctl6 clear "$file"; balooctl6 index "$file"', foundFiles(stdout));
  }
  return { ok: true };
}

// Runs a shell command on each file, after Studio is closed too. Some hundreds
// of files to a shell, since a command line has a longest length.
function forEachFile(start, command, files) {
  for (let i = 0; i < files.length; i += 500) {
    start('/bin/sh', ['-c', `for file do ${command}; done`, 'sh', ...files.slice(i, i + 500)]);
  }
}

// The .mdz files in baloosearch6's answer, which has a path on each line.
function foundFiles(answer) {
  return String(answer ?? '').split('\n').filter((line) => line.startsWith('/') && /\.mdz$/i.test(line));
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

module.exports = { fileSearchStatus, setFileSearch, indexedFiles, foundFiles, OFF_FILE };
