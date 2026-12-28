const { markdownExtensionOf, mermaidExtensionOf } = require('./markdown-extensions');

// A Markdown name leads with its own extension, so Save As keeps .mkd a .mkd.
function saveDialogFilters(defaultName) {
  const extension = markdownExtensionOf(defaultName);
  if (extension) {
    return [
      { name: 'Markdown Files', extensions: [extension] },
      { name: 'MDZip Documents', extensions: ['mdz'] },
      { name: 'All Files', extensions: ['*'] },
    ];
  }

  // A .mmd stays a .mmd, or becomes a document with the diagram in it.
  const mermaid = mermaidExtensionOf(defaultName);
  if (mermaid) {
    return [
      { name: 'Mermaid Files', extensions: [mermaid] },
      { name: 'Markdown Files', extensions: ['md'] },
      { name: 'MDZip Documents', extensions: ['mdz'] },
      { name: 'All Files', extensions: ['*'] },
    ];
  }

  return [
    { name: 'MDZip Documents', extensions: ['mdz'] },
    { name: 'All Files', extensions: ['*'] },
  ];
}

module.exports = { saveDialogFilters };
