import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { fileSearchStatus, foundFiles, indexedFiles, setFileSearch, OFF_FILE } from './file-search';

const config = '/home/k/.config';
const off = path.join(config, OFF_FILE);
const importer = '/Applications/MDZip Studio.app/Contents/Library/Spotlight/MDZip.mdimporter';
const nemo = '/usr/share/nemo/search-helpers/mdzip.nemo_search_helper';
const gnome = ['/usr/lib/mdzip-studio/localsearch-mdzip.so', '/usr/libexec/localsearch-3'];

const status = (platform, desktop, ...files) =>
  fileSearchStatus({ platform, desktop, config, importer, fileExists: (file) => files.includes(file) });

describe('fileSearchStatus', () => {
  it('is on where its part is installed, until this person turns it off', () => {
    expect(status('darwin', null, importer)).toEqual({ state: 'on', search: 'spotlight' });
    expect(status('darwin', null, importer, off)).toEqual({ state: 'off', search: 'spotlight' });
    expect(status('linux', 'cinnamon', nemo)).toEqual({ state: 'on', search: 'nemo' });
    expect(status('linux', 'gnome', ...gnome)).toEqual({ state: 'on', search: 'gnome' });
    expect(status('linux', 'gnome', ...gnome, off)).toEqual({ state: 'off', search: 'gnome' });
    for (const folder of ['/usr/libexec', '/usr/lib/x86_64-linux-gnu/libexec']) {
      const kde = [`${folder}/kf6/kfilemetadata/externalextractors/mdzip/extract`, '/usr/bin/balooctl6'];
      expect(status('linux', 'kde', ...kde)).toEqual({ state: 'on', search: 'kde' });
      expect(status('linux', 'kde', ...kde, off)).toEqual({ state: 'off', search: 'kde' });
    }
  });

  it('says when the packages are missing, or the desktop has nothing to add to', () => {
    expect(status('linux', 'cinnamon')).toEqual({ state: 'not-installed', search: 'nemo' });
    expect(status('linux', 'gnome', gnome[1])).toEqual({ state: 'not-installed', search: 'gnome' });
    expect(status('linux', 'gnome', gnome[0])).toEqual({ state: 'unsupported', search: 'gnome' });
    expect(status('linux', 'kde', '/usr/bin/balooctl6')).toEqual({ state: 'not-installed', search: 'kde' });
    expect(status('linux', 'kde')).toEqual({ state: 'unsupported', search: 'kde' });
    expect(status('linux', 'other')).toEqual({ state: 'unsupported', search: null });
  });
});

describe('setFileSearch', () => {
  const set = async (search, on, stdout = '') => {
    const fsp = { rm: vi.fn(), mkdir: vi.fn(), writeFile: vi.fn() };
    const run = vi.fn(async () => ({ code: 0, stdout }));
    const start = vi.fn();
    expect(await setFileSearch({ search, config, importer, fsp, run, start }, on)).toEqual({ ok: true });
    return { fsp, run, start };
  };

  it('writes the file the parts look for, or takes it away', async () => {
    const turnedOff = await set('nemo', false);
    expect(turnedOff.fsp.mkdir).toHaveBeenCalledWith(path.dirname(off), { recursive: true });
    expect(turnedOff.fsp.writeFile).toHaveBeenCalledWith(off, '');
    expect(turnedOff.start).not.toHaveBeenCalled();
    expect((await set('nemo', true)).fsp.rm).toHaveBeenCalledWith(off, { force: true });
  });

  it('has Spotlight read the files again', async () => {
    expect((await set('spotlight', false)).start).toHaveBeenCalledWith('/usr/bin/mdimport', ['-r', importer]);
  });

  it('has LocalSearch read the files it has again, and no others', async () => {
    const { start } = await set('gnome', false, 'Results:\n  file:///home/k/a%20b.mdz\n  file:///home/k/%24x.mdz\n');
    expect(start).toHaveBeenCalledTimes(1);
    expect(start.mock.calls[0][1].slice(2)).toEqual(['sh', '/home/k/a b.mdz', '/home/k/$x.mdz']);
    expect((await set('gnome', true, 'Results:\n  None\n')).start).not.toHaveBeenCalled();
  });

  it('has Baloo read the .mdz files it has again, and no others', async () => {
    const { start } = await set('kde', false, '/home/k/a b.mdz\n/home/k/$x.MDZ\n/home/k/mdz notes.txt\nElapsed: 0.1 msecs\n');
    expect(start).toHaveBeenCalledTimes(1);
    expect(start.mock.calls[0][1].slice(2)).toEqual(['sh', '/home/k/a b.mdz', '/home/k/$x.MDZ']);
    expect(foundFiles(undefined)).toEqual([]);
  });

  it('leaves out an address it cannot read', () => {
    expect(indexedFiles('  file:///a%ZZ.mdz\n  file:///b.mdz\n')).toEqual(['/b.mdz']);
    expect(indexedFiles(undefined)).toEqual([]);
  });
});
