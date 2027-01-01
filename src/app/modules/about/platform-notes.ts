// A release's notes cover every system. A line for only some of them starts by
// saying so ("On Mac, …", "On Windows and Linux, …"), and About leaves out the
// ones for other systems. A line without that is for everyone.

const PLATFORMS: Record<string, string> = { Windows: 'win32', Mac: 'darwin', Linux: 'linux' };
const NAME = '(?:Windows|Mac|Linux)(?: Mint)?';
const LABEL = new RegExp(`^On (${NAME}(?:(?:, | and |, and )${NAME})*),`);

export function isNoteForPlatform(text: string, platform: string): boolean {
  const label = LABEL.exec(text.trim().replace(/\s+/g, ' '))?.[1];
  return !label || label.match(/Windows|Mac|Linux/g)!.some((name) => PLATFORMS[name] === platform);
}

// `html` is sanitized already. '' when nothing in it is for this system.
export function notesForPlatform(html: string, platform: string | undefined): string {
  if (!platform) return html;
  const { body } = new DOMParser().parseFromString(html, 'text/html');
  const others = Array.from(body.querySelectorAll('li')).filter((item) => !isNoteForPlatform(item.textContent ?? '', platform));
  if (!others.length) return html;
  for (const item of others) {
    const list = item.parentElement;
    item.remove();
    if (!list || list.querySelector('li')) continue;
    // The heading over a list that's now empty ("Fixed") goes with it.
    const before = list.previousElementSibling;
    if (before && /^H[1-6]$/.test(before.tagName)) before.remove();
    list.remove();
  }
  return body.textContent?.trim() ? body.innerHTML : '';
}
