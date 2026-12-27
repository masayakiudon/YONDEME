import DOMPurify from 'dompurify';

export const maxSvg = 1_000_000;
const svgNamespace = 'http://www.w3.org/2000/svg';

function isLocalCss(css: string): boolean {
  if (/@(?!keyframes\s)|\\|\/\*/.test(css)) return false;
  return [...css.matchAll(/url\(([^)]*)\)/gi)].every((match) =>
    /^\s*(['"]?)#[\w.:-]+\1\s*$/.test(match[1]));
}

export function cleanSvg(markup: string) {
  if (markup.length > maxSvg) throw new Error('SVG exceeds the preview limits');
  const fragment = DOMPurify.sanitize(markup, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: ['a', 'image', 'feImage', 'foreignObject', 'animate', 'animateMotion', 'animateTransform', 'set'],
    RETURN_DOM_FRAGMENT: true,
    ALLOW_DATA_ATTR: false
  });
  const svg = fragment?.firstElementChild;
  if (!svg || svg.namespaceURI !== svgNamespace || svg.localName !== 'svg') {
    throw new Error('Invalid SVG');
  }
  for (const element of [svg, ...svg.querySelectorAll('*')]) {
    if (element.localName === 'style') {
      if (!isLocalCss(element.textContent ?? '')) element.remove();
      continue;
    }
    for (const { name, localName, value } of Array.from(element.attributes)) {
      if (/^(?:href|src)$/i.test(localName) && !/^#[\w.:-]+$/.test(value)) {
        element.removeAttribute(name);
      } else if ((localName === 'style' || /url\s*\(/i.test(value)) && !isLocalCss(value)) {
        element.removeAttribute(name);
      }
    }
  }

  return svg;
}
