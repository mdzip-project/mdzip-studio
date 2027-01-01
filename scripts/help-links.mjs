// Rewrites the links in an mdzip.org page for Studio's help archive:
// a link to another help page becomes a link to its file in the archive
// (studio-getting-started.html#images → getting-started.md#images), and any
// other link into the site becomes a full mdzip.org address, since the help
// archive has nothing else of the site's. Links to the page's own images,
// anchors and full URLs are left alone.

const SITE = 'https://mdzip.org/';

// `pages`: [{ slug, file, topLevel }]. `markdown`: the text of `page`, which is
// published at docs/<slug>.html, or at <slug>.html when it's topLevel.
export function rewriteHelpLinks(markdown, pages, page = {}) {
  const fileFor = new Map(pages.map((each) => [`${folderOf(each)}${each.slug}.html`, each.file]));
  return markdown.replace(/(\]\()([^)\s]+)((?:\s+"[^"]*")?\))/g, (whole, open, target, close) =>
    `${open}${rewriteTarget(target, fileFor, folderOf(page))}${close}`);
}

function folderOf(page) {
  return page.topLevel ? '' : 'docs/';
}

function rewriteTarget(target, fileFor, folder) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('#') || target.startsWith('/')) return target;
  const [pathPart, anchor] = splitAnchor(target);
  const fragment = anchor === null ? '' : `#${anchor}`;
  const up = pathPart.startsWith('../');
  // The page's own files (images/…), kept with it in the archive.
  if (!up && !/\.html$/i.test(pathPart)) return target;
  // Another page: in the archive when it's a help page, else online.
  const sitePath = up ? pathPart.slice(3) : `${folder}${pathPart}`;
  return `${fileFor.get(sitePath) ?? `${SITE}${sitePath}`}${fragment}`;
}

function splitAnchor(target) {
  const hash = target.indexOf('#');
  return hash === -1 ? [target, null] : [target.slice(0, hash), target.slice(hash + 1)];
}
