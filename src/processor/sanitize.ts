import { fromParse5 } from 'hast-util-from-parse5';
import { sanitize, type Schema } from 'hast-util-sanitize';
import { toHtml } from 'hast-util-to-html';
import { parseFragment } from 'parse5';

import { getTextContent, setTextContent, walkElements } from './dom.js';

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
  protocols: {
    cite: ['http', 'https'],
    href: ['http', 'https', 'mailto', 'tel', 'data'],
    src: ['http', 'https', 'data'],
    xLinkHref: ['http', 'https', 'data'],
  },
  // Elements removed together with their contents
  strip: words(`
    annotation-xml audio desc foreignObject iframe noembed noframes noscript
    plaintext script style template textarea title video xmp
  `),
};

export function sanitizeHtml(html: string): string {
  const fragment = parseFragment(html);
  for (const element of walkElements(fragment)) {
    if (element.tagName === 'title' || element.tagName === 'desc') {
      setTextContent(element, getTextContent(element));
    }
    for (const attr of element.attrs) {
      // hast-util-sanitize compares URL schemes case-sensitively
      if (/^(?:cite|href|src)$/v.test(attr.name)) {
        attr.value = attr.value.replace(/^[a-z][a-z\d+.\-]*:/iv, (scheme) =>
          scheme.toLowerCase(),
        );
      }
    }
  }
  return toHtml(sanitize(fromParse5(fragment), schema));
}
