const fs = require('fs');
const path = require('path');
const {
  MARKDOWN_EXTENSIONS,
  MERMAID_EXTENSIONS,
  isMarkdownFile,
  mermaidExtensionOf,
  isDocumentFile,
  withoutDocumentExtension,
  markdownExtensionOf,
} = require('./markdown-extensions');

const root = path.join(__dirname, '..', '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

describe('markdown extensions', () => {
  it("are the ones Windows' Markdown previewers handle", () => {
    expect(MARKDOWN_EXTENSIONS).toEqual(['md', 'markdown', 'mdown', 'mkdn', 'mkd', 'mdwn', 'mdtxt', 'mdtext']);
  });

  it('are the same in the renderer', () => {
    const list = /MARKDOWN_EXTENSIONS: readonly string\[\] = \[([^\]]*)\]/.exec(read('src/app/markdown-extensions.ts'))[1];
    expect(list.split(',').map((item) => item.trim().replace(/'/g, ''))).toEqual(MARKDOWN_EXTENSIONS);
  });

  it("are the same in the renderer's file input", () => {
    const accept = /accept="([^"]*)"[^>]*\(change\)="openArchive/.exec(read('src/app/app.component.ts'))[1].split(',');
    for (const extension of MARKDOWN_EXTENSIONS) expect(accept).toContain(`.${extension}`);
  });

  it('are the same in the installer', () => {
    const block = /!macro ForEachMarkdownExtension MACRO([\s\S]*?)!macroend/.exec(read('build/installer.nsh'))[1];
    const listed = [...block.matchAll(/"\.([a-z]+)"/g)].map((match) => match[1]);
    expect(listed).toEqual(MARKDOWN_EXTENSIONS);
  });

  it("are the same in the Mac app's file types", () => {
    const { UTExportedTypeDeclarations, UTImportedTypeDeclarations, CFBundleDocumentTypes } =
      JSON.parse(read('package.json')).build.mac.extendInfo;
    const types = [...UTImportedTypeDeclarations, ...UTExportedTypeDeclarations]
      .filter((type) => type.UTTypeIdentifier.endsWith('.markdown'));
    const listed = types.flatMap((type) => type.UTTypeTagSpecification['public.filename-extension']);
    expect(listed).toEqual(MARKDOWN_EXTENSIONS);
    const opened = CFBundleDocumentTypes.flatMap((type) => type.LSItemContentTypes);
    for (const type of types) expect(opened).toContain(type.UTTypeIdentifier);
  });

  it('for Mermaid files are the same in the renderer, its file input and the installer', () => {
    const list = /MERMAID_EXTENSIONS: readonly string\[\] = \[([^\]]*)\]/.exec(read('src/app/markdown-extensions.ts'))[1];
    expect(list.split(',').map((item) => item.trim().replace(/'/g, ''))).toEqual(MERMAID_EXTENSIONS);
    const accept = /accept="([^"]*)"[^>]*\(change\)="openArchive/.exec(read('src/app/app.component.ts'))[1].split(',');
    for (const extension of MERMAID_EXTENSIONS) expect(accept).toContain(`.${extension}`);
    const block = /!macro ForEachMermaidExtension MACRO([\s\S]*?)!macroend/.exec(read('build/installer.nsh'))[1];
    expect([...block.matchAll(/"\.([a-z]+)"/g)].map((match) => match[1])).toEqual(MERMAID_EXTENSIONS);
  });

  it('open Mermaid files as documents, but not as Markdown', () => {
    expect(isDocumentFile('C:\\work\\orders.MMD')).toBe(true);
    expect(isMarkdownFile('orders.mmd')).toBe(false);
    expect(mermaidExtensionOf('orders.MERMAID')).toBe('mermaid');
    expect(mermaidExtensionOf('orders.md')).toBeNull();
    expect(mermaidExtensionOf(undefined)).toBeNull();
    expect(withoutDocumentExtension('orders.mmd')).toBe('orders');
  });

  it('tell Markdown from .mdz and other files, whatever the case', () => {
    expect(isMarkdownFile('C:\\notes\\plan.MKD')).toBe(true);
    expect(isMarkdownFile('readme.mdtext')).toBe(true);
    expect(isMarkdownFile('guide.mdz')).toBe(false);
    expect(isMarkdownFile('notes.txt')).toBe(false);
    expect(isMarkdownFile('archive.md.zip')).toBe(false);
    expect(isMarkdownFile(undefined)).toBe(false);
    expect(isDocumentFile('guide.mdz')).toBe(true);
    expect(isDocumentFile('notes.mdown')).toBe(true);
    expect(isDocumentFile('notes.txt')).toBe(false);
  });

  it('strip and name the extension', () => {
    expect(withoutDocumentExtension('plan.mkdn')).toBe('plan');
    expect(withoutDocumentExtension('guide.mdz')).toBe('guide');
    expect(withoutDocumentExtension('notes.txt')).toBe('notes.txt');
    expect(markdownExtensionOf('Plan.MKD')).toBe('mkd');
    expect(markdownExtensionOf('guide.mdz')).toBeNull();
  });
});
