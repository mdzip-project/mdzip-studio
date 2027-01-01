import path from 'path';
import { describe, expect, it } from 'vitest';
import {
  EXPORT_FORMATS,
  commandLine,
  defaultImportTool,
  describeFailure,
  exportCommand,
  exportProperties,
  mermaidSources,
  readCommand,
  findProgram,
  importChoices,
  importCommand,
  importDialogFilters,
  importFormatFor,
  toolUsable,
  warningsFrom,
  withExtension,
  wordTemplateCommand,
} from './convert';

const installed = (version) => ({ installed: true, version });
const missing = { installed: false, version: null };

describe('importFormatFor', () => {
  it('knows a file by its extension, whatever its case', () => {
    expect(importFormatFor('C:\\Docs\\Report.DOCX').id).toBe('docx');
    expect(importFormatFor('/tmp/page.htm').id).toBe('html');
    expect(importFormatFor('notes.txt')).toBeNull();
  });

  it('lists every importable extension first in the open dialog', () => {
    const [all, ...kinds] = importDialogFilters();
    expect(all.extensions).toEqual(expect.arrayContaining(['docx', 'pptx', 'pdf', 'html', 'epub']));
    expect(kinds.find((filter) => filter.name === 'Word document').extensions).toEqual(['docx']);
  });
});

describe('importChoices', () => {
  it('prefers Pandoc for Word and falls back to markitdown-mdz when Pandoc is missing', () => {
    const both = importChoices('a.docx', { pandoc: installed('3.14'), 'markitdown-mdz': installed('0.1.0') });
    expect(both.map((choice) => [choice.tool, choice.recommended, choice.usable])).toEqual([
      ['pandoc', true, true],
      ['markitdown-mdz', false, true],
    ]);
    expect(defaultImportTool(both)).toBe('pandoc');

    const noPandoc = importChoices('a.docx', { pandoc: missing, 'markitdown-mdz': installed('0.1.0') });
    expect(defaultImportTool(noPandoc)).toBe('markitdown-mdz');
  });

  it('uses only markitdown-mdz for PowerPoint, and none when it is missing', () => {
    const choices = importChoices('deck.pptx', { pandoc: installed('3.14'), 'markitdown-mdz': missing });
    expect(choices.map((choice) => choice.tool)).toEqual(['markitdown-mdz']);
    expect(defaultImportTool(choices)).toBeNull();
  });

  it('needs Pandoc 3 or newer for mdz.lua', () => {
    expect(toolUsable('pandoc', installed('2.19.2'))).toBe(false);
    expect(toolUsable('pandoc', installed('3.1.9'))).toBe(true);
    expect(toolUsable('pandoc', installed(null))).toBe(true);
    expect(toolUsable('pandoc', missing)).toBe(false);
  });
});

describe('importCommand', () => {
  it('writes an .mdz with mdz.lua, by full path when running and by name for show', () => {
    const scripts = path.join('C:', 'Studio', 'resources', 'mdzip-pandoc');
    expect(importCommand({ tool: 'pandoc', input: 'in.docx', output: 'out.mdz', scripts }).args)
      .toEqual(['in.docx', '-t', path.join(scripts, 'mdz.lua'), '-o', 'out.mdz']);
    expect(commandLine(importCommand({ tool: 'pandoc', input: 'Launch Notes.docx', output: 'Launch Notes.mdz' }), 'win32'))
      .toBe('pandoc "Launch Notes.docx" -t mdz.lua -o "Launch Notes.mdz"');
  });

  it("adds mdz.lua's switches for what Keep the look keeps", () => {
    const look = { imageSizes: false, htmlTables: true, tableLook: false, htmlFormatting: true };
    expect(commandLine(importCommand({ tool: 'pandoc', input: 'a.docx', output: 'a.mdz', look }), 'darwin'))
      .toBe('pandoc a.docx -t mdz.lua+html_tables+html_formatting -o a.mdz');
    // None, or anything that isn't true: nothing added (plain Markdown).
    expect(importCommand({ tool: 'pandoc', input: 'a.docx', output: 'a.mdz', look: { imageSizes: 'yes' } }).args[2]).toBe('mdz.lua');
    expect(commandLine(importCommand({ tool: 'markitdown-mdz', input: 'a.docx', output: 'a.mdz', look }), 'darwin'))
      .toBe('markitdown-mdz a.docx -o a.mdz');
  });

  it('adds +notes for conversion notes, after the look; markitdown-mdz has none', () => {
    const look = { imageSizes: true, htmlTables: false, tableLook: false, htmlFormatting: false };
    expect(importCommand({ tool: 'pandoc', input: 'a.docx', output: 'a.mdz', look, notes: true }).args[2]).toBe('mdz.lua+image_sizes+notes');
    expect(importCommand({ tool: 'pandoc', input: 'a.docx', output: 'a.mdz', notes: 'yes' }).args[2]).toBe('mdz.lua');
    expect(commandLine(importCommand({ tool: 'markitdown-mdz', input: 'a.docx', output: 'a.mdz', notes: true }), 'darwin'))
      .toBe('markitdown-mdz a.docx -o a.mdz');
  });

  it('runs markitdown-mdz with -o', () => {
    expect(commandLine(importCommand({ tool: 'markitdown-mdz', input: 'deck.pptx', output: 'deck.mdz' }), 'darwin'))
      .toBe('markitdown-mdz deck.pptx -o deck.mdz');
  });
});

