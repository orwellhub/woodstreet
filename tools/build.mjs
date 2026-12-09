// Builds every page of the site from data/shops.json and the templates below.
//   node tools/build.mjs
// Plain HTML out, nothing to install. The shop data is the client spreadsheet
// reduced to what is safe to publish: no rent, no deposit, no owner names.
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, unlinkSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { createHash } from 'crypto';
import { execSync } from 'child_process';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
// The build normally reads and writes the repo. Tests point it at a copy.
const DATA_FILE = process.env.WSM_DATA || join(ROOT, 'data/shops.json');
const OUT_DIR = process.env.WSM_OUT || ROOT;
// The stylesheet and script are cached by browsers, so each build stamps their
// URLs with a hash of their contents. A change is then picked up immediately.
const ver = (f) => createHash('md5').update(readFileSync(join(ROOT, f))).digest('hex').slice(0, 8);
const CSS_V = ver('assets/site.css'), JS_V = ver('assets/site.js');
const DATA = JSON.parse(readFileSync(DATA_FILE, 'utf8'));

const SITE = {
  name: 'Wood Street Indoor Market',
  url: 'https://woodstreetindoormarket.co.uk/',
  address: '98 &amp; 102 Wood Street',
  town: 'Walthamstow, London E17 3HX',
  phone: '020 8509 0444', tel: 'tel:+442085090444',
  email: 'info@walthamestates.co.uk',
  walthams: 'https://walthamestates.co.uk/',
  directions: 'https://www.google.com/maps/search/?api=1&amp;query=Wood+Street+Indoor+Market+Walthamstow',
  fb: 'https://www.facebook.com/WoodStreetIndoorMarket/',
  ig: 'https://www.instagram.com/woodstreetindoormarket/',
  x: 'https://x.com/WoodStreetMarke',
  // The one place the opening hours live. Everything else (the top strip,
  // the footer, the Visit table, the JSON-LD block and the live open/closed
  // status in site.js) is derived from here.
  hours: { open: '10:00', close: '17:30', days: [2, 3, 4, 5, 6] },
  // Dated exceptions to the hours above: holidays, late openings, closures.
  // The live open/closed status, the Visit page and the JSON-LD all follow.
  // Rebuild and deploy after adding one, and remove entries once they have
  // passed (the Visit page lists every entry). Each entry is either
  //   { date: '2026-12-25', closed: true, note: 'Christmas Day' }
  //   { date: '2026-12-19', open: '10:00', close: '20:00', note: 'Late opening' }
  exceptions: [
    { date: '2026-12-10', open: '10:00', close: '20:00', note: 'Market Lates launch party, 5pm to 8pm' },
    { date: '2026-12-24', closed: true, note: 'Christmas Eve' },
    { date: '2026-12-25', closed: true, note: 'Christmas Day' },
    { date: '2026-12-26', closed: true, note: 'Boxing Day' },
    { date: '2026-12-31', closed: true, note: 'New Year\u2019s Eve' },
    { date: '2027-01-01', closed: true, note: 'New Year\u2019s Day' },
  ],
};
// Tests add their own exceptions through WSM_EXCEPTIONS (a JSON array).
if (process.env.WSM_EXCEPTIONS) SITE.exceptions = [...SITE.exceptions, ...JSON.parse(process.env.WSM_EXCEPTIONS)];
const EXCEPTIONS = (SITE.exceptions || []).filter((e) => /^\d{4}-\d{2}-\d{2}$/.test(e.date) && (e.closed || (/^\d\d:\d\d$/.test(e.open) && /^\d\d:\d\d$/.test(e.close))))
  .sort((a, b) => a.date.localeCompare(b.date));
const EXCEPTIONS_ATTR = EXCEPTIONS.length
  ? ` data-exceptions="${String(JSON.stringify(EXCEPTIONS.map((e) => (e.closed ? { d: e.date, closed: true, n: e.note || '' } : { d: e.date, o: e.open, c: e.close, n: e.note || '' })))).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')}"`
  : '';
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
// "17:30" -> "5.30", the house style for times on the page.
const clock = (t) => { const [h, m] = t.split(':').map(Number); return (h % 12 || 12) + '.' + String(m).padStart(2, '0'); };
const openDaysText = (() => { const d = SITE.hours.days; return `${DAY_NAMES[d[0]]} to ${DAY_NAMES[d[d.length - 1]]}`; })();
const closedDaysText = (() => { const c = [0, 1, 2, 3, 4, 5, 6].filter((d) => !SITE.hours.days.includes(d)); return c.map((d) => DAY_NAMES[d]); })();
SITE.hoursRange = `${clock(SITE.hours.open)} to ${clock(SITE.hours.close)}`;
SITE.hoursShort = `${openDaysText}, ${SITE.hoursRange}`;
SITE.closedShort = closedDaysText.join(' &amp; ');
SITE.closedLong = closedDaysText.join(' and ');
// Every enquiry button on the site lands on the contact form with the topic
// (and unit, where there is one) filled in. The form posts to the site's own
// /lead.php, which emails Walthams' mailbox (FormSubmit until 1 Oct 2026, when
// it had stopped accepting submissions).
const TOPICS = [
  ['general', 'A general question'],
  ['unit', 'Renting a unit'],
  ['trader', 'I already trade here'],
  ['message', 'A message for one of the shops'],
  ['events', 'An event, fair or late opening'],
  ['press', 'Press and media'],
  ['history', 'A memory or a bit of history'],
  ['lost', 'Lost property'],
];
const enquire = (topic = 'general', unit = '', rel = '') => `${rel}contact.html?topic=${topic}${unit ? '&unit=' + encodeURIComponent(unit) : ''}`;
const FORM_ACTION = '/lead.php';

// ---------- helpers ---------------------------------------------------------
// JSON embedded in HTML must not be able to close its own <script> tag.
// Escaping the three characters as unicode keeps the JSON valid and makes a
// breakout impossible, whatever ends up in the shop data.
const jsonld = (o) => JSON.stringify(o).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// No long dashes anywhere on the site. Ranges are written in words.
const nodash = (s) => String(s || '').replace(/[‒–—―−]/g, ' to ').replace(/\s+to\s+to\s+/g, ' to ').replace(/\s{2,}/g, ' ').trim();
const unitLabel = (u) => u.replace(/\s*\/\s*/g, '/').trim();
const slug = (u) => unitLabel(u).toLowerCase().replace(/[^a-z0-9]+/g, '-');
const unitSpan = (u) => (u.match(/\d+/g) || ['1']).length;
const sortKey = (u) => parseInt((u.match(/\d+/) || [0])[0], 10);
const fmtPhone = (d) => d.slice(0, 5) + ' ' + d.slice(5);
const telHref = (d) => 'tel:+44' + d.slice(1);

