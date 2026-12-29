const fs = require('fs');
const os = require('os');
const path = require('path');
const { isRecentFile, readRecentPreview } = require('./recent-preview');

describe('recent file previews', () => {
  let dir;
  const file = (name, content) => {
    const target = path.join(dir, name);
    fs.writeFileSync(target, content);
    return target;
  };
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdz-recent-')); });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('serves only files in Recent', async () => {
    const secret = file('secret.md', 'x');
    const listed = file('listed.md', '# Hi');
    expect(await readRecentPreview(secret, { recentFiles: [listed] })).toEqual({ error: 'not-recent' });
    expect(isRecentFile(undefined, [listed])).toBe(false);
    expect(isRecentFile(listed, undefined)).toBe(false);
    const result = await readRecentPreview(listed, { recentFiles: [listed] });
    expect(result.format).toBe('markdown');
    expect(Buffer.from(result.bytes).toString()).toBe('# Hi');
  });

  it('reads only the start of a long Markdown file, to a whole line', async () => {
    const long = file('long.md', 'one\ntwo\nthree\n');
    const result = await readRecentPreview(long, { recentFiles: [long], maxText: 10 });
    expect(Buffer.from(result.bytes).toString()).toBe('one\ntwo\n');
  });

  it('leaves out a very big archive and a diagram too long to read whole', async () => {
    const archive = file('big.mdz', 'x'.repeat(20));
    const diagram = file('big.mmd', 'x'.repeat(20));
    const recentFiles = [archive, diagram];
    expect(await readRecentPreview(archive, { recentFiles, maxArchive: 10 })).toEqual({ error: 'too-large' });
    expect(await readRecentPreview(diagram, { recentFiles, maxText: 10 })).toEqual({ error: 'too-large' });
    expect((await readRecentPreview(archive, { recentFiles })).format).toBe('mdz');
    expect((await readRecentPreview(diagram, { recentFiles })).format).toBe('mermaid');
  });

  it("doesn't read a file again until it changes", async () => {
    const doc = file('doc.md', 'before');
    const recentFiles = [doc];
    const { stamp } = await readRecentPreview(doc, { recentFiles });
    expect(await readRecentPreview(doc, { recentFiles, stamp })).toEqual({ unchanged: true });
    fs.writeFileSync(doc, 'after, and longer');
    expect(Buffer.from((await readRecentPreview(doc, { recentFiles, stamp })).bytes).toString()).toBe('after, and longer');
  });

  it('reports missing, unreadable and other files', async () => {
    const gone = path.join(dir, 'gone.md');
    const folder = path.join(dir, 'folder.md');
    fs.mkdirSync(folder);
    const draft = file('draft.json', '{}');
    const recentFiles = [gone, folder, draft];
    expect(await readRecentPreview(gone, { recentFiles })).toEqual({ error: 'not-found' });
    expect(await readRecentPreview(folder, { recentFiles })).toEqual({ error: 'unreadable' });
    expect(await readRecentPreview(draft, { recentFiles })).toEqual({ error: 'unsupported' });
  });
});
