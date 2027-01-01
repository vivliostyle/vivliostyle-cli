import type { Nodes } from 'hast';
import { fromParse5 } from 'hast-util-from-parse5';
import { sanitize, type Schema } from 'hast-util-sanitize';
import { toHtml } from 'hast-util-to-html';
import { parseFragment } from 'parse5';

import {
  getTextContent,
  removeElement,
  setTextContent,
  walkElements,
} from './dom.js';

const words = (list: string) => list.trim().split(/\s+/v);

const htmlTagNames = words(`
  a abbr acronym address article aside b bdi bdo big blockquote br caption
  center cite code col colgroup data dd del details dfn div dl dt em
  figcaption figure font footer h1 h2 h3 h4 h5 h6 header hgroup hr i img
  ins kbd li main mark nav nobr ol p picture pre q rp rt ruby s samp
  section small source span strike strong sub summary sup table tbody td
  tfoot th thead time tr tt u ul var wbr
`);

// Elements that embed HTML or raw text (annotation-xml, foreignObject, style,
// etc.) are left out because the result is parsed as HTML again. The title and
// desc of SVG can also embed HTML, so only their text is kept.
const mathTagNames = words(`
  math menclose merror mfenced mfrac mi mlabeledtr mmultiscripts mn mo mover
  mpadded mphantom mprescripts mroot mrow ms mspace msqrt mstyle msub msubsup
  msup mtable mtd mtext mtr munder munderover none semantics
`);
const svgTagNames = words(`
  svg circle clipPath defs desc ellipse filter g image line linearGradient marker
  mask path pattern polygon polyline radialGradient rect stop switch symbol
  text textPath title tspan feBlend feColorMatrix feComponentTransfer feComposite
  feConvolveMatrix feDiffuseLighting feDisplacementMap feDistantLight
  feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR feGaussianBlur feImage
  feMerge feMergeNode feMorphology feOffset fePointLight feSpecularLighting
  feSpotLight feTile feTurbulence
`);

// Names are those of hast properties, e.g. `className` for `class`
const attributes = words(`
  alt cite className colSpan color data* dateTime dir height hidden
  hrefLang id lang media rel role rowSpan sizes span src srcSet style target
  title translate type value width xmlLang ariaDescribedBy ariaDescription
  ariaDetails ariaHidden ariaLabel ariaLabelledBy ariaLevel
  ariaRoleDescription accent accentunder close columnalign columnspacing
  display displaystyle fence linethickness lspace mathbackground mathcolor
  mathsize mathvariant maxsize minsize movablelimits notation open
  rowalign rowspacing rspace scriptlevel separator separators stretchy
  symmetric voffset clipPath clipPathUnits clipRule cx cy d dx dy
  dominantBaseline fill fillOpacity fillRule fontFamily fontSize fontStyle
  fontWeight fx fy gradientTransform gradientUnits letterSpacing markerEnd
  markerHeight markerMid markerStart markerUnits markerWidth mask
  maskUnits offset opacity orient pathLength patternTransform patternUnits
  points preserveAspectRatio r refX refY rotate rx ry spreadMethod
  stopColor stopOpacity stroke strokeDashArray strokeDashOffset
  strokeLineCap strokeLineJoin strokeMiterLimit strokeOpacity strokeWidth
  textAnchor transform vectorEffect version viewBox visibility wordSpacing
  writingMode x x1 x2 y y1 y2 align bevelled columnlines columnspan
  denomalign depth frame largeop length lquote numalign rowlines rquote
  scriptminsize scriptsizemultiplier subscriptshift supscriptshift
  alignmentBaseline baselineShift colorInterpolation
  colorInterpolationFilters colorRendering direction filter filterUnits
  floodColor floodOpacity fontSizeAdjust fontStretch fontVariant
  imageRendering lengthAdjust lightingColor maskContentUnits mask-type
  overflow paintOrder patternContentUnits primitiveUnits shapeRendering
  startOffset text-orientation textDecoration textLength textRendering
  transformOrigin amplitude azimuth baseFrequency bias diffuseConstant
  divisor edgeMode elevation exponent in in2 intercept k1 k2 k3 k4
  kernelMatrix kernelUnitLength mode numOctaves operator order
  preserveAlpha radius result scale seed slope specularConstant
  specularExponent stdDeviation stitchTiles surfaceScale tableValues
  systemLanguage targetX targetY values xChannelSelector yChannelSelector z
`);

const schema: Schema = {
  tagNames: [...htmlTagNames, ...mathTagNames, ...svgTagNames],
  attributes: {
    // Only images may refer to data URLs
    '*': [...attributes, ['href', /^(?!data:)/v], ['xLinkHref', /^#/v]],
    image: ['href', 'xLinkHref'],
    feImage: ['href', 'xLinkHref'],
  },
  // Override the defaults, which prefix ids and restrict the parents of elements
  clobber: [],
  ancestors: { desc: ['svg'], title: ['svg'] },
  required: {},
  // hast-util-sanitize takes relative URLs such as `図1:a.png` as having a
  // scheme, so normalizeUrl checks the schemes instead
  protocols: {},
  // Elements removed together with their contents
  strip: words(`
    annotation-xml audio desc foreignObject iframe noembed noframes noscript
    plaintext script style template textarea title video xmp
  `),
};

const allowedSchemes = new Set(
  words(`
    http https ftp ftps mailto tel callto sms cid xmpp matrix data
  `),
);

// Returns undefined when the scheme is not allowed
function normalizeUrl(value: string): string | undefined {
  // URL parsers ignore these characters, which can hide a scheme
  const url = value
    .replaceAll(/[\t\n\r]/gv, '')
    .replaceAll(/^[^!-\u{10FFFF}]+|[^!-\u{10FFFF}]+$/gv, '');
  const scheme = /^[a-z][a-z\d+.\-]*(?=:)/iv.exec(url)?.[0];
  if (scheme === undefined) {
    return url;
  }
  const normalized = scheme.toLowerCase();
  return allowedSchemes.has(normalized)
    ? normalized + url.slice(scheme.length)
    : undefined;
}

// Properties are checked instead of attributes because several attribute names,
// such as `xlink:href` and `xlinkhref`, become the same property
function normalizeUrls(node: Nodes): void {
  if (node.type === 'element') {
    for (const name of ['cite', 'href', 'src', 'xLinkHref']) {
      const value = node.properties[name];
      if (value !== undefined && value !== null) {
        node.properties[name] = normalizeUrl(String(value));
      }
    }
  }
  if ('children' in node) {
    for (const child of node.children) {
      normalizeUrls(child);
    }
  }
}

export function sanitizeHtml(html: string): string {
  const fragment = parseFragment(html);
  // Copied because elements are removed while visiting them
  for (const element of Array.from(walkElements(fragment))) {
    if (element.tagName === 'template') {
      // hast-util-from-parse5 fails on the <template> of SVG and MathML,
      // which has no content fragment
      removeElement(element);
    } else if (element.tagName === 'title' || element.tagName === 'desc') {
      setTextContent(element, getTextContent(element));
    }
  }
  const tree = fromParse5(fragment);
  normalizeUrls(tree);
  return toHtml(sanitize(tree, schema));
}
