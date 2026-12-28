import { fromParse5 } from 'hast-util-from-parse5';
import { sanitize, type Schema } from 'hast-util-sanitize';
import { toHtml } from 'hast-util-to-html';
import { parseFragment } from 'parse5';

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
// title, etc.) are left out because the result is parsed as HTML again.
const mathTagNames = words(`
  math menclose merror mfenced mfrac mi mmultiscripts mn mo mover mpadded
  mphantom mprescripts mroot mrow ms mspace msqrt mstyle msub msubsup msup
  mtable mtd mtext mtr munder munderover none semantics
`);
const svgTagNames = words(`
  svg circle clipPath defs ellipse g line linearGradient marker mask path
  pattern polygon polyline radialGradient rect stop symbol text textPath
  tspan
`);

// Names are those of hast properties, e.g. `className` for `class`
const attributes = words(`
  alt cite className colSpan color data* dateTime dir height hidden href
  hrefLang id lang rel role rowSpan sizes span src srcSet style target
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
  writingMode x x1 x2 y y1 y2
`);

const schema: Schema = {
  tagNames: [...htmlTagNames, ...mathTagNames, ...svgTagNames],
  attributes: { '*': attributes },
  // Override the defaults, which prefix ids and restrict the parents of elements
  clobber: [],
  ancestors: {},
  required: {},
  protocols: {
    cite: ['http', 'https'],
    href: ['http', 'https', 'mailto', 'tel'],
    src: ['http', 'https', 'data'],
  },
  // Elements removed together with their contents
  strip: words(`
    annotation-xml audio desc foreignObject iframe noembed noframes noscript
    plaintext script style template textarea title video xmp
  `),
};

export function sanitizeHtml(html: string): string {
  return toHtml(sanitize(fromParse5(parseFragment(html)), schema));
}