const DAYS = { mon: 'Monday', tue: 'Tuesday', tues: 'Tuesday', wed: 'Wednesday', weds: 'Wednesday',
  thu: 'Thursday', thur: 'Thursday', thurs: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
function hoursText(raw) {
  let t = nodash(String(raw || '').replace(/\s*\n\s*/g, ' '));
  if (!t) return '';
  t = t.replace(/(\d\s*(?:am|pm)?)\s*-\s*(\d)/gi, '$1 to $2')
    .replace(/(\d):(\d\d)/g, '$1.$2')
    .replace(/\b(1[3-9]|2[0-3])\.(\d\d)\b/g, (m, h, mm) => (h - 12) + '.' + mm)
    // "11.00am" is nobody's way of writing eleven o'clock. On the hour and
    // with am or pm after it, the minutes go: "11am to 4pm".
    .replace(/\b(\d{1,2})\.00\s*(am|pm)\b/gi, (m, h, ap) => h + ap.toLowerCase())
    .replace(/\b([a-z]{3,5})\b/gi, (m) => DAYS[m.toLowerCase()] || m)
    .replace(/([A-Za-z])\s+-\s+([A-Za-z])/g, '$1 to $2')
    .replace(/([A-Za-z0-9])\(/g, '$1 (')
    .replace(/\s*,\s*$/, '').replace(/\.$/, '').replace(/\s{2,}/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

// Trade families, derived from the Category column. Each shop still shows its
// own exact category; the family only picks a colour and a filter.
const FAMILIES = [
  { key: 'food',    label: 'Food & drink',        color: '#A9541F', tint: '#EFD0B8' },
  { key: 'jewel',   label: 'Jewellery & gifts',   color: '#34618E', tint: '#D0DCE8' },
  { key: 'books',   label: 'Books, art & toys',   color: '#B98613', tint: '#F4E4B8' },
  { key: 'vintage', label: 'Vintage & pre-loved', color: '#C4684E', tint: '#F0D5C9' },
  { key: 'records', label: 'Records & music',     color: '#3E3A32', tint: '#DED8C8' },
  { key: 'beauty',  label: 'Health & beauty',     color: '#A5647E', tint: '#EBD2DB' },
  { key: 'crafts',  label: 'Crafts & homeware',   color: '#17605B', tint: '#C8DCD4' },
  { key: 'services', label: 'Repairs & services', color: '#55598A', tint: '#D8D9EA' },
  // A trader who has just moved in and has not yet said what they sell. Their
  // category is "New trader" until the client tells us, so they still sit in a
  // filter rather than vanishing from every view, and nothing is guessed.
  { key: 'new',     label: 'New to the market',   color: '#6B6457', tint: '#DDD8CB' },
];
const CAT_TO_FAMILY = {
  'Records & music': 'records', 'Vintage & antiques': 'vintage', 'Vintage clothing': 'vintage',
  'Pre-loved clothing': 'vintage', 'Shoes and more': 'vintage', 'Gifts & accessories': 'jewel',
  'Jewellery & repairs': 'jewel', 'Jewellery & accessories': 'jewel', 'Fashion & gifts': 'jewel',
  'Massage & osteopathy': 'beauty', 'Eyelash treatments': 'beauty', 'Beauty services': 'beauty',
  'Barbering': 'beauty', 'Wool & haberdashery': 'crafts', 'Moroccan crafts': 'crafts',
  'Books & stationery': 'books', 'Art': 'books', 'Toys & gifts': 'books', 'Juice bar & snacks': 'food',
  'Vintage & Retro': 'vintage', 'Locksmith': 'services', 'Plants & tea': 'crafts',
  'New trader': 'new',
};
const NEUTRAL = { key: '', label: 'Other', color: '#7A7264', tint: '#DDD8CB' };
const famOf = (r) => FAMILIES.find((f) => f.key === CAT_TO_FAMILY[r.category]) || NEUTRAL;

const SIDES = {
  'Antique City': { name: 'Antique City', code: 'A', addr: '98 Wood Street', where: 'the inner side of the corridor' },
  'Market Side': { name: 'Market Side', code: 'M', addr: '102 Wood Street', where: 'the outer side of the corridor' },
};

// ---------- the data --------------------------------------------------------
// Shop data is escaped wherever it is printed, but escaping does not stop a
// link scheme. Anything that becomes an href or src is checked here, once, so
// a stray javascript:, data: or off-site URL in the data file can never reach
// a page. A bad value is dropped and named in the build output.
let dropped = 0;
function safeUrl(u, where) {
  if (!u) return null;
  try {
    const parsed = new URL(String(u));
    if (parsed.protocol === 'https:') return parsed.href;
    console.error(`  ! ${where}: dropping link, only https is allowed`);
  } catch (e) {
    console.error(`  ! ${where}: dropping link, not a valid address`);
  }
  dropped++;
  return null;
}
function safeEmail(e, where) {
  if (!e) return null;
  if (/^[^\s@<>"'`]+@[^\s@<>"'`]+\.[a-z]{2,}$/i.test(String(e))) return String(e);
  console.error(`  ! ${where}: dropping malformed email address`);
  dropped++;
  return null;
}
function safeImage(img, where) {
  if (!img || !img.src) return null;
  const src = String(img.src);
  if (/^uploads\/[A-Za-z0-9][A-Za-z0-9._/-]*\.(jpg|webp|png)$/.test(src) && !src.includes('..')) return img;
  console.error(`  ! ${where}: dropping image, must be a file under uploads/`);
  dropped++;
  return null;
}
function safeLinks(r) {
  if (r.vacant) return {};
  const l = r.links || {}, u = unitLabel(r.unit), out = {};
  const web = safeUrl(l.website, `${u} website`);
  const insta = safeUrl(l.instagram, `${u} instagram`);
  const mail = safeEmail(l.email, `${u} email`);
  if (web) out.website = web;
  if (insta) out.instagram = insta;
  if (mail) out.email = mail;
  return out;
}

// Phone numbers a trader has asked not to have published. A spreadsheet
// that still carries one cannot put it back: it is dropped here as the data
// loads, and the output check further down refuses to finish if it turns up
// on any page in any format. They are held as hashes so this file does not
// print the very number it promises to keep off the site. That keeps it out
// of plain sight, not secret: an 11-digit number is easy to guess from its
// hash. To withhold another, add the sha256 of its 11 digits, leading 0
// included. Tests add their own through WSM_WITHHOLD.
const WITHHELD_PHONES = new Set([
  '9a275e5ca6805b8a724a855e89d37e5b69a04bd0a0ed21c6e2c18e0f85125c41', // unit 36, Flowerie88, at the trader's request, October 2026
  ...(process.env.WSM_WITHHOLD || '').split(',').map((h) => h.trim()).filter(Boolean),
]);
const phoneHash = (d) => createHash('sha256').update(d).digest('hex');
const withheld = (d) => WITHHELD_PHONES.has(phoneHash(d));

// The spreadsheet mixes straight and curly apostrophes ("Mike's" in the name,
// "Mike’s" in the description). The site uses the curly one everywhere.
const curly = (s) => (s == null ? s : String(s).replace(/'/g, '’'));

// A photo's real pixel size, read from the JPEG itself, so the width and
// height on the page are the file's own rather than a guess. The stylesheet
// still crops every photo to its slot; this only keeps the markup truthful.
function jpegSize(rel) {
  const f = join(ROOT, rel);
  if (!existsSync(f)) return null;
  const b = readFileSync(f);
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xFF) { i++; continue; }
    const m = b[i + 1], len = b.readUInt16BE(i + 2);
    if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) {
      return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
    }
    i += 2 + len;
  }
  return null;
}
const sized = (img) => {
  if (!img) return img;
  const s = jpegSize(img.src) || { w: 1000, h: 750 };
  return { ...img, alt: curly(img.alt), w: s.w, h: s.h };
};

const units = DATA.units.map((r) => ({
  ...r,
  name: curly(r.name),
  unit: unitLabel(r.unit),
  label: unitLabel(r.label || r.unit),
  slug: slug(r.unit),
  fam: r.vacant ? null : famOf(r),
  hoursNice: r.vacant ? '' : hoursText(r.hours),
  about: r.vacant ? '' : nodash(curly(r.about)),
  phones: r.vacant ? [] : (r.phones || []).filter((p) => /^0\d{10}$/.test(p) && !withheld(p)),
  links: safeLinks(r),
  image: r.vacant ? null : sized(safeImage(r.image, unitLabel(r.unit))),
  href: `shop/${slug(r.unit)}.html`,
}));
const bySide = (s) => units.filter((u) => u.side === s).sort((a, b) => sortKey(a.unit) - sortKey(b.unit));
const shops = [...bySide('Antique City'), ...bySide('Market Side')].filter((u) => !u.vacant);

// How many shops the market has: the occupied units in the data, which is the
// directory a visitor can count. The headline said 36 until November 2026, a
// figure that matched neither the directory nor the client's own shop sheet
// (review finding 1), so every headline, title and description now uses this.
const MARKET_SHOPS = shops.length;

// A count in words, for the start of a sentence ("Thirty-six little shops").
function countInWords(n) {
  const ones = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
    'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  if (n < 20) return ones[n];
  if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 ? '-' + ones[n % 10] : '');
  return String(n);
}
const shopCountWords = countInWords(MARKET_SHOPS).replace(/^./, (c) => c.toUpperCase());
const vacant = [...bySide('Antique City'), ...bySide('Market Side')].filter((u) => u.vacant);
// The number range each side runs to, worked out from the data so that a unit
// added at either end (as A17/18 was) appears in the copy without a hand edit.
// Antique City labels carry an A; Market Side labels are bare numbers.
const unitRange = (side) => {
  const nums = bySide(side).flatMap((u) => (u.label.match(/\d+/g) || []).map(Number));
  const p = side === 'Antique City' ? 'A' : '';
  return `${p}${Math.min(...nums)} to ${p}${Math.max(...nums)}`;
};
const RANGE_A = unitRange('Antique City'), RANGE_M = unitRange('Market Side');
const withPhotoFirst = [...shops.filter((s) => s.image), ...shops.filter((s) => !s.image)];
// Six on the home page, the photographed ones first so the row has faces in it.
const featured = withPhotoFirst.slice(0, 6);
const famCount = (f) => shops.filter((s) => s.fam.key === f.key).length;
const usedFamilies = FAMILIES.filter((f) => famCount(f) > 0);

// ---------- shared chrome ---------------------------------------------------
const NAV = [
  ['The Shops', 'shops.html', 'shops'], ['Market Map', 'map.html', 'map'], ["What’s On", 'whats-on.html', 'whatson'],
  ['Visit', 'visit.html', 'visit'], ['Our Story', 'story.html', 'story'],
];
const navLinks = (rel, active, cls) => NAV.map(([label, href, key]) =>
  `<a href="${rel}${href}"${key === active ? ' aria-current="page"' : ''}${cls ? ` class="${cls}"` : ''}>${label}</a>`).join('\n        ');

const ICONS = {
  fb: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/></svg>',
  ig: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/></svg>',
  x: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231 5.451-6.231Zm-1.161 17.52h1.833L7.084 4.126H5.117L17.083 19.77Z"/></svg>',
};
const socials = (cls = '') => `
        <a class="social ${cls}" href="${SITE.fb}" target="_blank" rel="noopener" aria-label="Wood Street Indoor Market on Facebook" title="Facebook">${ICONS.fb}</a>
        <a class="social ${cls}" href="${SITE.ig}" target="_blank" rel="noopener" aria-label="Wood Street Indoor Market on Instagram" title="Instagram">${ICONS.ig}</a>
        <a class="social ${cls}" href="${SITE.x}" target="_blank" rel="noopener" aria-label="Wood Street Indoor Market on X" title="X">${ICONS.x}</a>`;

function header(rel, active) {
  return `<a href="#main" class="skip">Skip to content</a>

<div class="topstrip" role="region" aria-label="Opening hours and address">
  <div class="wrap">
    <span style="font-weight:600">Open ${SITE.hoursShort} &middot; Closed ${SITE.closedShort}</span>
    <span>${SITE.address}, Walthamstow E17 &middot; <a href="${SITE.tel}">${SITE.phone}</a></span>
  </div>
</div>

<header class="site-header">
  <div class="bar">
    <div class="brand">
      <a href="${rel || './'}" class="brand-link" aria-label="Wood Street Indoor Market, home">
        <span class="brand-name">WOOD STREET</span>
        <span class="brand-sub">INDOOR MARKET &middot; EST. 1955</span>
      </a>
      <a class="managed" href="${SITE.walthams}" target="_blank" rel="noopener">
        Managed by
        <img src="${rel}brand/walthams-logo.svg" alt="Walthams" width="104" height="17">
      </a>
    </div>
    <div class="right">
      <nav class="nav" aria-label="Main">
        ${navLinks(rel, active)}
      </nav>
      <a href="${rel}visit.html" class="pill" data-open-pill hidden>
        <span class="dot" data-open-dot aria-hidden="true"></span>
        <span data-open-label></span>
      </a>
      <a href="${rel}join.html" class="cta">Join the Market</a>
      <details class="menu">
        <summary aria-label="Menu"><span></span><span></span><span></span></summary>
        <nav class="menu-panel" aria-label="Main menu">
          ${navLinks(rel, active)}
          <a href="${rel}contact.html">Contact</a>
          <a href="${rel}join.html" class="cta">Join the Market</a>
          <span class="st" data-open-detail>Open ${SITE.hoursShort}</span>
        </nav>
      </details>
    </div>
  </div>
</header>
`;
}

function footer(rel) {
  return `<footer class="site-footer">
  <div class="cols">
    <div>
      <span style="display:block;font-family:'Young Serif',serif;font-size:21px;color:#DCA528">WOOD STREET</span>
      <span style="display:block;font-family:'Archivo Narrow',sans-serif;font-weight:700;font-size:10.5px;letter-spacing:.28em;color:#8FB5AE;margin-top:2px">INDOOR MARKET &middot; EST. 1955</span>
      <a class="managed managed-dark" href="${SITE.walthams}" target="_blank" rel="noopener">
        Managed by
        <img src="${rel}brand/walthams-logo-inverse.svg" alt="Walthams" width="104" height="17">
      </a>
      <p style="margin-top:16px;color:#BEB197">${shopCountWords} little shops under one roof in Walthamstow, a couple of minutes from Wood Street station.</p>
    </div>
    <div>
      <h2>Find us</h2>
      <p>${SITE.address}<br>${SITE.town}</p>
      <p style="margin-top:10px"><a href="${SITE.directions}" target="_blank" rel="noopener">Get directions</a></p>
      <h2 style="margin-top:22px">Get in touch</h2>
      <p><a href="${SITE.tel}">${SITE.phone}</a><br><a href="mailto:${SITE.email}">${SITE.email}</a></p>
      <p style="font-size:13px;line-height:1.6;margin-top:10px;color:#9A8E77">The market is managed by Walthams, who handle all enquiries.</p>
    </div>
    <div>
      <h2>Opening hours</h2>
      <p>${openDaysText}<br>${SITE.hoursRange}<br><span style="color:#9A8E77">Closed ${SITE.closedLong}</span></p>
      <p style="font-size:13px;line-height:1.6;margin-top:10px;color:#9A8E77">Individual shops set their own days. Check a shop&rsquo;s page before a special trip.</p>
      <p style="margin-top:10px"><a href="${rel}visit.html">Plan your visit</a></p>
    </div>
    <div>
      <h2>Explore</h2>
      <nav class="fnav" aria-label="Footer">
        ${navLinks(rel, '')}
        <a href="${rel}join.html">Join the Market</a>
        <a href="${rel}contact.html">Contact</a>
      </nav>
      <div class="socials">${socials()}
      </div>
    </div>
  </div>
  <div class="legal">
    <span>&copy; <span data-year>2026</span> Wood Street Indoor Market. Trading since 1955.</span>
    <span style="display:flex;gap:18px;flex-wrap:wrap">
      <a href="${rel}legal.html#privacy">Privacy</a>
      <a href="${rel}legal.html#cookies">Cookies</a>
      <button type="button" class="cookie-settings" data-cookie-settings hidden>Cookie settings</button>
      <a href="${rel}legal.html#accessibility">Accessibility</a>
    </span>
    <span>Made on Wood Street, E17</span>
  </div>
</footer>
${consentBanner(rel)}`;
}

/* Cookie consent for Google Analytics. Hidden in the markup and revealed by
   assets/site.js, so a visitor without JavaScript never sees a question about
   a script that could not run anyway. The two buttons are styled alike:
   declining has to be as easy as accepting. */
function consentBanner(rel) {
  return `<aside class="consent" data-consent hidden aria-label="Cookie choices">
  <p><strong>Can we count visits?</strong> With your permission we use Google Analytics cookies to see how many people visit and which pages help them. No advertising cookies. <a href="${rel}legal.html#cookies">Cookie policy</a></p>
  <div class="consent-actions">
    <button type="button" class="btn btn-sm btn-cream" data-consent-choice="declined">Decline</button>
    <button type="button" class="btn btn-sm btn-cream" data-consent-choice="analytics">Accept analytics</button>
  </div>
</aside>
`;
}

// The favicon is a set of real files, not an inline data: URI. Google only
// shows a site's icon in search results when it can fetch the icon from its
// own URL, so the inline one left the listing with a blank globe. The paths
// are absolute so every page, at any depth, names the same file. Regenerate
// the files from the brand colours if the mark ever changes: favicon.ico
// (16, 32, 48), assets/favicon-48/96/192.png and apple-touch-icon.png.
const FAVICON_LINKS = `<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" type="image/png" sizes="96x96" href="/assets/favicon-96.png">
<link rel="icon" type="image/png" sizes="192x192" href="/assets/favicon-192.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">`;

function page({ file, title, desc, active = '', rel = '', body, extraHead = '', ogImage = 'uploads/market-frontage.jpg' }) {
  const canonical = SITE.url + (file === 'index.html' ? '' : file);
  return `<!DOCTYPE html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${canonical}">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${SITE.url}${ogImage}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#7C2A1D">
${FAVICON_LINKS}
<link rel="preload" href="${rel}assets/fonts/archivo-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="${rel}assets/fonts/young-serif-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${rel}assets/site.css?v=${CSS_V}">
${extraHead}</head>
<body data-open="${SITE.hours.open}" data-close="${SITE.hours.close}" data-days="${SITE.hours.days.join(',')}"${EXCEPTIONS_ATTR}>
${header(rel, active)}
<main id="main">
${body}
</main>

${footer(rel)}
<script src="${rel}assets/site.js?v=${JS_V}" defer></script>
</body>
</html>
`;
}

// The market news sign-up. It posts to /lead.php like the contact form, with
// the same honeypot, and reaches the same mailbox. There is no mailing list
// software behind it.
const signupForm = (rel = '') => `        <form class="card signup" method="POST" action="${FORM_ACTION}">
          <input type="hidden" name="_subject" value="Wood Street Indoor Market: market news sign-up">
          <input type="text" name="_honey" class="honey" tabindex="-1" autocomplete="off" aria-hidden="true">
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:14px">
            <label><span class="label">First name</span><input class="field" type="text" name="name" autocomplete="given-name"></label>
            <label><span class="label">Email address</span><input class="field" type="email" name="email" required autocomplete="email"></label>
          </div>
          <label class="consent">
            <input type="checkbox" name="consent" value="yes" required>
            <span>Send me market news by email. Unsubscribe any time; what happens to your address is set out in the <a href="${rel}legal.html#privacy">privacy policy</a>.</span>
          </label>
          <button type="submit" class="btn btn-gold">Sign me up &rarr;</button>
        </form>`;

const eyebrow = (t, light = false) => `<div class="eyebrow${light ? ' eyebrow-light' : ''}"><span></span><span>${t}</span></div>`;
const unitBadge = (u) => `<span class="unit">UNIT ${esc(u)}</span>`;
const catPill = (r) => r.category ? `<span class="cat" style="background:${r.fam.tint}">${esc(r.category)}</span>` : '';
const buildingLine = (r) => `${esc(r.side)} &middot; ${esc(SIDES[r.side].addr)}`;
function contactLinks(r, cls) {
  const out = [];
  for (const p of r.phones) out.push(`<a href="${telHref(p)}" class="${cls}" style="white-space:nowrap">${fmtPhone(p)}</a>`);
  if (r.links.website) out.push(`<a href="${esc(r.links.website)}" target="_blank" rel="noopener" class="${cls}">Website</a>`);
  if (r.links.instagram) out.push(`<a href="${esc(r.links.instagram)}" target="_blank" rel="noopener" class="${cls}">Instagram</a>`);
  if (r.links.email) out.push(`<a href="mailto:${esc(r.links.email)}" class="${cls}">Email</a>`);
  return out;
}
const legend = () => `<div class="legend">
${usedFamilies.map((f) => `        <span class="chip chip-static"><span class="dot" aria-hidden="true" style="background:${f.color}"></span>${esc(f.label)}</span>`).join('\n')}
        <span class="chip chip-tolet">To let</span>
      </div>`;

// ---------- the market map --------------------------------------------------
// Traced from the market's own floorplan drawing. x, y, w and h are in the
// coordinate space below; the map scales to whatever width it is given.
// `unit` matches data/shops.json. `label` is what the drawing prints where
// that differs from the spreadsheet's code. `facility` is not a lettable shop.
// `unconfirmed` is a room on the drawing that the spreadsheet does not list.
// Coordinates are taken straight from the drawing, so the proportions match:
// the space is 730 by 545, which is the market's own width-to-height ratio.

const ROOMS = [
  // The back wall, left to right. Unit 2 is the widest of the run.
  { unit: 'M2',        label: '2',        x: 57,  y: 8,   w: 73, h: 60 },
  { unit: 'M3',        label: '3',        x: 130, y: 8,   w: 48, h: 60 },
  { unit: 'M4',        label: '4',        x: 178, y: 8,   w: 50, h: 60 },
  { unit: 'M5',        label: '5',        x: 228, y: 8,   w: 49, h: 60 },
  { unit: 'M6/M7',     label: '6/7',      x: 277, y: 8,   w: 76, h: 60 },
  { unit: 'M8',        label: '8',        x: 353, y: 8,   w: 40, h: 60 },
  { unit: 'M9',        label: '9',        x: 393, y: 8,   w: 45, h: 60 },
  { unit: 'M10',       label: '10',       x: 438, y: 8,   w: 49, h: 60 },
  { facility: 'Storage',                  x: 490, y: 8,   w: 42, h: 60 },
  { unit: 'M11/12',    label: '11/12',    x: 534, y: 8,   w: 91, h: 60 },
  // 38 is the big room in the corner, with 37 beside it and the rest of the
  // run dropping down the inside of the right-hand wall.
  { unit: 'M38',       label: '38',       x: 475, y: 105, w: 95, h: 90 },
  { unit: 'M37',       label: '37',       x: 573, y: 105, w: 49, h: 90 },
  { unit: 'M36',       label: '36',       x: 573, y: 200, w: 49, h: 52 },
  { unit: 'M33',       label: '33',       x: 573, y: 255, w: 49, h: 47 },
  { unit: 'M32',       label: '32',       x: 573, y: 305, w: 49, h: 47 },
  { unit: 'M34/35',    label: '34/35',    x: 573, y: 355, w: 49, h: 73 },
  // The run along the street frontage, with openings between some of them.
  { unit: 'M23/24',    label: '23/24',    x: 668, y: 80,  w: 52, h: 62 },
  { unit: 'M25/26/27', label: '25/26/27', x: 668, y: 145, w: 52, h: 127 },
  { unit: 'M28',       label: '28',       x: 668, y: 335, w: 52, h: 67 },
  { unit: 'M29/30',    label: '29/30',    x: 668, y: 420, w: 52, h: 98 },
  // The Antique City aisle. The back row is shallower than the front row.
  { unit: 'A1',        label: 'A1',       x: 8,   y: 390, w: 52, h: 42 },
  { unit: '14/15',     label: '14/15',    x: 85,  y: 390, w: 107, h: 42 },
  { unit: 'A4',        label: 'A4',       x: 192, y: 390, w: 50, h: 42 },
  { unit: 'A5/6',      label: 'A5/6',     x: 242, y: 390, w: 98, h: 42 },
  { unit: 'A7',        label: 'A7',       x: 340, y: 390, w: 48, h: 42 },
  { unit: 'A8',        label: 'A8',       x: 390, y: 390, w: 60, h: 42 },
  { unit: 'A9',        label: 'A9',       x: 450, y: 390, w: 55, h: 42 },
  { unit: 'A10',       label: 'A10',      x: 505, y: 390, w: 45, h: 42 },
  // The front row. The Showcase is shallower than the units beside it.
  { facility: 'Showcase',                 x: 8,   y: 485, w: 67, h: 43 },
  { unit: 'A17/18',    label: 'A17/18',   x: 80,  y: 467, w: 85, h: 61 },
  { facility: 'WC',                       x: 168, y: 467, w: 74, h: 61 },
  { unit: 'A16',       label: 'A16',      x: 245, y: 467, w: 47, h: 61 },
  { unit: 'A15',       label: 'A15',      x: 295, y: 467, w: 45, h: 61 },
  { unit: 'A14',       label: 'A14',      x: 343, y: 467, w: 47, h: 61 },
  // The drawing divides A13 and A12; the spreadsheet lets them to one
  // tenant, so they are drawn as the single room that tenancy occupies.
  { unit: 'A12/13',    label: 'A12/13',   x: 393, y: 467, w: 95, h: 61 },
  { unit: 'A11',       label: 'A11',      x: 495, y: 467, w: 50, h: 61 },
  { unit: 'M31',       label: '31',       x: 548, y: 467, w: 72, h: 61 },
];
// The part of the building the market does not trade in. It is drawn well
// inside the space it actually fills, because at full size the block swamps
// the units and the map is for finding shops, not for measuring the void.
const VOID_BLOCK = { x: 115, y: 168, w: 355, h: 160 };

// The walking route, measured off the same drawing in the same space: the
// aisle in front of the back wall, the aisle between the right-hand run and
// the street frontage, and the Antique City aisle between its two rows. Three
// sides of a horseshoe. Only the illustrated guide map draws them.
const CORRIDOR = [
  { x: 57, y: 70, w: 568, h: 33 },
  { x: 624, y: 80, w: 42, h: 438 },
  { x: 8, y: 434, w: 612, h: 31 },
];

// The table above is the drawing as measured. Three things happen to it
// before it reaches the page, all of them to make the plan readable on a
// screen rather than to survey the building. Every room is treated the same
// way, so they keep their sizes relative to each other.
//
//   VSQUASH  compresses the depth of the building, which is mostly the part
//            the market does not trade in. Set it to 1 for the true depth.
//   LSQUASH  compresses the length of each run, so the turned plan is not
//            absurdly tall. Set it to 1 for the true length.
//   place()  turns the whole plan a quarter turn anticlockwise, so the back
//            wall runs up the left, the street frontage runs across the top,
//            and the Antique City aisle comes down the right. That leaves the
//            open side at the bottom, the way the market's map has always
//            been drawn.
const VSQUASH = 0.85, VTOP = 68, LSQUASH = 0.72;
const SRC_W = 730 * LSQUASH;
function squash(r) {
  const deep = r.y > VTOP;
  return {
    x: r.x * LSQUASH, w: r.w * LSQUASH,
    y: deep ? VTOP + (r.y - VTOP) * VSQUASH : r.y,
    h: deep ? r.h * VSQUASH : r.h,
  };
}
function place(r0) {
  const r = squash(r0);
  return { x: r.y, y: SRC_W - r.x - r.w, w: r.h, h: r.w };
}
const EXTENT = [...ROOMS, VOID_BLOCK].map(place);
const PLAN_W = Math.round(Math.max(...EXTENT.map((r) => r.x + r.w)) + 10);
const PLAN_H = Math.round(Math.max(...EXTENT.map((r) => r.y + r.h)) + 10);

// The illustrated guide version of the map, as the first design drew it: the
// corridor marked out with marching dashes, every unit a block of its trade
// colour, no names to read. It is one link through to the real map rather
// than thirty, so it works at any size and on any screen. The geometry is the
// market's own, not a sketch, so nothing on it is invented.

function mapGuide(rel = '') {
  const px = (v) => (v / PLAN_W * 100).toFixed(2) + '%';
  const py = (v) => (v / PLAN_H * 100).toFixed(2) + '%';
  const pos = (r0) => { const r = place(r0); return `left:${px(r.x)};top:${py(r.y)};width:${px(r.w)};height:${py(r.h)}`; };
  const byUnit = Object.fromEntries(units.map((u) => [u.unit, u]));
  const blocks = ROOMS.map((room) => {
    if (room.facility) return `        <span class="gu gu-fac" style="${pos(room)}"></span>`;
    const r = byUnit[room.unit];
    if (!r) return '';
    if (r.vacant) return `        <span class="gu gu-vacant" style="${pos(room)}"></span>`;
    return `        <span class="gu" style="${pos(room)};--c:${r.fam.color};--t:${r.fam.tint}"></span>`;
  }).filter(Boolean).join('\n');
  // Each aisle is drawn as a band with a dashed line marching along its
  // middle, the way the first design drew the route.
  const aisles = CORRIDOR.map((c) => {
    const r = place(c);
    const lengthways = r.w >= r.h;
    const ant = lengthways
      ? `left:${px(r.x + 4)};top:${py(r.y + r.h / 2 - 1)};width:${px(r.w - 8)}`
      : `left:${px(r.x + r.w / 2 - 1)};top:${py(r.y + 4)};height:${py(r.h - 8)}`;
    return `        <span class="cor" style="${pos(c)}"></span>\n        <span class="ant ant-${lengthways ? 'h' : 'v'}" style="${ant}"></span>`;
  }).join('\n');
  return `<a class="guide-link" href="${rel}map.html" aria-label="Open the market map: every door around one horseshoe corridor">
      <span class="map-guide" style="aspect-ratio:${PLAN_W}/${PLAN_H}">
        <span class="map-void" style="${pos(VOID_BLOCK)}"></span>
${aisles}
${blocks}
      </span>
    </a>`;
}
function mapHtml({ rel = '', hrefFor = null, mini = false, highlight = [] } = {}) {
  const hi = new Set(highlight);
  const byUnit = Object.fromEntries(units.map((u) => [u.unit, u]));
  const px = (v) => (v / PLAN_W * 100).toFixed(2) + '%';
  const py = (v) => (v / PLAN_H * 100).toFixed(2) + '%';
  const pos = (r0) => { const r = place(r0); return `left:${px(r.x)};top:${py(r.y)};width:${px(r.w)};height:${py(r.h)}`; };
  // The rooms are not all the same size, so the name is sized to its room.
  const nm = (r0) => { const w = place(r0).w; return `;--nm:${w < 56 ? 1.15 : w < 90 ? 1.3 : 1.45}cqw`; };

  const boxes = ROOMS.map((room) => {
    if (room.facility) {
      return `      <div class="mu mu-fac" style="${pos(room)}" aria-hidden="true"><span class="code">${esc(room.facility)}</span></div>`;
    }
    const r = byUnit[room.unit];
    if (!r) return '';
    const cls = hi.has(room.unit) ? ' mu-hi' : '';
    if (r.vacant) {
      const inner = `<span class="code">${esc(room.label)}</span> <span class="nm">To let</span>`;
      // Where the map is a set of links, an empty unit is one too: it opens
      // the contact form with the unit and the topic already filled in.
      if (hrefFor) return `      <a class="mu mu-vacant${cls}" href="${enquire('unit', room.label, rel)}" style="${pos(room)}${nm(room)}" aria-label="Unit ${esc(room.label)}, to let: ask Walthams about renting it">${inner}</a>`;
      return `      <div class="mu mu-vacant${cls}" style="${pos(room)}${nm(room)}">${inner}</div>`;
    }
    const style = `${pos(room)}${nm(room)};--c:${r.fam.color};--t:${r.fam.tint}`;
    const inner = `<span class="code">${esc(room.label)}</span> <span class="nm">${esc(r.name)}</span>`;
    if (hrefFor) return `      <a class="mu${cls}" href="${hrefFor(r)}" style="${style}" aria-label="${esc(r.name)}, unit ${esc(room.label)}">${inner}</a>`;
    return `      <div class="mu${cls}" style="${style}">${inner}</div>`;
  }).filter(Boolean).join('\n');

  const shell = `      <div class="map-void" aria-hidden="true" style="${pos(VOID_BLOCK)}"></div>`;
  const label = mini
    ? 'The market floorplan at a glance'
    : 'Floorplan of the market, turned so the open side is at the bottom. Units 2 to 12 run up the left, the street frontage 23 to 30 runs across the top, and the Antique City units face each other across the aisle down the right.';
  return `<div class="${mini ? 'map-mini' : 'map-scroll'}">
    <div class="map" role="group" aria-label="${label}" style="aspect-ratio:${PLAN_W}/${PLAN_H}">
${shell}
${boxes}
    </div>
  </div>`;
}

// ---------- shop cards ------------------------------------------------------
function shopCard(r, rel, { withData = false } = {}) {
  const text = withData ? ` data-card data-fam="${r.fam.key}" data-unit-order="${shops.indexOf(r)}" data-name="${esc(r.name.toLowerCase())}" data-photo="${r.image ? 1 : 0}" data-text="${esc((r.name + ' ' + r.category + ' ' + r.about + ' ' + r.label + ' ' + r.unit).toLowerCase())}"` : '';
  const photo = r.image ? `<span class="photo"><img src="${rel}${esc(r.image.src)}" alt="${esc(r.image.alt)}" width="${r.image.w}" height="${r.image.h}" loading="lazy" data-sizes="(max-width: 600px) 92vw, (max-width: 900px) 46vw, 340px"></span>` : `<span class="stripe" aria-hidden="true"></span>`;
  return `<a href="${rel}${r.href}" class="shop-card tilt" style="--c:${r.fam.color}"${text}>
            ${photo}
            <span class="body">
              <span class="row">${unitBadge(r.label)} ${catPill(r)}</span>
              <span class="nm">${esc(r.name)}</span>
              <span class="ab">${r.about ? esc(r.about) : 'A fuller listing for this shop is on its way.'}</span>
              ${r.hoursNice ? `<span class="hr">${esc(r.hoursNice)}</span>` : ''}
              <span class="go">Step inside &rarr;</span>
            </span>
          </a>`;
}
const vacancyLine = (rel) => {
  const by = {};
  for (const v of vacant) (by[v.side] = by[v.side] || []).push(v.label);
  const parts = Object.entries(by).map(([s, us]) => `${us.length} in ${esc(s)} (${us.map((u) => `<strong>${esc(u)}</strong>`).join(', ')})`).join(' and ');
  return `${vacant.length} units are currently available to let: ${parts}. <a href="${rel}join.html" style="font-weight:700">Enquire about taking one on</a>.`;
};

// The announcement that Walthams have taken the market on. Shown on the home
// page and in full on What's On.
function pressRelease(rel, h = 'h3') {
  return `<article class="paper" aria-label="Press release: Walthams take on Wood Street Indoor Market">
        <span class="paper-stamp" aria-hidden="true">Press release</span>
        <header class="paper-mast">
          <p class="paper-kicker">Walthamstow&rsquo;s indoor market since 1955</p>
          <p class="paper-name">Wood Street Market News</p>
          <div class="paper-line"><span>No. 1</span> <span>Walthamstow, E17 &middot; September 2026</span> <span>Free</span></div>
        </header>
        <${h} class="paper-head">Walthams take on Wood Street Indoor Market</${h}>
        <p class="paper-deck">The letting agent for this corner of Walthamstow is now running the market. Same corridor, same shops, and a lot more to come.</p>
        <p class="paper-by">From Walthams, the market&rsquo;s new managers</p>
        <div class="paper-cols">
          <p>Wood Street Indoor Market has a new team behind it. Walthams, the letting agent for this part of E17, have taken over the running of the market and are now looking after the building, the units and the traders inside them.</p>
          <p>For anyone walking through the door, nothing changes. The corridor is the same corridor, the shops are the same shops, and it all opens Tuesday to Saturday just as it always has.</p>
          <p>What changes is what comes next. There are empty units to fill, a frontage that deserves some attention, and a market that has been quietly brilliant for more than seventy years without ever making much noise about it. That last part is about to change.</p>
          <p>Stay tuned. Fairs, late openings and new arrivals will be announced here first, and on the market&rsquo;s Instagram and Facebook pages. If you have ever fancied a shop of your own, this is a very good moment to get in touch. And if you already trade here, come and say hello. We are in the building most weeks.</p>
        </div>
        <footer class="paper-foot">
          <div class="paper-sig">
            <img src="${rel}brand/walthams-logo.svg" alt="Walthams" width="120" height="19">
            <span><a href="${SITE.tel}">${SITE.phone}</a> &middot; <a href="mailto:${SITE.email}">${SITE.email}</a></span>
          </div>
          <div style="display:flex;gap:10px;flex-wrap:wrap">
            <a href="${enquire('unit', '', rel)}" class="btn btn-red btn-sm">Ask about a unit</a>
            <a href="${SITE.ig}" target="_blank" rel="noopener" class="btn btn-cream btn-sm">Follow on Instagram</a>
          </div>
        </footer>
      </article>`;
}

// The diary. One entry per event, newest first. Every detail here is taken
// from the organiser's own listing (linked as source) and nothing is added to
// it. Take an entry out, or move it under "Past", once it has happened. Its
// late opening lives in SITE.exceptions, so remove that too.
const EVENTS = [
  {
    id: 'lates',
    title: 'Wood Street Indoor Market Lates: launch party',
    day: 'Thursday 10 December 2026', when: '5pm to 8pm',
    start: '2026-12-10T17:00:00+00:00', end: '2026-12-10T20:00:00+00:00',
    price: 'Free event',
    deck: 'The market stays open into the evening for the first Market Lates, with DJs, food, drinks and offers in the shops.',
    // Shop offers as the organiser lists them. Offers quoted with a pound
    // amount are left to the organiser's page, since the build refuses
    // prices on this site.
    offers: [
      ['M29/30', 'a live DJ set'],
      ['M2', 'jerk chicken, roast corn, fritters and sugar cane juices'],
      ['A16', 'mince pies and chocolate'],
      ['M34/35', '25% off'],
      ['M28', 'half-price caricatures'],
      ['A10', 'a free 15-minute osteopathy consultation'],
      ['A1', '10% off'],
      ['M23/24', '10% off'],
      ['M5', 'guess how many candy canes are in the jar to win it'],
    ],
    by: 'Wood Street Indoor Market and the We Are Wood Street business forum, supported by Waltham Forest Council',
    source: 'https://whatsonwalthamstow.co.uk/events/wood-street-indoor-market-lates-launch-party/',
    sourceName: 'What&rsquo;s On Walthamstow',
  },
];

function eventCard(ev, rel, h = 'h3', full = true) {
  const shop = (key) => units.find((u) => u.unit === key && !u.vacant);
  const offers = ev.offers.map(([k, what]) => { const s = shop(k); return s ? `<li><a href="${rel}${s.href}">${esc(s.name)}</a>: ${esc(what)}</li>` : ''; }).join('');
  return `<article id="${ev.id}" class="card" style="padding:28px;scroll-margin-top:90px">
        <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:14px">
          <span class="stamp">${esc(ev.day)}</span>
          <span style="font-family:'Archivo Narrow',sans-serif;font-weight:700;font-size:15px;letter-spacing:.06em;text-transform:uppercase">${esc(ev.when)} &middot; ${esc(ev.price)}</span>
        </div>
        <${h} class="${h === 'h2' ? 'h2' : 'h3'}" style="margin:0 0 10px">${esc(ev.title)}</${h}>
        <p style="font-size:17px;line-height:1.6;color:#3E362B;max-width:62ch;margin:0 0 14px">${esc(ev.deck)}</p>
${full ? `        <p style="font-size:15.5px;line-height:1.65;color:#3E362B;margin:0 0 8px"><strong>Drinks</strong> from Pixies Bar, including mulled wine. <strong>Afterparty</strong> until 11pm at Pixies Bar next door in The Georgian Village.</p>
        <p style="font-size:15.5px;line-height:1.65;color:#3E362B;margin:14px 0 6px"><strong>In the shops on the night</strong></p>
        <ul style="font-size:15.5px;line-height:1.7;color:#3E362B;margin:0 0 14px;padding-left:20px">${offers}</ul>
        <p style="font-size:14.5px;line-height:1.6;color:#5C5142;margin:0 0 6px">Organised by ${esc(ev.by)}. More offers, and the full details, on <a href="${ev.source}" target="_blank" rel="noopener">${ev.sourceName}</a>.</p>
        <p style="font-size:14.5px;line-height:1.6;color:#5C5142;margin:0 0 18px"><strong>Lates are coming back every month</strong>, on the first Thursday of the month from February 2027.</p>
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <a href="${ev.source}" target="_blank" rel="noopener" class="btn btn-red btn-sm">See the organiser&rsquo;s listing</a>
          <a href="${rel}visit.html" class="btn btn-cream btn-sm">How to get here</a>
        </div>` : `        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <a href="${rel}whats-on.html#${ev.id}" class="btn btn-red btn-sm">What&rsquo;s on the night &rarr;</a>
          <a href="${ev.source}" target="_blank" rel="noopener" class="btn btn-cream btn-sm">Organiser&rsquo;s listing</a>
        </div>`}
      </article>`;
}
const eventsLd = () => EVENTS.map((ev) => `<script type="application/ld+json">${jsonld({
  '@context': 'https://schema.org', '@type': 'Event', name: ev.title,
  description: ev.deck, startDate: ev.start, endDate: ev.end, isAccessibleForFree: true,
  eventStatus: 'https://schema.org/EventScheduled', eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
  location: { '@type': 'Place', name: SITE.name, address: { '@type': 'PostalAddress', streetAddress: '98-100 Wood Street', addressLocality: 'Walthamstow, London', postalCode: 'E17 3HX', addressCountry: 'GB' } },
  organizer: { '@type': 'Organization', name: SITE.name, url: SITE.url },
  url: `${SITE.url}whats-on.html#${ev.id}`,
})}</script>
`).join('');

const statusLine = (extra = '') => `<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <span class="status-dot" data-open-dot aria-hidden="true"></span>
          <span data-open-detail style="font-family:'Archivo Narrow',sans-serif;font-weight:700;font-size:13.5px;letter-spacing:.06em;text-transform:uppercase">Open ${SITE.hoursShort}</span>${extra}
        </div>`;

// ---------- pages -----------------------------------------------------------
const out = {};

// Home
{
  out['index.html'] = page({
    file: 'index.html', active: '',
    title: `Wood Street Indoor Market | ${MARKET_SHOPS} little shops in Walthamstow, E17`,
    desc: `An independent indoor market of ${MARKET_SHOPS} small shops around one horseshoe corridor in Walthamstow E17, two minutes from Wood Street station. Open Tuesday to Saturday.`,
    extraHead: `<script type="application/ld+json">${jsonld({
      '@context': 'https://schema.org', '@type': 'ShoppingCenter', name: SITE.name,
      description: `Independent indoor market of ${MARKET_SHOPS} small shops arranged around one horseshoe corridor in Walthamstow, east London. Trading since 1955.`,
      address: { '@type': 'PostalAddress', streetAddress: '98 & 102 Wood Street', addressLocality: 'Walthamstow, London', postalCode: 'E17 3HX', addressCountry: 'GB' },
      telephone: '+44 20 8509 0444', email: SITE.email, url: SITE.url, sameAs: [SITE.fb, SITE.ig, SITE.x],
      openingHoursSpecification: [{ '@type': 'OpeningHoursSpecification', dayOfWeek: SITE.hours.days.map((d) => DAY_NAMES[d]), opens: SITE.hours.open, closes: SITE.hours.close }],
      ...(EXCEPTIONS.length ? { specialOpeningHoursSpecification: EXCEPTIONS.map((e) => ({ '@type': 'OpeningHoursSpecification', validFrom: e.date, validThrough: e.date, opens: e.closed ? '00:00' : e.open, closes: e.closed ? '00:00' : e.close })) } : {}),
    })}</script>
`,
    body: `
  <section style="padding:52px 24px 64px">
    <div class="wrap two two-top hero" style="gap:48px">
      <div>
        <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center">
          <span class="stamp" style="transform:rotate(-3deg)">EST. 1955</span>
          <span class="tag" style="transform:rotate(1.5deg)">WALTHAMSTOW &middot; E17</span>
          <span class="tag tag-teal" style="transform:rotate(-1deg)">TUESDAY TO SATURDAY</span>
        </div>
        <h1 style="font-size:clamp(38px,5.2vw,62px);line-height:1.04;margin:20px 0 16px">${shopCountWords} little shops. Hundreds of things you weren&rsquo;t looking for.</h1>
        <p style="font-size:17.5px;line-height:1.6;color:#5C5142;max-width:56ch;margin:0 0 26px">An indoor market bent round one horseshoe corridor just off Wood Street. ${MARKET_SHOPS} small independent shops, side by side under one roof, and a different set of finds every time you walk it.</p>
        <div style="display:flex;gap:14px;flex-wrap:wrap">
          <a href="shops.html" class="btn btn-red">Explore the Shops</a>
          <a href="visit.html" class="btn btn-cream">Plan Your Visit</a>
        </div>
        <div style="margin-top:26px">${statusLine(`
          <span class="muted">&middot;</span>
          <span style="font-size:14px;color:#5C5142">Two minutes from Wood Street station</span>`)}</div>
      </div>
      <div style="position:relative;max-width:430px;justify-self:center;width:100%">
        <div aria-hidden="true" style="position:absolute;left:18px;top:18px;right:-14px;bottom:-14px;background:#DCA528;border:2px solid #29231C;border-radius:14px"></div>
        <div class="photo-frame" style="position:relative">
          <img src="uploads/market-frontage.jpg" alt="The painted frontage of 98 Wood Street Indoor Market, red with blue and green window frames and the market name above the door" width="800" height="1067" fetchpriority="high" style="width:100%;height:auto" data-sizes="(max-width: 520px) 92vw, 430px">
        </div>
        <span style="position:absolute;top:-16px;right:14px;background:#BF3B26;color:#FBF3E2;border:2px solid #29231C;border-radius:999px;padding:7px 14px;font-family:'Archivo Narrow',sans-serif;font-weight:700;font-size:12.5px;letter-spacing:.08em;transform:rotate(3deg);box-shadow:2px 2px 0 #29231C">FIND US ON WOOD STREET</span>
      </div>
    </div>
  </section>

  <section class="sec sec-alt">
    <div class="wrap">
      ${eyebrow('Start somewhere')}
      <h2 class="h2">What are you after?</h2>
      <p class="lede" style="margin-bottom:30px">${usedFamilies.length} trades, ${MARKET_SHOPS} shops, one corridor. Pick a thread and pull.</p>
      <div class="grid grid-cats" style="--n:${usedFamilies.length}">
${usedFamilies.map((f) => `        <a href="shops.html#cat=${f.key}" class="cat-card tilt">
          <span class="nm"><span class="sw" aria-hidden="true" style="background:${f.color}"></span>${esc(f.label).replace(/ (&amp;|and) /, ' <br>$1 ')}</span>
          <span class="ct">${famCount(f)} ${famCount(f) === 1 ? 'shop' : 'shops'}</span>
        </a>`).join('\n')}
      </div>
    </div>
  </section>

  <section id="shops" class="sec">
    <div class="wrap">
      <div class="sec-head" style="margin-bottom:6px">
        <div>
          ${eyebrow('Meet the traders')}
          <h2 class="h2">The people behind the counters</h2>
        </div>
        <a href="shops.html" class="more">Explore the shops &rarr;</a>
      </div>
      <p class="lede" style="font-size:16.5px;line-height:1.65">Small units packed around one indoor block: a run along the back wall, a row down the side, and two rows facing each other across the front aisle. Every shop is independent and run by the person behind the counter, so most keep their own days and hours inside the market&rsquo;s opening times. Ring ahead if you are making the trip for one in particular.</p>
      <div class="grid grid-cards" style="margin-top:30px">
${featured.map((r) => '        ' + shopCard(r, '')).join('\n')}
      </div>
      <p style="font-size:14.5px;line-height:1.6;color:#5C5142;max-width:62ch;margin:30px auto 0;text-align:center">${vacancyLine('')}</p>
    </div>
  </section>

  <section id="map" class="sec sec-alt">
    <div class="wrap">
      <div class="sec-head" style="margin-bottom:6px">
        <div>
          ${eyebrow('Find your way round')}
          <h2 class="h2">The market map</h2>
        </div>
        <a href="map.html" class="more">Open the full map page &rarr;</a>
      </div>
      <div class="two two-top" style="gap:48px">
        <div>
          <p style="font-size:16.5px;line-height:1.65;color:#5C5142;max-width:52ch;margin:0 0 22px">The market bends round a single horseshoe corridor: in one door, round the loop, out wherever you end up. The Market Side units run along the back wall and down one side, numbered ${RANGE_M}. The Antique City units face each other across the aisle at the front, ${RANGE_A}.</p>
          ${legend()}
          <a href="map.html" class="btn btn-cream" style="margin-top:26px">Open the market map &rarr;</a>
        </div>
        <div>
          ${mapGuide('')}
          <p class="note">Every unit, drawn from the market&rsquo;s own floorplan. The dashes are the walking route.</p>
        </div>
      </div>
    </div>
  </section>

  <section id="news" class="sec">
    <div class="wrap">
      <div class="sec-head">
        <div>
          ${eyebrow('What&rsquo;s on')}
          <h2 class="h2">What&rsquo;s on at the market</h2>
        </div>
        <a href="whats-on.html" class="more">All the news and the diary &rarr;</a>
      </div>
${EVENTS.length ? `      <p class="lede" style="margin-bottom:22px">Next in the diary:</p>
      <div style="margin-bottom:40px">
      ${EVENTS.map((ev) => eventCard(ev, '', 'h3', false)).join('\n')}
      </div>
` : ''}      <p class="lede" style="margin-bottom:34px">And some news. The market is under new management, and there is more to come.</p>
      ${pressRelease('')}
    </div>
  </section>

  <section class="sec sec-alt">
    <div class="wrap two" style="gap:48px">
      <div style="position:relative;max-width:380px;width:100%;justify-self:center">
        <div class="photo-arch">
          <img src="uploads/market-entrance.jpg" alt="The Wood Street Market entrance, a red shopfront with a clock above the hand-painted market sign and bunting across the doorway" width="452" height="679" loading="lazy" style="width:100%;height:auto">
        </div>
        <span class="stamp" style="position:absolute;bottom:18px;right:-12px;transform:rotate(-4deg);font-size:12px;padding:6px 13px">SINCE 1955</span>
      </div>
      <div>
        ${eyebrow('Our story')}
        <h2 class="h2" style="margin-bottom:14px">From picture palace to market hall</h2>
        <p style="font-size:16.5px;line-height:1.65;color:#5C5142;max-width:56ch;margin:0 0 14px">Before the stalls came the screen. The building was a cinema from 1912 to 1955, known at different times as the Picture Palace, the Crown and the Rio. It was reached down a long passage from Wood Street, and that passage is the corridor you walk today.</p>
        <p style="font-size:16.5px;line-height:1.65;color:#5C5142;max-width:56ch;margin:0 0 26px">The market moved in the year the projector stopped. Since then, ${MARKET_SHOPS} small shops still trade side by side while Wood Street changes around them. The faces turn over; the horseshoe holds.</p>
        <a href="story.html" class="btn btn-cream">Read our story &rarr;</a>
      </div>
    </div>
  </section>

  <section class="sec">
    <div class="wrap">
      <div class="sec-head">
        <div>
          ${eyebrow('The practical bit')}
          <h2 class="h2">Plan your visit</h2>
        </div>
        <a href="visit.html" class="more">Everything you need to know &rarr;</a>
      </div>
      <div class="grid grid-3">
        <div class="card">
          <h3 class="card-label">Where</h3>
          <p style="font-size:16px;font-weight:600;color:#29231C">${SITE.address}<br>${SITE.town}</p>
          <a href="${SITE.directions}" target="_blank" rel="noopener" style="display:inline-block;margin-top:14px;font-weight:700;font-size:14.5px">Get directions</a>
        </div>
        <div class="card">
          <h3 class="card-label">When</h3>
          <div style="display:flex;justify-content:space-between;gap:12px;font-size:15px;padding:4px 0"><span>${openDaysText}</span><span style="font-weight:700">${SITE.hoursRange}</span></div>
          <div style="display:flex;justify-content:space-between;gap:12px;font-size:15px;padding:4px 0;color:#6E6147"><span>${SITE.closedShort}</span><span>Closed</span></div>
          <div style="margin-top:12px">${statusLine()}</div>
        </div>
        <div class="card">
          <h3 class="card-label">Getting here</h3>
          <p>Wood Street station is two minutes on foot, about 17 minutes from Liverpool Street on the Overground. The W16 bus stops right outside; the 123, 212, 230, 275 and W12 are a short walk.</p>
        </div>
      </div>
    </div>
  </section>

  <section class="sec" style="background:#DCA528;padding:56px 24px">
    <div class="wrap" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:28px">
      <div style="max-width:60ch">
        <h2 style="font-size:clamp(28px,3.6vw,40px);line-height:1.08;margin:0 0 10px">Got a shop in you?</h2>
        <p style="font-size:16.5px;line-height:1.6;margin:0 0 16px;color:#4A3C14">${vacant.length} units are looking for their next keeper. Small spaces, straightforward terms, and a ready-made Saturday crowd.</p>
        <div style="display:flex;gap:9px;flex-wrap:wrap">
${vacant.map((v) => `          ${unitBadge(v.label)}`).join('\n')}
        </div>
      </div>
      <a href="join.html" class="btn btn-ink">Join the market &rarr;</a>
    </div>
  </section>

  <section class="sec sec-alt">
    <div class="wrap">
      <div class="sec-head">
        <div>
          ${eyebrow('@woodstreetindoormarket')}
          <h2 class="h2">Inside the market</h2>
        </div>
        <a href="${SITE.ig}" target="_blank" rel="noopener" class="btn btn-cream btn-sm">Follow along</a>
      </div>
      <div class="gallery">
        <div><img src="uploads/market-corridor.jpg" alt="Inside the market corridor, lined with leather bags, rugs and homeware" width="646" height="430" loading="lazy"></div>
        <div><img src="uploads/market-entrance.jpg" alt="The market entrance on Wood Street with its clock and bunting" width="452" height="679" loading="lazy" style="object-position:center 30%"></div>
        <div><img src="uploads/market-left-side.jpg" alt="The Antique City aisle, a shopper flicking through record racks under bunting, with unit signs hanging down the corridor" width="1000" height="829" loading="lazy"></div>
      </div>
    </div>
  </section>

  <section id="news-signup" class="sec" style="background:#7C2A1D;color:#F3E7CE">
    <div class="wrap two" style="gap:44px">
      <div>
        ${eyebrow('Straight to your inbox', true)}
        <h2 class="h2" style="color:#F8F1E1">News from inside the market</h2>
        <p style="font-size:16.5px;line-height:1.65;color:#E3CDB4;max-width:50ch;margin:0">New traders, fair dates, late openings. Walthams send it out from the market, and unsubscribing takes one click.</p>
      </div>
      <div>
${signupForm('')}
      </div>
    </div>
  </section>
`,
  });
}

// The Shops
{
  out['shops.html'] = page({
    file: 'shops.html', active: 'shops',
    title: 'The Shops | Wood Street Indoor Market',
    desc: `${MARKET_SHOPS} independent shops across two sides of one corridor in Walthamstow E17. Search by name, trade or unit number, or browse the lot.`,
    body: `
  <section class="page-head">
    <div class="wrap">
      ${eyebrow('The directory')}
      <h1 class="h1">The Shops</h1>
      <p class="lede" style="max-width:64ch">${MARKET_SHOPS} independents under one roof, Tuesday to Saturday. Every shop is run by the person behind the counter, so most keep their own days and hours inside the market&rsquo;s opening times. Ring ahead if you are making the trip for one in particular.</p>
    </div>
  </section>

  <section style="padding:12px 24px 40px">
    <div class="wrap">
      <p style="font-size:14.5px;line-height:1.6;color:#5C5142;max-width:62ch;margin:0 auto;text-align:center">${vacancyLine('')}</p>
    </div>
  </section>

  <section id="all" class="sec sec-alt" data-shops>
    <div class="wrap">
      ${eyebrow('Every shop')}
      <h2 class="h2">Search the market</h2>
      <p class="lede" style="margin-bottom:26px">Try a shop name, a trade or a unit number. Or pick a trade and browse.</p>
      <div class="filters">
        <label style="display:block">
          <span class="label">Search the market</span>
          <input type="search" class="field" data-search placeholder="Try &lsquo;vinyl&rsquo;, &lsquo;jewellery&rsquo;, &lsquo;toys&rsquo;, &lsquo;A16&rsquo;" aria-label="Search shops">
        </label>
        <div class="chips">
${usedFamilies.map((f) => `          <button type="button" class="chip" data-cat="${f.key}" aria-pressed="false"><span class="dot" aria-hidden="true" style="background:${f.color}"></span>${esc(f.label)} <span style="opacity:.6">${famCount(f)}</span></button>`).join('\n')}
          <button type="button" class="linkbtn" data-clear>Clear all</button>
        </div>
      </div>
      <div class="sortbar">
        <p class="results" aria-live="polite" data-count>Showing ${shops.length} shops</p>
        <label>Sort by <select class="field" data-sort>
          <option value="unit">Unit number</option>
          <option value="name">Name, A to Z</option>
          <option value="photo">Shops with photos first</option>
        </select></label>
      </div>
      <div class="grid grid-cards" data-grid>
${shops.map((r) => '        ' + shopCard(r, '', { withData: true })).join('\n')}
      </div>
      <div class="empty" data-empty hidden>
        <p class="big">Nothing under that name, yet.</p>
        <p>The corridor is full of things that don&rsquo;t match their labels. Clear the search and browse the loop, or ask any trader when you visit.</p>
        <button type="button" class="btn btn-cream btn-sm" data-clear>Clear everything</button>
        <p style="font-size:14px;color:#6E6147;margin:20px 0 0">Reckon the market needs it? <a href="join.html" style="font-weight:700">Open the shop yourself &rarr;</a></p>
      </div>
    </div>
  </section>
`,
  });
}

// One page per shop
for (const r of shops) {
  const side = bySide(r.side).filter((u) => !u.vacant);
  const idx = side.findIndex((u) => u.unit === r.unit);
  const neighbours = [];
  if (idx > 0) neighbours.push(side[idx - 1]);
  if (idx < side.length - 1) neighbours.push(side[idx + 1]);
  const kin = shops.find((s) => s.unit !== r.unit && s.fam.key === r.fam.key && r.fam.key && !neighbours.includes(s));
  if (kin) neighbours.push(kin);
  const rel = '../';
  const contacts = contactLinks(r, '');
  // With a photo, the column opens with it. Without one, a single line says
  // so, and the practical details move up rather than sitting under an empty
  // frame.
  const photo = r.image
    ? `<h2 style="font-size:26px;margin:0 0 16px">A look inside</h2>
        <div class="photo-real" style="transform:rotate(-.5deg)"><img src="${rel}${esc(r.image.src)}" alt="${esc(r.image.alt)}" width="${r.image.w}" height="${r.image.h}" data-sizes="(max-width: 760px) 92vw, 540px"></div>
        <h2 style="font-size:26px;margin:36px 0 12px">Finding them</h2>`
    : `<!-- photo: add uploads/shops/shop-${r.slug}.jpg, set "image" for unit ${r.unit} in data/shops.json, rebuild -->
        <p class="no-photo">No photo of this shop yet.</p>
        <h2 style="font-size:26px;margin:0 0 12px">Finding them</h2>`;
  const ld = {
    '@context': 'https://schema.org', '@type': 'Store', name: r.name, url: SITE.url + r.href,
    address: { '@type': 'PostalAddress', streetAddress: `${SIDES[r.side].addr}, unit ${r.label}`, addressLocality: 'Walthamstow, London', postalCode: 'E17 3HX', addressCountry: 'GB' },
    containedInPlace: { '@type': 'ShoppingCenter', name: SITE.name, url: SITE.url },
  };
  if (r.about) ld.description = r.about;
  if (r.phones.length) ld.telephone = '+44 ' + r.phones[0].slice(1);
  if (r.links.website) ld.sameAs = [r.links.website, r.links.instagram].filter(Boolean);
  else if (r.links.instagram) ld.sameAs = [r.links.instagram];
  if (r.image) ld.image = SITE.url + r.image.src;

  out[r.href] = page({
    file: r.href, active: 'shops', rel,
    title: `${r.name} | Wood Street Indoor Market`,
    desc: r.about || `${r.name}, unit ${r.label} at Wood Street Indoor Market, Walthamstow E17.`,
    ogImage: r.image ? r.image.src : 'uploads/market-frontage.jpg',
    extraHead: `<script type="application/ld+json">${jsonld(ld)}</script>\n`,
    body: `
  <div style="background:${r.fam.tint};border-bottom:2px solid #29231C">
    <div class="wrap" style="padding:36px 24px 40px">
      <nav aria-label="Breadcrumb" class="crumbs">
        <a href="${rel}">Home</a><span class="sep" aria-hidden="true">/</span><a href="${rel}shops.html">The Shops</a><span class="sep" aria-hidden="true">/</span><span style="font-weight:700">${esc(r.name)}</span>
      </nav>
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:14px">
        ${unitBadge(r.label)}
        <span class="cat" style="background:#FBF5E7">${esc(r.side)} &middot; ${esc(SIDES[r.side].addr)}</span>
        ${r.category ? `<span class="cat" style="background:#FBF5E7">${esc(r.category)}</span>` : ''}
      </div>
      <h1 style="font-size:clamp(34px,4.6vw,54px);line-height:1.05;margin:0 0 12px">${esc(r.name)}</h1>
      ${r.about ? `<p style="font-size:18px;line-height:1.55;color:#3E362B;max-width:60ch;margin:0">${esc(r.about)}</p>` : `<p style="font-size:18px;line-height:1.55;color:#5C5142;max-width:60ch;margin:0;font-style:italic">A fuller listing for this shop is on its way. Come and see for yourself in the meantime.</p>`}
    </div>
  </div>
  <section style="padding:56px 24px 72px">
    <div class="wrap two two-top">
      <div style="min-width:0">
        ${photo}
        <p style="font-size:16.5px;line-height:1.7;margin:0 0 18px">${esc(r.name)} is unit ${esc(r.label)} in ${esc(r.side)}, ${esc(SIDES[r.side].addr)}, on ${SIDES[r.side].where}. Follow the loop round from the Wood Street entrance and you will pass it.</p>
        <div style="display:flex;gap:12px;flex-wrap:wrap">
          <a href="${rel}map.html#unit-${r.slug}" class="btn btn-cream btn-sm">See it on the map</a>
        </div>
      </div>
      <aside style="display:grid;gap:18px;align-content:start">
        <div class="card">
          <h2 class="card-label">The practical bit</h2>
          <div style="display:grid;gap:12px;font-size:14.5px;line-height:1.55">
            <div><span style="display:block;font-weight:700;font-size:13px;margin-bottom:2px">Open</span>${r.hoursNice ? `${esc(r.hoursNice)} <span class="muted">(the market opens ${SITE.hoursShort}; shop hours can differ)</span>` : `Usually Tuesday to Saturday, 10am to 5pm <span class="muted">(the hours most shops here keep; this shop has not confirmed its own. Ring Walthams on <a href="${SITE.tel}">${SITE.phone}</a> before a special trip.)</span>`}</div>
            <div><span style="display:block;font-weight:700;font-size:13px;margin-bottom:2px">Find them</span>Unit ${esc(r.label)}, ${esc(r.side)}, ${esc(SIDES[r.side].addr)}</div>
            ${contacts.length ? `<div><span style="display:block;font-weight:700;font-size:13px;margin-bottom:2px">Get in touch</span><span style="display:flex;gap:14px;flex-wrap:wrap;font-weight:700">${contacts.join('')}</span></div>` : `<div><span style="display:block;font-weight:700;font-size:13px;margin-bottom:2px">Get in touch</span><span class="muted">No direct contact details published yet.</span> <a href="${enquire('message', r.label, rel)}" style="font-weight:700">Send them a message through Walthams</a></div>`}
          </div>
        </div>
        <div class="card">
          <h2 class="card-label">On the corridor</h2>
          ${mapHtml({ mini: true, highlight: [r.unit] })}
          <a href="${rel}map.html#unit-${r.slug}" style="display:inline-block;margin-top:14px;font-weight:700;font-size:14.5px">Open the market map &rarr;</a>
        </div>
        ${neighbours.length ? `<div class="card">
          <h2 class="card-label">Good neighbours</h2>
          <div style="display:grid;gap:9px">
${neighbours.map((n) => `            <a href="${rel}${n.href}" class="row-card">${unitBadge(n.label)} <span class="nm">${esc(n.name)}</span> <span class="ar" aria-hidden="true">&rarr;</span></a>`).join('\n')}
          </div>
        </div>` : ''}
        <a href="${rel}visit.html" class="btn btn-red" style="text-align:center">Plan your visit &rarr;</a>
      </aside>
    </div>
  </section>
`,
  });
}

// Map
{
  const list = (s) => bySide(s).map((u) => u.vacant
    ? `        <li id="unit-${u.slug}" class="is-vacant"><span class="sw" aria-hidden="true"></span> ${unitBadge(u.label)} <span class="tolet">To let</span> <a href="${enquire('unit', u.label)}" class="ask" aria-label="Ask about renting unit ${esc(u.label)}">Enquire</a></li>`
    : `        <li id="unit-${u.slug}"><span class="sw" aria-hidden="true" style="background:${u.fam.color}"></span> ${unitBadge(u.label)} <a href="${u.href}">${esc(u.name)}</a></li>`).join('\n');
  out['map.html'] = page({
    file: 'map.html', active: 'map',
    title: 'The Market Map | Wood Street Indoor Market',
    desc: 'Every unit at Wood Street Indoor Market on one map: a U-shaped corridor with Market Side along the outer wall and Antique City on the inner block.',
    body: `
  <section class="page-head">
    <div class="wrap">
      ${eyebrow('Find your way round')}
      <h1 class="h1">The Market Map</h1>
      <p class="lede" style="max-width:70ch">Drawn from the market&rsquo;s own floorplan. The Market Side units run along the back wall and down the right-hand side, numbered ${RANGE_M}. The Antique City units face each other across the aisle at the front, numbered ${RANGE_A}. It is a visitor guide rather than an architectural drawing, so treat the shapes as approximate. Tap a shop to open its page, or an empty unit to ask about renting it.</p>
    </div>
  </section>
  <section style="padding:16px 24px 56px">
    <div class="wrap">
      <div class="map-card">
        <div class="head">
          <h2>The floorplan</h2>
          <span>Market Side, units ${RANGE_M} &middot; Antique City, units ${RANGE_A}</span>
        </div>
        <p class="map-swipe">Swipe the plan sideways, or jump to the <a href="#list">list of every unit</a>.</p>
        ${mapHtml({ hrefFor: (r) => r.href })}
      </div>
      ${legend()}
    </div>
  </section>
  <section id="list" class="sec sec-alt">
    <div class="wrap">
      ${eyebrow('The same thing as a list')}
      <h2 class="h2">Every unit, as a list</h2>
      <p class="lede" style="margin-bottom:30px">Each side is listed in unit-number order. ${vacancyLine('')}</p>
      <div class="two two-top" style="gap:36px">
        <div>
          <h3 style="font-size:24px;margin:0 0 4px">Market Side</h3>
          <p style="font-family:'Archivo Narrow',sans-serif;font-weight:700;font-size:12.5px;letter-spacing:.14em;text-transform:uppercase;color:#7C2A1D;margin:0 0 16px">Outer wall &middot; 102 Wood Street</p>
          <ul class="unit-list unit-rows">
${list('Market Side')}
          </ul>
        </div>
        <div>
          <h3 style="font-size:24px;margin:0 0 4px">Antique City</h3>
          <p style="font-family:'Archivo Narrow',sans-serif;font-weight:700;font-size:12.5px;letter-spacing:.14em;text-transform:uppercase;color:#7C2A1D;margin:0 0 16px">Inner block &middot; 98 Wood Street</p>
          <ul class="unit-list unit-rows">
${list('Antique City')}
          </ul>
        </div>
      </div>
    </div>
  </section>
`,
  });
}

// Visit
{
  const hoursRows = [1, 2, 3, 4, 5, 6, 0].map((d) => {
    const open = SITE.hours.days.includes(d);
    return `            <div data-day="${d}"${open ? '' : ' class="closed"'}><span>${DAY_NAMES[d]}</span><span>${open ? SITE.hoursRange : 'Closed'}</span></div>`;
  }).join('\n');
  const faqs = [
    ['Do all the shops open every day?', `The market opens ${SITE.hoursShort}, but individual traders set their own days and hours, and a few open Wednesday to Saturday or Saturday only. If you are making a special trip for one shop, check its page or ring ahead.`],
    ['Can I pay by card?', 'Most traders take cards. A few of the smaller units prefer cash, so it is worth carrying some.'],
    ['Is the market step free?', `Yes. The Wood Street entrance is level with the pavement, the Marlowe Road entrance has a ramp, and inside the market trades on one level around a single looping corridor. Some shop doorways are narrow. If you would like to check anything before you come, ring ${SITE.phone}.`],
    ['Are dogs welcome?', 'Well-behaved dogs on leads are welcome in the corridor. Individual shops set their own rules, so ask at the door.'],
    ['Is there parking?', 'Street parking around Wood Street is limited and mostly pay-and-display or permit. Coming by train, bus or bike is easier.'],
    ['I want to open a shop here. Who do I talk to?', `Walthams manage the market and handle every unit enquiry. Email ${SITE.email} or ring ${SITE.phone}, or start on the <a href="join.html">Join the Market</a> page.`],
  ];
  out['visit.html'] = page({
    file: 'visit.html', active: 'visit',
    title: 'Plan Your Visit | Wood Street Indoor Market',
    desc: 'Opening hours, directions, buses and trains, and what to expect inside Wood Street Indoor Market, Walthamstow E17.',
    body: `
  <section class="page-head" style="padding-bottom:28px">
    <div class="wrap-n">
      ${eyebrow('The practical bit')}
      <h1 class="h1" style="margin-bottom:14px">Plan Your Visit</h1>
      <div style="display:inline-flex;align-items:center;gap:10px;background:#FBF5E7;border:2px solid #29231C;border-radius:999px;padding:10px 18px;box-shadow:3px 3px 0 rgba(41,35,28,.85)">
        <span class="status-dot" data-open-dot aria-hidden="true" style="width:11px;height:11px"></span>
        <span data-open-detail style="font-family:'Archivo Narrow',sans-serif;font-weight:700;font-size:14px;letter-spacing:.06em;text-transform:uppercase">Open ${SITE.hoursShort}</span>
      </div>
    </div>
  </section>
  <section style="padding:16px 24px 8px">
    <div class="wrap-n grid" style="grid-template-columns:repeat(auto-fit,minmax(280px,1fr))">
      <div class="card">
        <h2 class="card-label">Where</h2>
        <p style="font-size:16.5px;font-weight:600;color:#29231C">${SITE.address}<br>${SITE.town}</p>
        <p style="margin-top:10px">Two doors onto Wood Street: 98 for Antique City and 102 for Market Side. Inside, it is all one corridor.</p>
        <a href="${SITE.directions}" target="_blank" rel="noopener" class="btn btn-red btn-sm" style="margin-top:14px">Get directions</a>
      </div>
      <div class="card">
        <h2 class="card-label">Opening hours</h2>
        <div class="hours">
${hoursRows}
        </div>
${EXCEPTIONS.length ? `        <div class="exceptions" style="margin-top:14px">
          <p style="font-weight:700;font-size:13px;margin:0 0 6px">Holiday and special hours</p>
${EXCEPTIONS.map((e) => { const d = new Date(e.date + 'T12:00:00Z'); return `          <div style="display:flex;justify-content:space-between;gap:12px;font-size:14px;padding:3px 0"><span>${DAY_NAMES[d.getUTCDay()]} ${d.getUTCDate()} ${d.toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' })}${e.note ? ` <span class="muted">(${esc(e.note)})</span>` : ''}</span><span style="font-weight:700">${e.closed ? 'Closed' : `${clock(e.open)} to ${clock(e.close)}`}</span></div>`; }).join('\n')}
        </div>
` : ''}        <p style="font-size:12.5px;margin-top:12px;color:#6E6147;line-height:1.55">Individual shops set their own days and hours. Check a shop&rsquo;s page before a special trip.</p>
      </div>
      <div class="card">
        <h2 class="card-label">Getting here</h2>
        <div style="display:grid;gap:12px;font-size:14.5px;line-height:1.6">
          <div><span style="display:block;font-weight:700;font-size:13px">By train</span>Wood Street station is a two-minute walk. Turn right out of the station and the market is on your left. Roughly 17 minutes from Liverpool Street on the Overground, 7 from Chingford. Walthamstow Central on the Victoria line is about a 15-minute walk.</div>
          <div><span style="display:block;font-weight:700;font-size:13px">By bus</span>The W16 stops right outside. The 123, 212, 230, 275 and W12 stop within a short walk.</div>
          <div><span style="display:block;font-weight:700;font-size:13px">By bike or car</span>Street parking is limited and mostly pay-and-display. The train really is easier.</div>
        </div>
      </div>
      <div class="card">
        <h2 class="card-label">Inside the market</h2>
        <div style="display:grid;gap:12px;font-size:14.5px;line-height:1.6">
          <p>The market trades on one level, around a single looping corridor. Some units are snug and browsing can be close quarters, but traders are quick to help reach or fetch things.</p>
          <p>Most traders take cards, though a few of the smaller units prefer cash, so it is worth carrying some.</p>
          <p>Well-behaved dogs on leads are welcome in the corridor. Individual shops set their own rules.</p>
          <p>For anything else, including access questions, ring <a href="${SITE.tel}" style="font-weight:700">${SITE.phone}</a> and we will talk your visit through.</p>
        </div>
      </div>
    </div>
  </section>
  <section style="padding:40px 24px 24px">
    <div class="wrap-n two" style="gap:36px">
      <div>
        <h2 class="h3" style="margin-bottom:10px">Know before you go</h2>
        <p style="font-size:15.5px;line-height:1.65;color:#5C5142;margin:0 0 18px">One corridor, three dozen doors, no wrong turns. If you are hunting something specific, check the map or the directory before you set out.</p>
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <a href="map.html" class="btn btn-cream btn-sm">Market map</a>
          <a href="shops.html" class="btn btn-cream btn-sm">The shops</a>
          <a href="whats-on.html" class="btn btn-cream btn-sm">What&rsquo;s on</a>
        </div>
      </div>
      <div>
        <a href="map.html" aria-label="Open the market map" style="display:block;text-decoration:none;color:inherit">
          ${mapHtml({ mini: true })}
        </a>
        <p class="note">The horseshoe at a glance. Tap for the full map.</p>
      </div>
    </div>
  </section>
  <section style="padding:32px 24px 80px">
    <div class="wrap-r">
      <h2 class="h3">Questions people ask</h2>
      <div class="faq">
${faqs.map(([q, a]) => `        <details>
          <summary>${q}</summary>
          <p>${a}</p>
        </details>`).join('\n')}
      </div>
    </div>
  </section>
`,
  });
}

// What's On
{
  out['whats-on.html'] = page({
    file: 'whats-on.html', active: 'whatson',
    title: "What’s On | Wood Street Indoor Market",
    desc: 'Fairs, late openings and market days at Wood Street Indoor Market, Walthamstow E17, as they are announced.',
    extraHead: eventsLd(),
    body: `
  <section class="page-head">
    <div class="wrap-n">
      ${eyebrow('Fairs, lates &amp; doings')}
      <h1 class="h1">What&rsquo;s On</h1>
      <p class="lede">The diary first, then the news. Record fairs, late openings, kilo sales and the market&rsquo;s birthday will all be listed here as they are fixed. Each listing will say whether it is free, whether it needs booking, and when it runs.</p>
    </div>
  </section>
  <section style="padding:12px 24px 48px">
    <div class="wrap-n">
      <h2 class="h3">The diary</h2>
${EVENTS.map((ev) => `      <div style="margin:18px 0 28px">\n      ${eventCard(ev, '', 'h3', true)}\n      </div>`).join('\n')}
      <div class="empty" style="padding:48px 28px">
        <p class="big">Nothing else in the diary just now.</p>
        <p>The shops themselves are the event, ${SITE.hoursShort}. When there is something to put in the diary it will appear here first, and on the market&rsquo;s social pages.</p>
        <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center">
          <a href="${SITE.ig}" target="_blank" rel="noopener" class="btn btn-cream btn-sm">Instagram</a>
          <a href="${SITE.fb}" target="_blank" rel="noopener" class="btn btn-cream btn-sm">Facebook</a>
          <a href="${SITE.x}" target="_blank" rel="noopener" class="btn btn-cream btn-sm">X</a>
        </div>
      </div>
    </div>
  </section>
  <section style="padding:0 24px 48px">
    <div class="wrap-n">
      ${pressRelease('', 'h2')}
    </div>
  </section>
  <section style="padding:0 24px 72px">
    <div class="wrap-n">
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:18px" class="card">
        <p style="font-size:16px;font-weight:600;max-width:52ch;color:#29231C">Running a fair, a launch or a late at the market? Walthams can help you set it up.</p>
        <a href="${enquire('events')}" class="btn btn-ink btn-sm">Tell us about an event &rarr;</a>
      </div>
    </div>
  </section>
`,
  });
}

// Our Story
{
  // Sources: Cinema Treasures (Crown Cinema, Wood Street); Waltham Forest
  // Council; the Mayor of London's Wood Street regeneration project page;
  // Gort Scott; the market's own history page; Time Out; Hidden London.
  const tl = [
    ['1873', 'A village gets a station', 'Wood Street was one of the four original settlements of Walthamstow, and it stayed a village on the edge of the forest long after the rest of the town had grown up. The railway arrived on 17 November 1873, with cheap workmen&rsquo;s fares into Liverpool Street, and the terraces followed. Within a generation Wood Street was a proper high street with its own shops, pubs and, before long, its own picture house.'],
    ['October 1912', 'The Wood Street Picture Palace opens', 'The Penny Picture Theatre Company opened its cinema here in October 1912. The auditorium sat behind the row of shops, running parallel to the street, and you reached it down a long narrow passage from Wood Street. Nine hundred people at a time sat on wooden benches on a single floor to watch the pictures. Wood Street was making films as well as showing them: the street had its own studios from 1914 until 1932, turning out silents and then talkies.'],
    ['1914 to 1950', 'The Crown', 'By 1914 the Picture Palace had become the Crown Picture Theatre, and the Crown it stayed, through a string of independent owners, for the next forty years. The benches gave way to proper cinema seats and the capacity settled at 650. It was the Crown Cinema by 1947, then the New Crown, and it showed its last film under that name on 8 July 1950.'],
    ['1953 to 1955', 'A short second run as the Rio', 'New management reopened the building in 1953 as the Rio Cinema. It lasted two years. The Rio closed in 1955, and with it Wood Street&rsquo;s forty-odd years as a place to watch films.'],
    ['1955', 'The market opens', 'The same year the projector stopped, the traders moved in. The building became an indoor market in 1955 and has been one ever since: small units, low rents, and one long corridor that bends round in a horseshoe so no shop is ever a dead end. Over the decades it built a reputation across London for antiques, collectables and records, the kind of place where you go in for one thing and come out with three.'],
    ['2011 to 2012', 'The big revamp', 'By the end of the 2000s the market had gone shabby and many of its units stood empty. The Mayor of London&rsquo;s Outer London Fund picked Wood Street for regeneration, with the market at the heart of it. A team led by East Architects, with Gort Scott on the building itself, gave it a new front, new signage, a proper entrance on Marlowe Road and a freshened-up interior, and the entrance was painted like a circus big top. More than 160 people applied for the newly empty units and 21 new traders were chosen to join the old hands. The market relaunched in February 2012, and the Mayor came down to meet the tenants.'],
    ['2019', 'The auditorium goes, the market stays', 'The old cinema auditorium at the back, long past use, was demolished and homes built on the site. The front of the old picture house, the passage the audience once queued down, carries on as the market. Which means the corridor you walk today is the same one that led to the pictures a century ago.'],
    ['2026', 'Walthams take over', `Walthams, the letting agent for this corner of Walthamstow, took over the running of the market in 2026, with plans for the empty units, the frontage and a proper programme of fairs and late openings. ${MARKET_SHOPS} shops trade here today, Tuesday to Saturday: vintage, records, jewellery, toys, books, crafts, beauty and a juice bar, a couple of minutes from the station that started it all.`],
  ];
  out['story.html'] = page({
    file: 'story.html', active: 'story',
    title: 'Our Story | Wood Street Indoor Market',
    desc: 'From picture palace to market hall: the history of Wood Street Indoor Market in Walthamstow, trading since 1955.',
    ogImage: 'uploads/market-entrance.jpg',
    body: `
  <section class="page-head" style="padding-bottom:8px">
    <div class="wrap-n two">
      <div>
        ${eyebrow('Since 1955')}
        <h1 class="h1" style="margin-bottom:14px">Our Story</h1>
        <p style="font-size:17px;line-height:1.65;color:#3E362B;max-width:56ch;margin:0 0 14px">Most markets sprawl. This one bends: one corridor looped like a horseshoe, three dozen small doors, and more than seventy years of people finding things they weren&rsquo;t looking for.</p>
        <p style="font-size:15.5px;line-height:1.65;color:#5C5142;max-width:56ch;margin:0">Before the market there was a cinema, and before the cinema there was a village. The building has been showing people things they did not expect since 1912. Here is how it got from there to here.</p>
      </div>
      <div style="position:relative;max-width:380px;width:100%;justify-self:center">
        <div class="photo-arch" style="border-radius:190px 190px 12px 12px">
          <img src="uploads/market-entrance.jpg" alt="The Wood Street Market entrance, a red shopfront with a clock above the hand-painted market sign and bunting across the doorway" width="452" height="679" style="width:100%;height:auto">
        </div>
        <span class="stamp" style="position:absolute;bottom:22px;right:-12px;transform:rotate(-4deg);font-size:12px;padding:6px 13px">EST. 1955</span>
      </div>
    </div>
  </section>
  <section style="padding:48px 24px 64px">
    <div class="wrap-r">
      <ol class="tl">
${tl.map(([era, title, text]) => `        <li>
          <div><span class="era">${era}</span></div>
          <h2>${title}</h2>
          <p>${text}</p>
        </li>`).join('\n')}
      </ol>
    </div>
  </section>
  <section class="sec" style="background:#17605B;color:#F3ECD9;padding:56px 24px">
    <div class="wrap-r" style="text-align:center">
      <h2 style="font-size:clamp(26px,3.4vw,36px);margin:0 0 12px;color:#F8F1E1">Traded here? Shopped here since the sixties?</h2>
      <p style="font-size:16px;line-height:1.65;color:#BFD8D0;margin:0 auto 24px;max-width:56ch">We are collecting the market&rsquo;s history: photographs, receipts, memories, tall tales. Help us tell it properly.</p>
      <a href="${enquire('history')}" class="btn btn-gold">Share a memory &rarr;</a>
    </div>
  </section>
  <section class="sec" style="padding:56px 24px">
    <div class="wrap-n" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:24px">
      <div>
        <h2 class="h3" style="margin-bottom:8px">The story continues on the shop floor</h2>
        <p style="font-size:15.5px;color:#5C5142;margin:0">${MARKET_SHOPS} independents are writing the next chapter, Tuesday to Saturday.</p>
      </div>
      <a href="shops.html" class="btn btn-red">Explore the Shops</a>
    </div>
  </section>
`,
  });
}

// Join the Market
{
  const faqs = [
    ['What does a unit cost?', `Rents depend on unit size and position and are not published here. Email ${SITE.email} or ring ${SITE.phone} and Walthams will send current figures. Terms are deliberately simple and aimed at small independent businesses.`],
    ['How long are the terms?', 'Arrangements are flexible compared with a high street lease. Notice periods and deposits are set out when you enquire.'],
    ['What is included?', 'Each unit varies. Power, lighting and shopfront details are confirmed at viewing, along with the practical questions about rates and insurance.'],
    ['Who suits the market best?', 'Independent traders who like talking to people: collectors, makers, menders, specialists. If your business gets better when customers can pick things up, the horseshoe will suit you.'],
    ['How fast does it move?', 'Every enquiry gets a reply. If a unit fits, the next step is a viewing on a trading day so you can feel the footfall for yourself.'],
  ];
  out['join.html'] = page({
    file: 'join.html', active: 'join',
    title: 'Join the Market | Wood Street Indoor Market',
    desc: `${vacant.length} units are available to let at Wood Street Indoor Market, Walthamstow E17. Small spaces, straightforward terms, managed by Walthams.`,
    body: `
  <section class="page-head" style="padding-bottom:32px">
    <div class="wrap-n">
      ${eyebrow('Join the market')}
      <h1 class="h1" style="margin-bottom:12px">Got a shop in you?</h1>
      <p style="font-size:17px;line-height:1.65;color:#3E362B;max-width:62ch;margin:0 0 22px">${MARKET_SHOPS} independents already trade here. ${vacant.length} doors are waiting for their next keeper: small spaces with straightforward terms, inside a market people cross London to wander. The market is managed by Walthams, who handle every enquiry.</p>
      <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center">
        <a href="#apply" class="btn btn-red">Tell us about your shop &rarr;</a>
        <a href="${SITE.tel}" class="btn btn-cream">Ring ${SITE.phone}</a>
      </div>
    </div>
  </section>
  <section style="padding:24px 24px 8px">
    <div class="wrap-n grid grid-4">
      <div class="card"><h2 class="card-title">A ready-made crowd</h2><p>Browsers do the whole loop. Every door on the horseshoe gets walked past, Tuesday to Saturday.</p></div>
      <div class="card"><h2 class="card-title">Low-fuss spaces</h2><p>Small units, simple arrangements, none of the weight of a high street lease. Start small; grow sideways.</p></div>
      <div class="card"><h2 class="card-title">Good neighbours</h2><p>${MARKET_SHOPS} traders who lend tape, watch counters and send customers next door. The corridor looks after its own.</p></div>
      <div class="card"><h2 class="card-title">E17, on the up</h2><p>Walthamstow&rsquo;s independent scene keeps growing, and the market is its longest-running chapter.</p></div>
    </div>
  </section>
  <section style="padding:48px 24px 24px">
    <div class="wrap-n">
      <h2 style="font-size:clamp(26px,3.4vw,36px);margin:0 0 8px">The doors that are open</h2>
      <p style="font-size:15.5px;color:#5C5142;margin:0 0 24px">${vacant.length} units right now. Rents are not published here; enquire and Walthams will send current figures.</p>
      <div class="two two-top" style="gap:36px">
        <div style="display:grid;gap:14px;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));align-content:start">
${vacant.map((v) => `          <a href="${enquire('unit', v.label)}" class="card card-link">
            <span style="display:flex;gap:9px;align-items:center;flex-wrap:wrap">${unitBadge(v.label)} <span class="cat" style="color:#A94A32">Available</span></span>
            <span style="display:block;font-family:'Young Serif',serif;font-size:22px;margin:12px 0 6px">Unit ${esc(v.label)}, ${esc(v.side)}</span>
            <span style="display:block;font-size:14px;color:#5C5142;line-height:1.6">${esc(SIDES[v.side].addr)}, on ${SIDES[v.side].where} &middot; Rent: enquire</span>
            <span style="display:block;font-weight:700;font-size:14px;color:#7C2A1D;margin-top:12px">Ask about this unit &rarr;</span>
          </a>`).join('\n')}
        </div>
        <div>
          ${mapHtml({ mini: true, highlight: vacant.map((v) => v.unit) })}
          <p class="note">The open doors, outlined in red. <a href="map.html">See them on the full map &rarr;</a></p>
        </div>
      </div>
    </div>
  </section>
  <section style="padding:32px 24px 48px">
    <div class="wrap-r">
      <h2 class="h3">Trading questions, answered</h2>
      <div class="faq">
${faqs.map(([q, a]) => `        <details>
          <summary>${q}</summary>
          <p>${a}</p>
        </details>`).join('\n')}
      </div>
    </div>
  </section>
  <section id="apply" class="sec" style="background:#17605B;color:#F3ECD9">
    <div class="wrap-r">
      ${eyebrow('Fancy the corridor life?', true)}
      <h2 class="h2" style="color:#F8F1E1">Tell us about your shop</h2>
      <p style="font-size:16.5px;line-height:1.65;color:#C8DCD4;margin:0 0 26px;max-width:60ch">The more you can say about what you sell, the quicker Walthams can tell you which unit would suit. Nothing here is binding, and every enquiry gets a reply.</p>
      <form class="card apply" method="POST" action="${FORM_ACTION}">
        <input type="hidden" name="_subject" value="Wood Street Indoor Market: unit application">
        <input type="text" name="_honey" class="honey" tabindex="-1" autocomplete="off" aria-hidden="true">
        <div class="pair">
          <label><span class="label">Your name</span><input class="field" type="text" name="name" required autocomplete="name"></label>
          <label><span class="label">Business name <span class="opt">(if you have one)</span></span><input class="field" type="text" name="business" autocomplete="organization"></label>
        </div>
        <div class="pair">
          <label><span class="label">Email</span><input class="field" type="email" name="email" required autocomplete="email"></label>
          <label><span class="label">Phone <span style="font-weight:500;letter-spacing:0;text-transform:none;color:#6E6147">(optional)</span></span><input class="field" type="tel" name="phone" autocomplete="tel"></label>
        </div>
        <div class="pair">
          <label><span class="label">Website or social account <span class="opt">(optional)</span></span><input class="field" type="text" name="website" placeholder="woodstreet.example or @yourshop"></label>
          <label><span class="label">Which unit? <span class="opt">(if one caught your eye)</span></span><select class="field" name="unit">
            <option value="">No preference yet</option>
${vacant.map((v) => `            <option value="${esc(v.label)}">Unit ${esc(v.label)}, ${esc(v.side)}</option>`).join('\n')}
          </select></label>
        </div>
        <label style="display:block;margin-top:14px"><span class="label">What would you sell?</span><input class="field" type="text" name="trade" required placeholder="Records, vintage clothing, jewellery repairs..."></label>
        <label style="display:block;margin-top:14px"><span class="label">Tell us about the business</span><textarea class="field" name="message" rows="6" required placeholder="How long you have been trading, where you sell now, what you would bring to the corridor."></textarea></label>
        <button type="submit" class="btn btn-gold" style="margin-top:20px">Send it to Walthams &rarr;</button>
        <p class="note">Goes straight to Walthams, who manage the market. It is not an application form in the legal sense and nothing is decided by sending it. Your details are used only to reply about units; see the <a href="legal.html#privacy">privacy policy</a>.</p>
      </form>
    </div>
  </section>
`,
  });
}

// Contact
{
  out['contact.html'] = page({
    file: 'contact.html', active: '',
    title: 'Contact | Wood Street Indoor Market',
    desc: 'How to reach Wood Street Indoor Market in Walthamstow E17. The market is managed by Walthams: 020 8509 0444, info@walthamestates.co.uk.',
    body: `
  <section class="page-head" style="padding-bottom:28px">
    <div class="wrap-n">
      ${eyebrow('Say hello')}
      <h1 class="h1">Contact</h1>
      <p class="lede">Quickest of all: come in and ask. Someone behind a counter will know. Otherwise ring or write to Walthams, who manage the market and handle every enquiry. Individual shops are best reached through their own pages.</p>
    </div>
  </section>
  <section style="padding:16px 24px 80px">
    <div class="wrap-n two two-top" style="gap:36px">
      <div style="display:grid;gap:16px">
        <div class="card">
          <h2 class="card-label">The market office</h2>
          <div style="display:grid;gap:12px;font-size:15px;line-height:1.6">
            <div><span style="display:block;font-weight:700;font-size:13px">Phone</span><a href="${SITE.tel}">${SITE.phone}</a></div>
            <div><span style="display:block;font-weight:700;font-size:13px">Email</span><a href="mailto:${SITE.email}">${SITE.email}</a></div>
            <div><span style="display:block;font-weight:700;font-size:13px">Post &amp; visits</span>${SITE.address}, ${SITE.town}</div>
            <div><span style="display:block;font-weight:700;font-size:13px">Market hours</span>${SITE.hoursShort}</div>
            <div><span style="display:block;font-weight:700;font-size:13px">Managed by</span><a href="${SITE.walthams}" target="_blank" rel="noopener">Walthams</a></div>
          </div>
        </div>
        <div class="card">
          <h2 class="card-label">Faster answers</h2>
          <div style="display:grid;gap:9px;font-size:14.5px">
            <a href="visit.html">Opening hours, directions &amp; access &rarr;</a>
            <a href="shops.html">Find a particular shop &rarr;</a>
            <a href="join.html">Renting a unit &rarr;</a>
            <a href="whats-on.html">Events &amp; fairs &rarr;</a>
          </div>
        </div>
      </div>
      <div>
        <form class="card enquiry" method="POST" action="${FORM_ACTION}" data-enquiry id="form" style="padding:26px;border-radius:14px;box-shadow:5px 5px 0 rgba(41,35,28,.85)">
          <h2 style="font-size:22px;margin:0 0 8px">Drop us a line</h2>
          <p style="margin:0 0 20px">Tell us what it is about and Walthams will come back to you. Unit enquiries, event ideas, press, lost property, memories of the market: it all goes to the same place.</p>
          <input type="hidden" name="_subject" value="Wood Street Indoor Market: website enquiry">
          <input type="text" name="_honey" class="honey" tabindex="-1" autocomplete="off" aria-hidden="true">
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px">
            <label><span class="label">Name</span><input class="field" type="text" name="name" required autocomplete="name"></label>
            <label><span class="label">Email</span><input class="field" type="email" name="email" required autocomplete="email"></label>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px;margin-top:14px">
            <label><span class="label">Phone <span style="font-weight:500;letter-spacing:0;text-transform:none;color:#6E6147">(optional)</span></span><input class="field" type="tel" name="phone" autocomplete="tel"></label>
            <label><span class="label">What is it about?</span><select class="field" name="topic">
${TOPICS.map(([v, t]) => `              <option value="${v}">${t}</option>`).join('\n')}
            </select></label>
          </div>
          <label data-unit-field style="margin-top:14px"><span class="label">Which unit? <span style="font-weight:500;letter-spacing:0;text-transform:none;color:#6E6147">(if you have one in mind)</span></span><input class="field" type="text" name="unit" placeholder="For example A4 or 31"></label>
          <label style="display:block;margin-top:14px"><span class="label">Message</span><textarea class="field" name="message" rows="6" required></textarea></label>
          <button type="submit" class="btn btn-red" style="margin-top:18px">Send it</button>
          <p style="margin:14px 0 0;font-size:12.5px;color:#6E6147;line-height:1.55">Goes straight to Walthams at ${SITE.email}. Your details are used only to reply to you; see the <a href="legal.html#privacy">privacy policy</a>.</p>
        </form>
        <p style="margin:18px 0 0;font-size:14.5px">Rather talk? Ring <a href="${SITE.tel}" style="font-weight:700">${SITE.phone}</a>, or find the market on social media:</p>
        <div style="display:flex;gap:10px;margin-top:10px;flex-wrap:wrap">${socials('social-ink')}
        </div>
      </div>
    </div>
  </section>
`,
  });
}

// Thank you, after the form sends
{
  out['thanks.html'] = page({
    file: 'thanks.html', active: '',
    title: 'Thanks | Wood Street Indoor Market',
    desc: 'Your message is on its way to Walthams.',
    extraHead: '<meta name="robots" content="noindex">\n',
    body: `
  <section style="padding:80px 24px 100px;text-align:center">
    <div style="max-width:640px;margin:0 auto">
      <div style="display:inline-block;position:relative;background:#FBF5E7;border:2px solid #29231C;border-radius:14px;padding:36px 44px;box-shadow:6px 6px 0 rgba(41,35,28,.85);transform:rotate(-1deg)">
        <span class="stamp" style="position:absolute;top:-14px;left:24px;transform:rotate(2deg);font-size:11.5px;padding:5px 13px">RECEIVED</span>
        <h1 style="font-size:clamp(34px,5vw,54px);line-height:1.05;margin:0">Got it, thanks.</h1>
        <p style="font-family:'Archivo Narrow',sans-serif;font-weight:700;font-size:14px;letter-spacing:.22em;text-transform:uppercase;margin:8px 0 0;color:#5C5142">Your message is with Walthams</p>
      </div>
      <p style="font-size:17px;line-height:1.65;color:#3E362B;margin:34px auto 8px;max-width:44ch">Someone will come back to you, usually within a few days. If it is urgent, ring <a href="${SITE.tel}" style="font-weight:700">${SITE.phone}</a> on a trading day.</p>
      <div style="display:flex;gap:12px;flex-wrap:wrap;justify-content:center;margin-top:30px">
        <a href="./" class="btn btn-red btn-sm">Back to the front door</a>
        <a href="shops.html" class="btn btn-cream btn-sm">Explore the Shops</a>
      </div>
    </div>
  </section>
`,
  });
}

// Policies
{
  out['legal.html'] = page({
    file: 'legal.html', active: '',
    title: 'Policies | Wood Street Indoor Market',
    desc: 'Privacy, cookies and accessibility statements for the Wood Street Indoor Market website.',
    body: `
  <section style="padding:48px 24px 80px">
    <div style="max-width:920px;margin:0 auto">
      <h1 style="font-size:clamp(32px,4.4vw,46px);line-height:1.06;margin:0 0 8px">The small print</h1>
      <p style="font-size:14.5px;color:#6E6147;margin:0 0 26px;font-style:italic">These policies cover this website. Questions about any of them go to Walthams, who manage the market.</p>
      <nav class="legal-tabs" data-tabs aria-label="Policies">
        <a href="#privacy">Privacy</a>
        <a href="#cookies">Cookies</a>
        <a href="#accessibility">Accessibility</a>
      </nav>
      <div class="card" style="padding:32px;border-radius:14px;box-shadow:5px 5px 0 rgba(41,35,28,.85);display:grid;gap:40px">
        <div class="legal-doc" id="privacy" data-doc>
          <h2>Privacy Policy</h2>
          <p style="font-size:13px;color:#6E6147">Last updated November 2026</p>
          <p><strong>Who we are.</strong> Wood Street Indoor Market, ${SITE.address}, ${SITE.town}. The market is managed by Walthams. Questions about this policy: <a href="mailto:${SITE.email}">${SITE.email}</a>.</p>
          <p><strong>What we collect.</strong> Only what you give us: your name, email address, phone number if you add one, and whatever you write, when you send the contact form, ask about a unit, sign up for market news or email us. This website has no accounts and does not buy or sell data. This is a market, not that kind of market.</p>
          <p><strong>Why we use it.</strong> To reply to you and to progress unit enquiries. Legal bases: legitimate interest and steps taken before a contract.</p>
          <p><strong>Website visits, only if you say yes.</strong> If you accept analytics cookies, Google Analytics records the pages you view, how you found the site, your approximate location and your type of device and browser, so we can see how the site is used. The legal basis is your consent, which you can withdraw at any time with &ldquo;Cookie settings&rdquo; at the foot of every page. Google provides the service and may process this data outside the UK under its own safeguards. Details are in the cookie policy.</p>
          <p><strong>Where it lives.</strong> Every form on this site, including the market news sign-up, is sent by this website&rsquo;s own server, through the mail service of our web host (Hostinger), to Walthams&rsquo; mailbox and to the team that runs the website. The server also keeps a private record of each message, outside the public website, so an enquiry is not lost if an email fails. From there it is handled under Walthams&rsquo; own privacy policy. There is no mailing list software behind the sign-up: it reaches the same inbox as everything else.</p>
          <p><strong>How long.</strong> Enquiries: up to 12 months. Unit applications: for the length of the process plus 6 months. Market news: until you unsubscribe, which every email has a link for.</p>
          <p><strong>Your rights.</strong> Ask us what we hold, ask us to correct it, ask us to delete it. Email or write to the office and we will sort it. You can also complain to the ICO (ico.org.uk).</p>
        </div>
        <div class="legal-doc" id="cookies" data-doc>
          <h2>Cookie Policy</h2>
          <p style="font-size:13px;color:#6E6147">Last updated November 2026</p>
          <p><strong>The short version.</strong> No advertising cookies. With your permission, Google Analytics cookies to count visits. Nothing from Google loads until you press &ldquo;Accept analytics&rdquo;, and if you decline the site works exactly the same.</p>
          <p><strong>Analytics, only if you accept.</strong> Google Analytics sets cookies named <code>_ga</code> and <code>_ga_</code> followed by an identifier. They hold a random number that lets Google count you as one visitor across pages and visits, and last up to two years. Google receives the pages you view, how you arrived, your approximate location and your type of device and browser. We use this only to see how the site is used, never for advertising, and advertising features are switched off.</p>
          <p><strong>Your choice.</strong> Your answer is kept in your browser&rsquo;s local storage so the question is not asked again. Change it any time with &ldquo;Cookie settings&rdquo; at the foot of every page. If you withdraw, measurement stops and the analytics cookies are removed.</p>
          <p><strong>Third parties.</strong> Fonts are served from this site, not from Google. The forms are sent by this site&rsquo;s own server; no form service or robot check from another company is involved. The directions link opens Google Maps, and the social buttons open Facebook, Instagram and X, each of which has its own policies once you are there. Nothing from those services is embedded in this site.</p>
          <p><strong>Managing cookies.</strong> Your browser settings can block or clear cookies at any time. The site will carry on politely without them.</p>
        </div>
        <div class="legal-doc" id="accessibility" data-doc>
          <h2>Accessibility Statement</h2>
          <p style="font-size:13px;color:#6E6147">Last updated September 2026</p>
          <p><strong>Our aim.</strong> This website is built to the WCAG 2.2 AA guidelines. Everyone should be able to find a shop, plan a visit and enquire about a unit, whatever they browse with.</p>
          <p><strong>What that means here.</strong> Full keyboard navigation with visible focus; a skip to content link; proper headings and labels; colour contrast checked against AA; touch targets of 44px and up; and every animation switches off when your device asks for reduced motion.</p>
          <p><strong>How it has been checked.</strong> Every page passes automated testing with axe-core, and the site has been used by keyboard and at phone width by the people who built it. It has not yet had a formal audit by an independent accessibility specialist or with assistive technology users, so this statement describes our intent and our own testing rather than a certified result.</p>
          <p><strong>The market map.</strong> Every unit on the illustrated map is a keyboard operable link, and the same information is published as a plain list on the same page. You never need the picture to get the information.</p>
          <p><strong>Known limitations.</strong> Most shop photographs are still being gathered; where one is missing the page says so rather than showing a stand-in.</p>
          <p><strong>The building itself.</strong> The market trades on one level inside. For entrance thresholds and facilities, ring ${SITE.phone} and we will talk it through.</p>
          <p><strong>Spotted a problem?</strong> Tell us: <a href="mailto:${SITE.email}">${SITE.email}</a>. We would rather know.</p>
        </div>
      </div>
    </div>
  </section>
`,
  });
}

// 404
{
  out['404.html'] = page({
    file: '404.html', active: '',
    title: 'Wrong turning | Wood Street Indoor Market',
    desc: 'That page is not on the corridor.',
    body: `
  <section style="padding:80px 24px 100px;text-align:center">
    <div style="max-width:640px;margin:0 auto">
      <div style="display:inline-block;position:relative;background:#FBF5E7;border:2px solid #29231C;border-radius:14px;padding:36px 44px;box-shadow:6px 6px 0 rgba(41,35,28,.85);transform:rotate(-1.5deg)">
        <span class="stamp" style="position:absolute;top:-14px;left:24px;transform:rotate(2deg);font-size:11.5px;padding:5px 13px">ADMIT NOBODY</span>
        <h1 style="font-size:clamp(64px,10vw,110px);line-height:1;margin:0;color:#7C2A1D">404</h1>
        <p style="font-family:'Archivo Narrow',sans-serif;font-weight:700;font-size:14px;letter-spacing:.22em;text-transform:uppercase;margin:8px 0 0;color:#5C5142">Wrong turning</p>
      </div>
      <p style="font-size:17px;line-height:1.65;color:#3E362B;margin:34px auto 8px;max-width:44ch">Even a horseshoe has its dead ends, and this page isn&rsquo;t on the corridor.</p>
      <p style="font-size:15px;color:#6E6147;margin:0 0 30px">The good stuff is this way.</p>
      <div style="display:flex;gap:12px;flex-wrap:wrap;justify-content:center">
        <a href="/" class="btn btn-red btn-sm">Back to the front door</a>
        <a href="/shops.html" class="btn btn-cream btn-sm">Explore the Shops</a>
        <a href="/map.html" class="btn btn-cream btn-sm">Consult the map</a>
      </div>
    </div>
  </section>
`,
  });
  // The 404 page can be served from any path, so its assets must be root-relative.
  out['404.html'] = out['404.html'].replace(/href="\.\/"/g, 'href="/"').replace(/(href|src)="(assets|brand|index\.html|shops\.html|map\.html|whats-on\.html|visit\.html|story\.html|join\.html|contact\.html|legal\.html)/g, '$1="/$2');
}

// Sitemap
{
  const files = Object.keys(out).filter((f) => f !== '404.html' && f !== 'thanks.html');
  // A page's last-modified date is the date of the last commit that changed
  // it, or today if this build changes it. The build writes identical pages
  // byte for byte, so a page only counts as changed when its content did.
  const today = new Date().toISOString().slice(0, 10);
  const lastmod = (f) => {
    try {
      const committed = execSync(`git show HEAD:${f}`, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
      if (committed !== pictures(out[f])) return today;
      const d = execSync(`git log -1 --format=%cs -- ${f}`, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
      return d || today;
    } catch (e) { return today; }
  };
  out['sitemap.xml'] = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${files.map((f) => `  <url><loc>${SITE.url}${f === 'index.html' ? '' : f}</loc><lastmod>${lastmod(f)}</lastmod></url>`).join('\n')}
</urlset>
`;
}

// ---------- write and check -------------------------------------------------
// Every photo is offered as WebP first, with the JPEG as the fallback, and
// decodes off the main thread. tools/webp.mjs makes the .webp copies.
// Where a photo is shown smaller than its file (every directory card, the home
// page hero), the <img> carries data-sizes saying how wide it is drawn, and
// webp.mjs makes narrower copies beside it (shop-m3-480.webp, shop-m3-800.webp).
// The browser then picks the smallest copy that is sharp enough.
const VARIANT_WIDTHS = [480, 800];
function pictures(html) {
  return html.replace(/<img src="([^"]+\.jpg)"([^>]*)>/g, (m, src, rest0) => {
    const sizesMatch = rest0.match(/ data-sizes="([^"]*)"/);
    let rest = rest0.replace(/ data-sizes="[^"]*"/, '');
    const attrs = rest.includes('decoding=') ? rest : rest + ' decoding="async"';
    const img = `<img src="${src}"${attrs}>`;
    const webp = src.replace(/\.jpg$/, '.webp');
    const onDisk = (p) => existsSync(join(ROOT, p.replace(/^(\.\.\/)+/, '')));
    if (!onDisk(webp)) return img;
    let srcset = webp, sizes = '';
    if (sizesMatch) {
      const full = jpegSize(src.replace(/^(\.\.\/)+/, ''));
      const variants = VARIANT_WIDTHS
        .filter((w) => full && w < full.w)
        .map((w) => [webp.replace(/\.webp$/, `-${w}.webp`), w])
        .filter(([p]) => onDisk(p));
      if (variants.length && full) {
        srcset = [...variants.map(([p, w]) => `${p} ${w}w`), `${webp} ${full.w}w`].join(', ');
        sizes = ` sizes="${sizesMatch[1]}"`;
      }
    }
    return `<picture><source type="image/webp" srcset="${srcset}"${sizes}>${img}</picture>`;
  });
}

// A photo keeps its file name when its contents change, and .htaccess tells
// browsers to hold images for a month, so anyone who had been to the site
// before would go on seeing the old picture long after it was replaced.
// Stamping each URL with a hash of the file gives a changed photo a new
// address while an unchanged one stays cached, the same trick the stylesheet
// and the script already use.
const stamps = new Map();
function stamp(html) {
  return html.replace(/((?:\.\.\/)*)((?:uploads|brand)\/[A-Za-z0-9][A-Za-z0-9._/-]*\.(?:jpg|webp|png|svg))/g, (m, up, path) => {
    if (!stamps.has(path)) stamps.set(path, existsSync(join(ROOT, path)) ? ver(path) : null);
    const v = stamps.get(path);
    return v ? `${up}${path}?v=${v}` : m;
  });
}

// Every shop in the data must have a room on the floorplan, or it silently
// disappears from the map. Checked here so it can never happen quietly.
let problems = 0;
{
  const placed = new Set(ROOMS.filter((r) => r.unit).map((r) => r.unit));
  // A unit with no room does not appear on the map at all. That is a warning
  // rather than a build failure, because the drawing and the spreadsheet
  // genuinely disagree about one unit and only the client can settle it.
  // See the open question in README, "The map".
  for (const u of units) {
    if (!placed.has(u.unit)) {
      console.warn(`  ? ${u.unit}${u.vacant ? '' : ' (' + u.name + ')'} is in the data but has no room on the floorplan, so it is missing from the map`);
    }
  }
  // A shop whose category has no trade family would sit in no filter and
  // vanish from every category view (it happened to two shops in 2026).
  for (const u of shops) {
    if (!CAT_TO_FAMILY[u.category]) {
      console.error(`  ! ${u.unit} (${u.name}) has category "${u.category}", which is not in CAT_TO_FAMILY, so no filter would show it`);
      problems++;
    }
  }
  for (const r of ROOMS) {
    if (r.unit && !units.some((u) => u.unit === r.unit)) {
      console.error(`  ! the floorplan has a room for ${r.unit}, which is not in the data`);
      problems++;
    }
  }
}

for (const [file, raw] of Object.entries(out)) {
  const html = file.endsWith('.html') ? stamp(pictures(raw)) : raw;
  const bad = html.match(/[‒–—―−]/);
  if (bad) { console.error(`  ! long dash in ${file}`); problems++; }
  if (/£\s?\d|\bdeposit\b(?! are set out| and)|\bowner\b/i.test(html)) { console.error(`  ! possible rent/deposit/owner leak in ${file}`); problems++; }
  // A withheld number, however it is written: 07961 989635, +44 7961989635,
  // tel:+447961989635, with dots or dashes. Every run of digits, spaces, dots,
  // dashes and brackets is reduced to its digits and read as a UK number.
  for (const m of html.matchAll(/\+?[\d][\d ().\-]{8,18}\d/g)) {
    const digits = m[0].replace(/\D/g, '');
    const uk = digits.startsWith('44') ? '0' + digits.slice(2).replace(/^0/, '') : digits;
    if (uk.length === 11 && withheld(uk)) { console.error(`  ! a withheld phone number is on ${file}`); problems++; break; }
  }
  mkdirSync(join(OUT_DIR, dirname(file)), { recursive: true });
  writeFileSync(join(OUT_DIR, file), html);
}
// A renamed unit leaves its old page behind, which would go on being served.
{
  const want = new Set(Object.keys(out).filter((f) => f.startsWith('shop/')).map((f) => f.slice(5)));
  const dir = join(OUT_DIR, 'shop');
  if (existsSync(dir)) {
    for (const f of readdirSync(dir)) {
      if (f.endsWith('.html') && !want.has(f)) { unlinkSync(join(dir, f)); console.log(`  removed shop/${f}, no longer a unit`); }
    }
  }
}

console.log(`wrote ${Object.keys(out).length} files: ${shops.length} shops, ${vacant.length} vacant units, ${shops.filter((s) => s.image).length} with photos`);
if (problems) { console.error(`${problems} problem(s)`); process.exit(1); }
