import { webImagesOffExtension } from './web-image-box';

describe('webImagesOffExtension', () => {
  const draw = (html: string) => webImagesOffExtension.transformHtml!(html, {} as never) as string;

  it('leaves no image from the web, and says why', () => {
    const html = draw('<p><img src="https://x.test/a.png" alt="A chart" align="right"><img src="//x.test/b.png"></p>');
    expect(html).not.toContain('<img');
    expect(html).toContain('class="web-image-box web-image-box-right"');
    expect(html).toContain('>A chart</span>');
    expect(html).toContain('Load Remote Images is off');
  });

  it('covers sizes, video posters and images in an SVG', () => {
    expect(draw('<picture><source srcset="a.png 1x, https://x.test/c.png 2x"><img src="blob:1"></picture>'
      + '<video poster="https://x.test/p.png"></video><svg><image href="https://x.test/s.png"></image></svg>')).not.toContain('x.test');
  });

  it('covers backgrounds, and keeps the rest of the style', () => {
    const html = draw('<div style="color:red;background:url(https://x.test/a.png);width:20px">a</div>'
      + '<div style="background:url(\\68ttps://x.test/b.png)">b</div><table background="//x.test/c.png"></table>');
    expect(html).not.toContain('x.test');
    expect(html).toContain('style="color:red;width:20px"');
  });

  it("leaves the document's own images as they are", () => {
    const html = '<p><img src="images/a.png"><img src="data:image/png;base64,AA"><img src="blob:1"></p>'
      + '<div style="background:url(data:image/png;base64,AA//BB)">a</div>';
    expect(draw(html)).toBe(html);
  });
});
