// The labeled box shown in place of an image from the web that isn't loaded
// (styles.scss), as in the file manager previews (web-images.mjs in
// mdzip-win-prev).
import type { MdzipMarkdownRenderExtension } from '@mdzip/editor';

export const WEB_IMAGE_BOX = 'web-image-box';

export const isWebAddress = (source: string) => /^\s*(?:https?:|[\\/]{2})/i.test(source);

/** Puts a box in place of each image from the web. Returns how many there were. */
export function boxWebImages(doc: Document, title?: (source: string) => string): number {
  const images = Array.from(doc.querySelectorAll('img')).filter((image) => isWebAddress(image.getAttribute('src') ?? ''));
  for (const image of images) {
    const box = doc.createElement('span');
    const align = image.getAttribute('align')?.trim().toLowerCase();
    const side = align === 'middle' ? 'center' : align;
    box.className = WEB_IMAGE_BOX;
    if (side === 'left' || side === 'right' || side === 'center') box.classList.add(`${WEB_IMAGE_BOX}-${side}`);
    box.textContent = image.getAttribute('alt')?.trim() || 'Image from the web';
    if (title) box.title = title(image.getAttribute('src')!.trim());
    (image.closest('picture') ?? image).replaceWith(box);
  }
  return images.length;
}

/**
 * Takes out every other address on the web that a page would load by itself:
 * picture sizes, a video's poster, an SVG's image, and backgrounds. Returns
 * whether there were any.
 */
export function dropWebSources(doc: Document): boolean {
  let changed = false;
  for (const element of Array.from(doc.querySelectorAll('img, source, video, audio, image, use, [background]'))) {
    for (const attribute of ['src', 'srcset', 'poster', 'href', 'xlink:href', 'background']) {
      const value = element.getAttribute(attribute);
      if (!value || !(attribute === 'srcset' ? /(?:^|[\s,])(?:https?:|\/\/)/i.test(value) : isWebAddress(value))) continue;
      element.removeAttribute(attribute);
      changed = true;
    }
  }
  for (const element of Array.from(doc.querySelectorAll<HTMLElement>('[style]'))) {
    // An escape can hide an address, and no document needs one here.
    const kept = (element.getAttribute('style') ?? '').split(';')
      .filter((rule) => !/https?:|["'(\s]\/\/|\\/i.test(rule.replace(/\/\*[\s\S]*?\*\//g, '')));
    const style = kept.join(';');
    if (style === element.getAttribute('style')) continue;
    element.setAttribute('style', style);
    changed = true;
  }
  return changed;
}

/**
 * For a document while View > Load Remote Images is off. The main process
 * blocks the requests, but an image the window has shown before comes from its
 * memory without one, so the preview must not ask for it either.
 */
export const webImagesOffExtension: MdzipMarkdownRenderExtension = {
  // The editor redraws when the list of extension names changes.
  name: 'studio-web-images-off',
  transformHtml: (html) => {
    if (!/<(?:img|source|video|image)\b|\b(?:style|background)\s*=/i.test(html)) return html;
    const doc = new DOMParser().parseFromString(html, 'text/html');
    let changed = boxWebImages(doc, (source) => `Not loaded: ${source}\nView > Load Remote Images is off.`) > 0;
    changed = dropWebSources(doc) || changed;
    return changed ? doc.body.innerHTML : html;
  },
  updateColorScheme: () => {},
};
