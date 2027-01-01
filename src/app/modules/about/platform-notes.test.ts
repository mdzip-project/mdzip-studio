import { describe, expect, it } from 'vitest';
import { isNoteForPlatform, notesForPlatform } from './platform-notes';

describe('notes for one platform', () => {
  it('go by how a line starts', () => {
    expect(isNoteForPlatform('On Mac, Finder shows a thumbnail.', 'darwin')).toBe(true);
    expect(isNoteForPlatform('On Mac, Finder shows a thumbnail.', 'win32')).toBe(false);
    expect(isNoteForPlatform('On Linux Mint, the .deb adds it to Nemo.', 'linux')).toBe(true);
    expect(isNoteForPlatform('On Windows and Linux, a second link.', 'linux')).toBe(true);
    expect(isNoteForPlatform('On Windows, Mac and Linux, previews.', 'darwin')).toBe(true);
    expect(isNoteForPlatform('On Windows and Linux, a second link.', 'darwin')).toBe(false);
  });

  it('keep every line that names no system at its start', () => {
    for (const line of ['On the start screen, pin a file.', 'Math. On Mac, it needs a restart.', 'On Mac and the web, something else.']) {
      expect(isNoteForPlatform(line, 'win32')).toBe(true);
    }
  });

  it('lose a heading with nothing left under it', () => {
    const html = '<h3>Added</h3>\n<ul>\n<li>Math</li>\n<li>On Linux, search</li>\n</ul>\n<h3>Fixed</h3>\n<ul>\n<li><strong>On Mac</strong>, a menu</li>\n</ul>';
    const windows = notesForPlatform(html, 'win32');
    expect(windows).toContain('Math');
    expect(windows).not.toMatch(/Linux|Fixed|Mac/);
    expect(notesForPlatform(html, 'darwin')).toMatch(/Fixed[\s\S]*a menu/);
    expect(notesForPlatform('<h3>Fixed</h3><ul><li>On Mac, a menu</li></ul>', 'win32')).toBe('');
    expect(notesForPlatform(html, undefined)).toBe(html);
  });
});