describe('wordTemplateCommand', () => {
  it("writes Pandoc's own Word styles to a file", () => {
    expect(commandLine(wordTemplateCommand('C:\\Temp\\My Styles\\reference.docx'), 'win32'))
      .toBe('pandoc -o "C:\\Temp\\My Styles\\reference.docx" --print-default-data-file reference.docx');
  });
});

describe('exportCommand', () => {
  it('writes Word with docx.lua, combining linked documents with page breaks', () => {
    expect(commandLine(exportCommand({ format: 'docx', input: 'Guide.mdz', output: 'Guide.docx', combine: true }), 'win32'))
      .toBe('pandoc -f mdz.lua+combine+pagebreaks Guide.mdz --lua-filter mermaid.lua -t docx.lua -o Guide.docx');
  });

  it('writes a self-contained web page, combined without page breaks', () => {
    expect(exportCommand({ format: 'html', input: 'Guide.mdz', output: 'Guide.html', combine: true }).args)
      .toEqual(['-f', 'mdz.lua+combine', 'Guide.mdz', '--lua-filter', 'mermaid.lua', '--standalone', '--embed-resources', '-o', 'Guide.html']);
  });

  it('reads a plain .md as GitHub-Flavored Markdown', () => {
    expect(exportCommand({ format: 'epub', input: 'notes.md', output: 'notes.epub', sourceFormat: 'markdown', combine: true }).args)
      .toEqual(['-f', 'gfm', 'notes.md', '--lua-filter', 'mermaid.lua', '-o', 'notes.epub']);
  });

  it("shows PDF's equivalent Pandoc command", () => {
    expect(commandLine(exportCommand({ format: 'pdf', input: 'Guide.mdz', output: 'Guide.pdf' }), 'linux'))
      .toBe('pandoc -f mdz.lua Guide.mdz --pdf-engine=typst -o Guide.pdf');
  });

  it("exports another of an .mdz's documents through MDZ_DOCUMENT, unless combining", () => {
    const single = exportCommand({ format: 'docx', input: 'Guide.mdz', output: 'Guide.docx', document: 'chapters/install.md' });
    expect(single.env).toEqual({ MDZ_DOCUMENT: 'chapters/install.md' });
    expect(commandLine(single, 'win32'))
      .toBe('$env:MDZ_DOCUMENT = "chapters/install.md"; pandoc -f mdz.lua Guide.mdz --lua-filter mermaid.lua -t docx.lua -o Guide.docx');
    expect(commandLine(single, 'darwin'))
      .toBe('MDZ_DOCUMENT=chapters/install.md pandoc -f mdz.lua Guide.mdz --lua-filter mermaid.lua -t docx.lua -o Guide.docx');
    expect(exportCommand({ format: 'docx', input: 'Guide.mdz', output: 'Guide.docx', document: 'a.md', combine: true }).env).toBeNull();
    expect(exportCommand({ format: 'html', input: 'notes.md', output: 'notes.html', sourceFormat: 'markdown', document: 'a.md' }).env).toBeNull();
  });

  it('has a command for every format', () => {
    for (const format of EXPORT_FORMATS) {
      expect(exportCommand({ format: format.id, input: 'a.mdz', output: `a.${format.extension}` }).command).toBe('pandoc');
    }
  });
});

describe('commandLine', () => {
  it("quotes for the platform's shell", () => {
    expect(commandLine({ command: 'pandoc', args: ["Kyle's notes.md"] }, 'darwin')).toBe(`pandoc 'Kyle'\\''s notes.md'`);
    expect(commandLine({ command: 'pandoc', args: ['say "hi".md'] }, 'win32')).toBe('pandoc "say \\"hi\\".md"');
    expect(commandLine({ command: 'pandoc', args: ['C:\\Docs\\a.md'] }, 'win32')).toBe('pandoc C:\\Docs\\a.md');
  });
});

