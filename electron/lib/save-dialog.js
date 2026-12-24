const { markdownExtensionOf } = require('./markdown-extensions');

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

  return [
    { name: 'MDZip Documents', extensions: ['mdz'] },
    { name: 'All Files', extensions: ['*'] },
  ];
}

module.exports = { saveDialogFilters };