describe('withExtension', () => {
  it('swaps the extension, keeping the name', () => {
    expect(withExtension('Field Guide.mdz', 'docx')).toBe('Field Guide.docx');
    expect(withExtension('C:\\Docs\\notes.md', 'pdf')).toBe('notes.pdf');
    expect(withExtension('/Users/me/notes.md', 'pdf')).toBe('notes.pdf');
    expect(withExtension('', 'html')).toBe('Document.html');
  });
});

describe('describeFailure', () => {
  it('names the [all] extra when markitdown-mdz lacks a reader', () => {
    const failure = describeFailure('markitdown-mdz', {
      code: 1,
      stderr: 'DocxConverter threw MissingDependencyException with message: ...',
    }, 'win32');
    expect(failure.fix).toBe('py -m pip install --user --upgrade "markitdown-mdzip[all]"');
  });

  it("keeps the last lines of a program's output", () => {
    const failure = describeFailure('pandoc', { code: 1, stderr: 'line 1\nline 2\nline 3\nline 4\nERR_ZIP_INVALID: not a zip' });
    expect(failure.message).toBe('line 2\nline 3\nline 4\nERR_ZIP_INVALID: not a zip');
    expect(failure.fix).toBeNull();
  });

  it("says when a program couldn't be started", () => {
    expect(describeFailure('pandoc', { code: -1, startError: 'spawn C:\\Pandoc\\pandoc.exe EACCES' }).message)
      .toBe("Couldn't start Pandoc: spawn C:\\Pandoc\\pandoc.exe EACCES");
    expect(describeFailure('pandoc', { code: 64 }).message).toBe('Pandoc stopped with code 64.');
  });
});

describe('Mermaid diagrams in exports', () => {
  it('reads the document as Pandoc JSON first, and finds its diagrams there', () => {
    expect(readCommand({ format: 'docx', input: 'a.mdz', combine: true, scripts: '/s' }).args)
      .toEqual(['-f', path.join('/s', 'mdz.lua') + '+combine+pagebreaks', 'a.mdz', '-t', 'json']);
    expect(readCommand({ format: 'docx', input: 'a.mdz', document: 'db.md' }).env).toEqual({ MDZ_DOCUMENT: 'db.md' });
    const json = { blocks: [
      { t: 'CodeBlock', c: [['', ['mermaid'], []], 'flowchart LR\n A-->B'] },
      { t: 'CodeBlock', c: [['', ['js'], []], 'let a = 1'] },
      { t: 'Div', c: [['', [], []], [{ t: 'CodeBlock', c: [['', ['mermaid'], []], 'erDiagram'] }]] },
    ] };
    expect(mermaidSources(JSON.stringify(json))).toEqual(['flowchart LR\n A-->B', 'erDiagram']);
  });

  it('draws them with mermaid.lua in formats that hold pictures', () => {
    const args = (format, mermaid) => exportCommand({ format, input: 'a.mdz', output: 'a.out', mermaid, scripts: '/s' }).args;
    expect(args('docx', true).slice(3, 7)).toEqual(['--lua-filter', path.join('/s', 'mermaid.lua'), '-t', path.join('/s', 'docx.lua')]);
    for (const format of ['html', 'epub', 'odt', 'pptx', 'rtf']) expect(args(format, true)).toContain('--lua-filter');
    expect(args('tex', true)).not.toContain('--lua-filter');
    expect(args('docx', false)).not.toContain('--lua-filter');
  });

  it('finds the Mermaid CLI as the .cmd npm installs', () => {
    const exists = (file) => file === 'C:\\npm\\mmdc.cmd';
    expect(findProgram('mmdc', 'C:\\npm', { platform: 'win32', exists })).toBeNull();
    expect(findProgram('mmdc', 'C:\\npm', { platform: 'win32', exists, windowsExtensions: ['.cmd', '.exe'] })).toBe('C:\\npm\\mmdc.cmd');
  });

  it("keeps a diagram's mistake in the warnings but not the CLI's stack", () => {
    expect(warningsFrom([
      'Error: Parse error on line 2:',
      'Expecting \'TAGEND\', got \'SQS\'',
      'Parser.parseError (https://mermaid-cli-intercept.invalid/C:/x/mermaid.esm.mjs:1636:21)',
      '    at async renderMermaid (file:///C:/x/index.js:690:22)',
      '[mermaid.lua] diagram 3 left as source: Error running mmdc.cmd (error code 1)',
    ].join('\n'))).toEqual([
      'Error: Parse error on line 2:',
      "Expecting 'TAGEND', got 'SQS'",
      '[mermaid.lua] diagram 3 left as source: Error running mmdc.cmd (error code 1)',
    ]);
  });
});

describe('exportProperties', () => {
  it('says what made the export, without folders', () => {
    expect(exportProperties({
      studioVersion: '1.9.1', portable: true, platform: 'win32', osRelease: '10.0.26200',
      pandocVersion: '3.14', mdzipPandocVersion: '0.9.0', command: 'pandoc -f mdz.lua Guide.mdz -t docx.lua -o Guide.docx',
    })).toEqual([
      '-M', 'Exported by=MDZip Studio 1.9.1 (portable) on Windows 10.0.26200',
      '-M', 'Pandoc version=3.14',
      '-M', 'mdzip-pandoc version=0.9.0',
      '-M', 'Export command=pandoc -f mdz.lua Guide.mdz -t docx.lua -o Guide.docx',
    ]);
  });

  it('leaves out what it does not know', () => {
    expect(exportProperties({ studioVersion: '1.9.1', portable: false, platform: 'darwin', osRelease: '25.1.0', pandocVersion: null, mdzipPandocVersion: null, command: 'pandoc x' }))
      .toEqual(['-M', 'Exported by=MDZip Studio 1.9.1 on macOS 25.1.0', '-M', 'Export command=pandoc x']);
  });
});

describe('warningsFrom', () => {
  it("lists Pandoc's warnings without their tag", () => {
    expect(warningsFrom('[WARNING] Could not fetch resource a.png\n\n[WARNING] Duplicate identifier')).toEqual([
      'Could not fetch resource a.png',
      'Duplicate identifier',
    ]);
  });

  it("doesn't mention Import's conversion notes, which an export leaves out", () => {
    const at = '[WARNING] Scripting warning at /Studio/mdzip-pandoc/mdz.lua line 91 column 1: ';
    const left = (what, them, paths) => `${what} nothing links to left out (add +orphans to include ${them}): ${paths}`;
    const notes = 'sources/conversion-notes.md';
    const shown = (text) => warningsFrom(at + text).map((line) => line.slice(at.length - '[WARNING] '.length));
    expect(shown(left('1 document', 'it', notes))).toEqual([]);
    expect(shown(left('2 documents', 'them', `draft.md, ${notes}`))).toEqual([left('1 document', 'it', 'draft.md')]);
    expect(shown(left('3 documents', 'them', `draft.md, ${notes}, todo.md`))).toEqual([left('2 documents', 'them', 'draft.md, todo.md')]);
    // Another document is still news, even one with a similar name.
    expect(shown(left('1 document', 'it', 'draft.md'))).toEqual([left('1 document', 'it', 'draft.md')]);
    expect(shown(left('1 document', 'it', `old/${notes}`))).toEqual([left('1 document', 'it', `old/${notes}`)]);
    expect(warningsFrom(`${at}${left('1 document', 'it', notes)}\n[WARNING] Could not fetch resource a.png`)).toEqual(['Could not fetch resource a.png']);
  });
});

describe('findProgram', () => {
  it('finds an .exe on a Windows PATH, in PATH order, skipping .cmd shims', () => {
    const files = new Set(['C:\\Py\\Scripts\\markitdown-mdz.exe', 'C:\\npm\\pandoc.cmd', 'C:\\Pandoc\\pandoc.exe']);
    const exists = (file) => files.has(file);
    const pathList = 'C:\\npm;"C:\\Pandoc";C:\\Py\\Scripts';
    expect(findProgram('pandoc', pathList, { platform: 'win32', exists })).toBe('C:\\Pandoc\\pandoc.exe');
    expect(findProgram('markitdown-mdz', pathList, { platform: 'win32', exists })).toBe('C:\\Py\\Scripts\\markitdown-mdz.exe');
    expect(findProgram('typst', pathList, { platform: 'win32', exists })).toBeNull();
  });

  it('finds a program by its bare name elsewhere', () => {
    const exists = (file) => file === '/opt/homebrew/bin/pandoc';
    expect(findProgram('pandoc', '/usr/bin:/opt/homebrew/bin', { platform: 'darwin', exists })).toBe('/opt/homebrew/bin/pandoc');
  });
});
