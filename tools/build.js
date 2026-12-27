/* ---- build.js — turns the templates into plain HTML files -----------------
   Run with `npm run build`. Reads the page list, renders each through the
   shared shell in templates/page.js, and writes finished HTML to disk.

   This is a build step, not a framework. It runs on Ben's machine and its
   output is ordinary static files that Cloudflare Pages serves directly — no
   server, no runtime, nothing for the visitor's browser to execute before the
   page appears. The only thing it buys is that the <head>, the nav and the
   footer exist once in source instead of being copy-pasted into every page and
   drifting apart.

   The checks at the end are the point of doing it this way at all. A human
   cannot reliably keep nine titles unique and under sixty characters; a script
   checks it every single run and refuses to let a duplicate through. */

import { writeFile, mkdir } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  SITE, SHOW_PRICING, ROBOTS, EDINBURGH_PATH, absoluteUrl, REVIEWS_URL_IS_PLACEHOLDER,
} from '../site.config.js';
import { PROJECTS } from '../projects.js';
import { REVIEWS } from '../reviews.js';
import { PLANS, BUILD_FEE, BUILD_LINE, money } from '../pricing.js';
import { renderPage } from './templates/page.js';
import { buildAssets, resetDist } from './assets.js';
import { HOME_PAGE } from './pages/home.js';
import { WORK_PAGE } from './pages/work.js';
import { PROJECT_PAGES } from './pages/project.js';
import { PRICES_PAGE } from './pages/prices.js';
import { SERVICES_INDEX_PAGE, SERVICE_PAGES } from './pages/services.js';
import { EDINBURGH_PAGE } from './pages/edinburgh.js';
import { GUIDES_INDEX_PAGE, GUIDE_PAGES } from './pages/guides.js';
import { BLOG_INDEX_PAGE, BLOG_PAGES } from './pages/blog.js';
import { CONTACT_PAGE, CONTACT_SENT_PAGE } from './pages/contact.js';
import { ABOUT_PAGE } from './pages/about.js';
import { PRIVACY_PAGE } from './pages/privacy.js';
import { NOT_FOUND_PAGE } from './pages/not-found.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/* WHERE THE SITE IS PUBLISHED FROM, and the reason this constant exists.

   Everything the build produces lands in dist/ and Cloudflare serves that
   directory, rather than serving the repo root as it used to. The old
   arrangement meant every file in the project was on the web unless
   .assetsignore named it, which is a denylist protecting a public directory,
   and the cost of forgetting a line was silent. dist/ is the other way round:
   a file is published because a page asked for it, and nothing else is there
   at all. See tools/assets.js for how that list is worked out.

   Nothing in here is authored. dist/ can be deleted at any point and the next
   build puts it back byte for byte. */
const DIST = join(ROOT, 'dist');

/* Search engines truncate past these, so anything longer is written but never
   read. Treated as hard limits rather than guidance.

   The description has a floor as well as a ceiling, and the floor is the one
   that gets broken. A short description is not truncated, it is REPLACED:
   Google decides the tag is not worth showing and writes its own snippet out
   of the page, which is how a page ends up in the results described by a
   sentence nobody chose.

   The floor warns where the ceiling errors, and that asymmetry is a decision
   rather than a half-finished check. Going over the maximum wastes characters
   that were written and will never be read, and the fix is always to cut. A
   short description is a judgement: fifteen of the eighteen pages here are
   under 150 today, several of them because the honest sentence about that page
   is simply shorter than 150 characters, and padding a description to clear a
   number produces exactly the filler the snippet is meant to avoid. So the
   build says so on every run and leaves the writing to a person.

   A page can waive the floor with `descriptionFloorWaived`, and exactly one
   does. The floor exists because Google replaces a short description with its
   own snippet in the search results, so the cost of being under it is losing
   control of how the page is described to someone deciding whether to click.
   /contact/sent/ is a thank-you page that nobody should ever reach from a
   search result: it is noindex, it is only arrived at by submitting a form,
   and there is no click to lose. A warning that can never be acted on is a
   warning that teaches people to ignore the warnings, which is the real cost
   of leaving it in. Waiving is a claim about the page, not a way to skip the
   writing, so it needs a reason each time. */
const TITLE_MAX = 60;
const DESCRIPTION_MIN = 150;
const DESCRIPTION_MAX = 155;

/* ---- The page list --------------------------------------------------------
   Every route on the site. The Sitemap Law says a route that exists must be in
   sitemap.xml in the same commit that creates it — generating both from this
   one list is what makes obeying it automatic rather than a thing to remember.

   Project pages are not listed individually: they are generated from
   projects.js, so adding a project adds a route, a page and a sitemap entry
   without this file changing at all. The guides work the same way, from the
   list in pages/guides.js. */
const PAGES = [
  HOME_PAGE,
  WORK_PAGE,
  ...PROJECT_PAGES,
  /* The money pages, before the content pages, which is the order CLAUDEseo
     section 2 asks for and the order this list should read in. */
  SERVICES_INDEX_PAGE,
  ...SERVICE_PAGES,
  EDINBURGH_PAGE,
  /* /prices exists in source and is not built while SHOW_PRICING is off, so it
     leaves the sitemap and llms.txt in the same run rather than lingering as a
     listed route that 404s. _redirects sends the old address to /contact. */
  ...(SHOW_PRICING ? [PRICES_PAGE] : []),
  GUIDES_INDEX_PAGE,
  ...GUIDE_PAGES,
  BLOG_INDEX_PAGE,
  ...BLOG_PAGES,
  CONTACT_PAGE,
  CONTACT_SENT_PAGE,
  ABOUT_PAGE,
  PRIVACY_PAGE,
  NOT_FOUND_PAGE,
];

async function build() {
  const warnings = [];
  const errors = [];

  /* The domain is still a placeholder, which means every canonical tag, Open
     Graph URL and sitemap entry currently points somewhere that does not
     exist. Harmless locally and actively damaging in production, so it warns
     on every run until the real domain is set in site.config.js. */
  if (SITE.originIsPlaceholder) {
    warnings.push(
      `Domain is still the placeholder ${SITE.origin}. Canonical, Open Graph, sitemap and the ` +
        "enquiry form's no-JavaScript redirect will all be wrong until site.config.js is updated. " +
        'Do not deploy to production like this.',
    );
  }

  /* Same class of problem as the placeholder domain, and quieter: the contact
     page builds and validates perfectly with an unset key, and every enquiry is
     rejected by Web3Forms the moment someone tries to send one. Nothing on the
     page can show that, so the build says it on every run. */
  if (SITE.form.accessKeyIsPlaceholder) {
    warnings.push(
      'Web3Forms access key is still a placeholder. The enquiry form on /contact/ will render ' +
        'and validate, but no submission will reach anyone. Paste the real key into site.config.js.',
    );
  }

  /* Same shape of quiet failure as the form key: the script tag renders, the
     pages look right, and no visit is ever counted. */
  if (SITE.analytics.tokenIsPlaceholder) {
    warnings.push(
      'Cloudflare Web Analytics token is still a placeholder, so no visits are being counted. ' +
        'Paste the real token into site.config.js. The script is not rendered until you do.',
    );
  }

  /* Deliberately worded differently from the warning above, because the
     behaviour is deliberately different. The analytics beacon is suppressed
     while its token is fake; this one still fires. A wrong key produces a hit
     that HQ files under "reporting a key nobody holds", which is how a wrong
     key is told apart from a beacon that never fired at all. Suppressing it
     would remove the only signal that says which of those two happened. */
  if (SITE.hq.keyIsPlaceholder) {
    warnings.push(
      'Picsel HQ site key is still a placeholder, so calls and enquiries are being counted ' +
        "against a key nobody holds. The beacon still fires, on purpose: that is what HQ's " +
        'unmatched-key panel is for. Paste the real key from HQ, Settings, Data, into site.config.js.',
    );
  }

  /* Not the quiet failure the two above are, and the wording says so: the
     reviews partial reads the same constant and renders the sentence without
     an anchor while this is true, so nobody lands on a Google Maps error. What
     is missing is the proof, which is the whole point of the section, so this
     stays a warning on every build until the real link is pasted in. */
  if (REVIEWS_URL_IS_PLACEHOLDER) {
    warnings.push(
      'The Google profile link is still a placeholder, so every reviews section names the ' +
        'source in words but cannot link to it. Paste the share link from Picsel\'s Google ' +
        'Business Profile into site.config.js.',
    );
  }

  const seenTitles = new Map();
  const seenDescriptions = new Map();
  const shortDescriptions = [];
  const rendered = [];

  for (const page of PAGES) {
    /* Duplicate titles and descriptions make two pages compete for the same
       search result, and neither wins. Checked rather than trusted. */
    if (seenTitles.has(page.title)) {
      errors.push(`Duplicate title "${page.title}" on ${page.path} and ${seenTitles.get(page.title)}`);
    }
    seenTitles.set(page.title, page.path);

    if (seenDescriptions.has(page.description)) {
      errors.push(
        `Duplicate meta description on ${page.path} and ${seenDescriptions.get(page.description)}`,
      );
    }
    seenDescriptions.set(page.description, page.path);

    if (page.title.length > TITLE_MAX) {
      errors.push(`Title too long on ${page.path}: ${page.title.length}/${TITLE_MAX} chars`);
    }
    if (page.description.length > DESCRIPTION_MAX) {
      errors.push(
        `Meta description too long on ${page.path}: ${page.description.length}/${DESCRIPTION_MAX} chars`,
      );
    }
    if (page.description.length < DESCRIPTION_MIN && !page.descriptionFloorWaived) {
      shortDescriptions.push(`${page.path} (${page.description.length})`);
    }

    /* One <h1> per page, no more and no fewer. It is the page's single
       statement of what it is, and search engines and screen readers both
       lean on it. */
    const headingCount = (page.content.match(/<h1[\s>]/g) || []).length;
    if (headingCount !== 1) {
      errors.push(`${page.path} has ${headingCount} <h1> elements — every page needs exactly one`);
    }

    /* Rendered now but deliberately NOT written yet — see below. */
    const html = renderPage(page);
    errors.push(...findStrayContactDetails(html, page.path));
    errors.push(...findRetiredOffers(html, page.path));
    errors.push(...findLocationClaims(html, page.path));
    errors.push(...findUnescapedCopy(html, page.path));

    rendered.push({
      page,
      html,
      /* '/work/' becomes 'work/index.html', so the address stays clean rather
         than ending in a visible .html. The one exception is a page whose own
         path already names a file — currently only /404.html, which has to
         land at the repo root as a bare file for Cloudflare's asset handling
         to find it, not inside a 404.html/ directory. */
      outPath: page.path.endsWith('.html')
        ? join(DIST, page.path.replace(/^\/+/, ''))
        : join(DIST, page.path.replace(/^\/+/, ''), 'index.html'),
    });
  }

  /* One warning rather than one per page. Fifteen identical lines would be
     scrolled past; a single line with the count in it can be read. */
  if (shortDescriptions.length) {
    warnings.push(
      `${shortDescriptions.length} meta description(s) under the ${DESCRIPTION_MIN} character ` +
        'floor, which is where Google starts writing its own snippet instead of using yours: ' +
        `${shortDescriptions.join(', ')}. Lengthen them only if there is something true left to ` +
        'say. Padding is worse than a short description.',
    );
  }

  for (const warning of warnings) console.warn(`  WARN   ${warning}`);

  /* Every page is validated before any page is written. Validating and writing
     in the same pass would leave a half-built site on disk whenever a check
     failed — the good pages updated, the broken one written anyway, and the
     dev server happily serving the result. Nothing is written unless all of it
     is sound. */
  if (errors.length) {
    for (const error of errors) console.error(`  ERROR  ${error}`);
    /* A non-zero exit stops a broken build from being deployed, and will fail
       CI once that is wired up. Warnings do not stop the build; errors do. */
    process.exitCode = 1;
    console.error(`\nBuild failed with ${errors.length} error(s). Nothing was written.`);
    return;
  }

  /* Emptied and rebuilt every time, and only once every page has passed its
     checks above. A build that fails leaves the last good dist/ untouched
     rather than half-replacing it. */
  await resetDist(DIST);

  let htmlBefore = 0;
  let htmlAfter = 0;

  for (const { page, html, outPath } of rendered) {
    const published = stripComments(html);
    htmlBefore += Buffer.byteLength(html);
    htmlAfter += Buffer.byteLength(published);

    await mkdir(dirname(outPath), { recursive: true });
    await writeFile(outPath, published, 'utf8');
    const relativeOut = page.path.endsWith('.html')
      ? page.path.replace(/^\/+/, '')
      : `${page.path.replace(/^\/+/, '')}index.html`;
    console.log(`  built  ${page.path.padEnd(20)} -> dist/${relativeOut}`);
  }

  const listed = await writeSitemap(rendered);
  await writeRobots();
  await writeLlmsTxt(rendered);
  const manifest = await writeWebManifest();

  /* Last, because it reads the finished pages to decide what to publish. */
  const assets = await buildAssets({
    root: ROOT,
    dist: DIST,
    documents: [...rendered.map(({ html }) => html), manifest],
    origin: SITE.origin,
  });

  const kb = (bytes) => `${Math.round(bytes / 1024)} KB`;

  console.log(
    `\nBuilt ${PAGES.length} page(s), ${listed} in sitemap.xml` +
      `${warnings.length ? `, with ${warnings.length} warning(s)` : ''}.` +
      `\n  html    ${kb(htmlBefore)} -> ${kb(htmlAfter)}  (comments removed)` +
      `\n  css/js  ${kb(assets.minifiedFrom)} -> ${kb(assets.minifiedTo)}  (minified)` +
      `\n  copied  ${assets.copied} file(s)` +
      `\n  dist/   ${assets.files + rendered.length} file(s) published`,
  );
}

/* HTML comments, out of the published copy only.

   There are 185 KB of them across the 28 pages, which is 27% of the HTML, and
   every byte is explaining the markup to whoever reads the repo next. That is
   worth keeping in the source and worth not sending to a phone.

   The one thing this must never touch is the inside of a <script>, where a
   "<!--" is not a comment and the structured-data blocks live, or a <pre>,
   where whitespace is content. So the document is split on those first and
   only the gaps between them are cleaned.

   Blank lines go with the comments, because a removed comment leaves the two
   newlines that surrounded it and the result is a page of gaps. */
function stripComments(html) {
  const protectedBlocks = /<(script|pre|textarea)\b[^>]*>[\s\S]*?<\/\1>/gi;

  let out = '';
  let cursor = 0;

  for (const match of html.matchAll(protectedBlocks)) {
    out += clean(html.slice(cursor, match.index));
    out += match[0];
    cursor = match.index + match[0].length;
  }
  out += clean(html.slice(cursor));

  return out;

  function clean(chunk) {
    return chunk.replace(/<!--[\s\S]*?-->/g, '').replace(/\n[ \t]*(?=\n)/g, '');
  }
}

/* ---- Entity consistency ---------------------------------------------------
   The GEO rules require one studio name, one phone number and one email
   everywhere, on the site and off it. Search engines and assistants treat an
   inconsistent number as a hint that two different businesses might be
   involved, and the damage is invisible: the page looks fine, and the only
   symptom is that a machine trusts you slightly less.

   Everything already reads from site.config.js, so today this check passes by
   construction. It exists for the day somebody types a number straight into a
   page because it was quicker, which is exactly the kind of edit nobody
   reviews. Cheap to run on every build; impossible to remember otherwise. */
function findStrayContactDetails(html, path) {
  const errors = [];

  const allowedPhones = new Set([
    SITE.contact.phoneDisplay,
    SITE.contact.phoneHref.replace(/^tel:/, ''),
    /* The display number without its space, which is how it appears once
       written into a tel: link's text by some formatters. */
    SITE.contact.phoneDisplay.replace(/\s+/g, ''),
  ]);

  /* UK mobile and landline shapes, spaced or not, plus the +44 form. */
  for (const match of html.matchAll(/\+44\d{9,10}|\b0\d{3,4}\s?\d{6,7}\b/g)) {
    if (!allowedPhones.has(match[0])) {
      errors.push(
        `${path} contains the phone number ${match[0]}, which is not the one in site.config.js ` +
          `(${SITE.contact.phoneDisplay}). One business, one number.`,
      );
    }
  }

  /* Requires a real letter TLD, so the Google Fonts URL's "wght@400..700" is
     not mistaken for an address. */
  for (const match of html.matchAll(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi)) {
    if (match[0].toLowerCase() !== SITE.contact.email.toLowerCase()) {
      errors.push(
        `${path} contains the email ${match[0]}, which is not the one in site.config.js ` +
          `(${SITE.contact.email}).`,
      );
    }
  }

  return errors;
}

/* ---- Offers that no longer exist ------------------------------------------
   The October 2026 card retired the Growth plan, the lead guarantee and the
   one trade per patch promise. Each of them was a commitment with real terms,
   so a stray sentence left in a guide or an FAQ is not out-of-date copy, it is
   a promise the business has stopped making, printed where a customer can
   quote it back.

   "Guaranteed" is on the list as a word in its own right: the site does not
   use it, in any sense. This runs over the whole rendered page, comments and
   JSON-LD included, because an assistant reads all of it. */
const RETIRED_OFFERS = [
  { pattern: /\bGrowth\b/, what: 'the Growth plan' },
  { pattern: /guarantee/i, what: 'the lead guarantee, or the word "guaranteed"' },
  { pattern: /per patch|your patch|exclusivity/i, what: 'the one trade per patch promise' },
  { pattern: /founding client/i, what: 'the founding client offer' },
];

function findRetiredOffers(html, path) {
  return RETIRED_OFFERS.filter(({ pattern }) => pattern.test(html)).map(
    ({ pattern, what }) =>
      `${path} mentions ${what} (matched ${pattern}), which came off the price card in ` +
      'October 2026.',
  );
}

/* ---- Location claims ------------------------------------------------------
   Picsel serves the whole UK and names no place of its own. Ben moves to
   Edinburgh within three months, so any county in the copy is a fact with an
   expiry date on it, and the ones that hide in a schema block or a meta
   description are the ones that will still be there in a year.

   The subtlety is that client locations are TRUE and must stay: a case study
   saying a builder works in Hayle is a fact about that builder. So everything
   the project records contribute is removed from the page before the check
   runs, and the terms are hunted in what is left. A place name surviving that
   is a place name being claimed by the studio. */
/* Cornwall and its neighbours, because that is where the clients are and
   where the studio used to claim to be.

   Edinburgh and Scotland were added in August 2026 and they are the more
   important half of this list now. Ben relocates to Edinburgh, which makes it
   the place name most likely to be typed into a sentence by somebody who
   forgets the rule, and until this line existed the check would have let it
   through in a heading, a title or a schema block without a word. The Scottish
   Borders is Julie Miller's location and is forgiven the same way every other
   client location is: by being stripped as a project value, not by being
   absent from this list. */
const CLIENT_TERMS = [
  'cornwall', 'cornish', 'devon', 'truro', 'falmouth', 'newquay', 'hayle',
  'penzance', 'south west', 'edinburgh', 'scotland', 'scottish',
];
const STUDIO_TERMS = ['based in', 'local to', 'near you', 'in your area'];

/* The pages allowed to name a place, and the one word each is let off. Ben
   moved to Edinburgh and wanted a page for the trades there, so that page can
   say so. Everything else on the lists above still fails on it, and Edinburgh
   still fails everywhere else.

   A link TO one of these pages may name the place too, because a link that
   could not say where it goes would be useless. That covers the anchor and
   nothing around it. */
const AREA_PAGES = new Map([[EDINBURGH_PATH, 'edinburgh']]);

export function findLocationClaims(html, path) {
  /* Every string a project contributes to the page, in both the raw and the
     HTML-escaped form, since the same blurb appears escaped in the body and
     unescaped inside the JSON-LD.

     Two of these are less obvious than they look and both were found by this
     check firing on a page that was correct:

       slug   "house-of-cornwall" is the client's own name in a URL, and it
              appears in every link, every image path and every breadcrumb that
              points at them.
       blurb  Split into sentences as well as taken whole, because the project
              page's meta description is derived from the first sentence rather
              than copied from the blurb entire. */
  let remaining = html;

  for (const areaPath of AREA_PAGES.keys()) {
    const link = new RegExp(`<a\\b[^>]*href="${areaPath}"[^>]*>[^<]*</a>`, 'g');
    remaining = remaining.replace(link, ' ');
  }

  /* Reviews first, because they are the longest strings on the page and the
     loop below depends on removing big strings while they are intact.

     THIS IS THE ONLY EXEMPTION TO THE NO-PLACE-NAME RULE, and it is derived
     from the data rather than from the markup. A reviewer said what they said:
     Zoe named Edinburgh, Brenna named Hayle, and neither is a claim Picsel
     makes about itself. Quoting them is honest; paraphrasing them to dodge a
     build check would not be.

     Why the exact text and not a wrapper element. A rule that skipped anything
     inside <blockquote class="review"> would exempt whatever a template put
     there, which is a hole shaped exactly like the mistake this check exists
     to catch. Matching the strings in reviews.js means the exemption covers
     those words and nothing else: a rewritten sentence stops matching, and a
     quote edited in a template instead of in the data file fails the build. */
  for (const review of [...REVIEWS].sort((a, b) => b.text.length - a.text.length)) {
    /* A blank or whitespace-only review.text is not a review to forgive, it is
       an empty needle. String.split('') does not no-op on an empty string, it
       splits the haystack between every character, so remaining would turn
       "Edinburgh" into "E d i n b u r g h" across the WHOLE page and every
       \b-anchored term below would silently stop matching, on every page, not
       just the one with the blank review. Skipping it here is the same
       decision the project loop below makes for the same reason. */
    if (!review.text || !review.text.trim()) continue;
    for (const variant of new Set([review.text, escapeForCheck(review.text)])) {
      remaining = remaining.split(variant).join(' ');
    }
  }

  for (const project of PROJECTS) {
    /* NOTE the location is NOT in this list on its own, and that is the whole
       subtlety of this check.

       It was, once. AJC's location is the single word "Cornwall", so stripping
       project values blind removed every "Cornwall" from every page of the
       site — including one sitting in a footer comment that shipped on all
       sixteen. The check passed on a page that was wrong, which is worse than
       having no check.

       So the location is only forgiven in the places it is actually
       rendered: the eyebrow on the client's own page, the `about` name in
       that page's schema, and (since August 2026) the sentence on the
       contact page that names Julie Miller by way of answering "where do
       you work". Anywhere else, a location is a location. */
    /* The eyebrow is built from separately-escaped parts with a literal
       &middot; between them, so the string on the page is
       "Removals &amp; clearance &middot; Cornwall". Escaping that whole
       sentence again would give &amp;amp; and match nothing. The schema's
       `about` name is raw inside the JSON. Both forms, built the way each
       template builds it. */
    const eyebrow = `${escapeForCheck(project.sector)} &middot; ${escapeForCheck(project.location)}`;
    const schemaAbout = `${project.sector} in ${project.location}`;

    /* tools/pages/contact.js answers "where do you work" partly by pointing
       at Julie Miller: proof that four hundred miles is not a problem,
       rather than a sentence asserting it. That paragraph is bespoke prose,
       not a template stamped out per project like the eyebrow is, so there
       is no way to reconstruct its exact wording here. What can be
       reconstructed, scoped through this project's own location the same
       way schemaAbout is, is the fragment that names the place: "in the
       Scottish Borders" for Julie Miller, "in the Hayle, Cornwall" (which
       matches nothing) for everyone else. Adding the term "scottish" to
       CLIENT_TERMS in August 2026 made this page fail the build the moment
       the term list did its job; this is the fix, not a reason to weaken
       the list. */
    const contactMention = `in the ${project.location}`;

    const values = [
      project.name,
      eyebrow,
      schemaAbout,
      escapeForCheck(schemaAbout),
      contactMention,
      project.sector,
      project.blurb,
      ...project.blurb.split(/(?<=\.)\s+/),
      project.alt,
      project.url,
      project.slug,
    ];

    /* Longest first, and this is not tidiness. Stripping the short values
       first mangles the long ones: removing the location "Cornwall" from the
       page turns the blurb into "...covering , Devon and beyond", which then
       fails to match the blurb it came from, and Devon survives into the
       check as a false positive. Remove the biggest strings while they are
       still intact. */
    for (const value of values.sort((a, b) => String(b).length - String(a).length)) {
      if (!value) continue;
      for (const variant of new Set([value, escapeForCheck(value)])) {
        remaining = remaining.split(variant).join(' ');
      }
    }
  }

  const errors = [];
  for (const term of [...CLIENT_TERMS, ...STUDIO_TERMS]) {
    if (term === AREA_PAGES.get(path)) continue;
    if (new RegExp(`\\b${term}\\b`, 'i').test(remaining)) {
      errors.push(
        `${path} claims a location for Picsel: "${term}". The studio is UK-wide and names no ` +
          'place of its own. Client locations belong in projects.js and are allowed there.',
      );
    }
  }
  return errors;
}

/* The same escaping page.js applies, duplicated here rather than imported
   because importing it would tie a build check to a template's internals. */
function escapeForCheck(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/* ---- Unescaped copy inside a paragraph or a list item ---------------------
   guides.js, blog.js and services.js render body paragraphs and list items WITHOUT
   HTML-escaping them, on purpose: a sentence is sometimes hand-written with a
   contextual <a> link inside it, and escaping the whole string would turn that
   link into visible text instead of a link. Every one of those strings is
   studio copy written in this repo, never user input, so there is no injection
   risk.

   The hazard it trades away is narrower but real: the day somebody types
   "Bloggs & Sons" or "sites <a year old" into a paragraph, nothing escapes it,
   and the browser reads the stray character as the start of an entity or a
   tag. Both are silent at build time and visible only in a browser, which is
   exactly the kind of mistake this file exists to catch instead.

   THE RULE THAT USED TO BE HERE DID NOT WORK. It allowed any "<" followed by a
   letter, on the reasoning that a letter means a tag. It does not. a, b, i, p,
   s and u are tag names AND ordinary English words, so "useful for sites <a
   year old" and "anything <b that and you are fine" both sailed through and
   both broke the page. The "a < b" case the old comment claimed to catch was
   precisely the case it missed.

   So the rule is now a whitelist rather than a shape test. Copy may carry
   exactly four tags, all of them inline and all of them meaningful:

     a       a contextual link, which is the whole reason the copy is raw
     em      emphasis
     strong  strong emphasis
     abbr    an abbreviation with its expansion

   Anything else is an error, whether it is a real tag name or an English word
   with an angle bracket in front of it. Every "<" must open a complete,
   well-formed tag from that list, and every tag must be closed inside the same
   element, so an unclosed <a> that would otherwise swallow the rest of the
   document fails the build instead.

   TWO SCOPES, and the difference is deliberate. The ampersand rule cannot be
   wrong in escaped output, so it costs nothing and runs over every paragraph
   and list item on the page. The tag rule is stricter than the shell's own
   markup, which legitimately puts a <span> in a nav item and a <time> in a
   post's byline, so it runs only where copy is interpolated raw: inside a
   guide or a post section. Widening either to the whole document would start
   flagging attribute values and JSON-LD, which are correct to contain raw
   characters that would never land here. */
const COPY_TAGS = new Set(['a', 'em', 'strong', 'abbr']);

function findUnescapedCopy(html, path) {
  const errors = [];

  /* Both element regexes look ahead for whitespace or a closing bracket after
     the tag name. Without it "<li" matches the start of every <link> in the
     head and "<p" matches <picture>, and the check spends its time reading
     markup it was never pointed at. */
  const ALL_ELEMENTS = /<(p|li)(?=[\s>])[^>]*>([\s\S]*?)<\/\1>/g;
  const COPY_SECTIONS = /<section class="(?:guide|post|service)__section[^"]*">([\s\S]*?)<\/section>/g;

  for (const [, tag, inner] of html.matchAll(ALL_ELEMENTS)) {
    for (const stray of inner.matchAll(/&(?!(?:[a-zA-Z][a-zA-Z0-9]*|#[0-9]+|#x[0-9a-fA-F]+);)/g)) {
      errors.push(
        `${path} has a stray "&" inside a <${tag}> element, near "${excerpt(inner, stray.index)}". ` +
          'It is not the start of a valid HTML entity, which means it was written into copy ' +
          'that is never escaped. Write it as &amp; or reword the sentence.',
      );
    }
  }

  for (const [, section] of html.matchAll(COPY_SECTIONS)) {
    for (const [, tag, inner] of section.matchAll(ALL_ELEMENTS)) {
      for (const fault of findMarkupFaults(inner)) {
        errors.push(
          `${path} has broken markup inside a <${tag}> element, near ` +
            `"${excerpt(inner, fault.index)}": ${fault.reason}. Paragraph and list copy is ` +
            'written into the page unescaped, so it may carry only <a>, <em>, <strong> and ' +
            '<abbr>, each one closed. Write the "<" as &lt; or reword the sentence.',
        );
      }
    }
  }

  return errors;
}

/* Walks one element's content and reports every "<" that is not a complete,
   whitelisted, balanced tag. Written as a scan rather than a regex because
   balance is the half that catches the worst case: `<a href="/prices/">the
   prices page` is a perfectly well-formed opening tag, and left unclosed it
   turns the rest of the document into a link. */
function findMarkupFaults(inner) {
  const faults = [];
  const open = [];

  let cursor = 0;
  while (cursor < inner.length) {
    const at = inner.indexOf('<', cursor);
    if (at === -1) break;

    const rest = inner.slice(at);

    const comment = /^<!--[\s\S]*?-->/.exec(rest);
    if (comment) {
      cursor = at + comment[0].length;
      continue;
    }

    const tag = /^<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s[^<>]*)?)(\/?)>/.exec(rest);
    if (!tag) {
      faults.push({ index: at, reason: 'the "<" does not open a complete tag' });
      cursor = at + 1;
      continue;
    }

    const [whole, closing, rawName, , selfClosing] = tag;
    const name = rawName.toLowerCase();

    if (!COPY_TAGS.has(name)) {
      faults.push({ index: at, reason: `<${name}> is not a tag copy may carry` });
    } else if (closing) {
      const expected = open.pop();
      if (!expected) {
        faults.push({ index: at, reason: `</${name}> closes a tag that was never opened` });
      } else if (expected.name !== name) {
        faults.push({
          index: at,
          reason: `</${name}> closes nothing, the tag still open here is <${expected.name}>`,
        });
      }
    } else if (!selfClosing) {
      /* The position is kept with the name so an unclosed tag is reported
         where it was opened rather than at the end of the element. */
      open.push({ name, index: at });
    }

    cursor = at + whole.length;
  }

  for (const { name, index } of open) {
    faults.push({ index, reason: `<${name}> is never closed` });
  }

  return faults;
}

/* A few characters either side of the match, so the error names the actual
   sentence rather than just its address in a string nobody will count into. */
function excerpt(text, index) {
  return text.slice(Math.max(0, index - 20), index + 20).replace(/\s+/g, ' ').trim();
}

/* ---- sitemap.xml ----------------------------------------------------------
   THE SITEMAP LAW: every route that exists is in sitemap.xml in the same commit
   that creates it. The reliable way to obey a law like that is to make it
   impossible to break — the sitemap is written from the same list the pages
   are, on every build, so a route cannot exist without being listed. There is
   no separate file to remember to update, because remembering is exactly what
   fails.

   Opting out is deliberate and rare: the shell-check proof sheet is a build
   artefact, not a page for visitors, and carries a noindex tag as well. */
/* Every page's own last-changed date, read out of git.

   WHY THE BUILT FILE AND NOT THE SOURCE. A page changes when any of a dozen
   things change: its own module, a partial, a token, the price list, the
   shared template. Tracking that dependency graph by hand is a thing that
   would be wrong within a month. The built HTML is committed, so git already
   knows the answer exactly: the last commit that changed work/index.html IS
   the last time /work/ changed, whatever caused it.

   One `git log` for the whole history rather than one per page. The log prints
   a date, then the files that commit touched, so walking it top down and
   keeping the FIRST date seen for each path gives every file its newest commit
   in a single pass.

   No git, a shallow clone with no history, or a page built for the first time:
   the map simply has no entry and the caller falls back to today. That is the
   old behaviour, and for a page nothing has ever recorded it is also true. */
function gitLastCommitDates() {
  const dates = new Map();

  let log;
  try {
    log = execFileSync('git', ['log', '--no-merges', '--pretty=format:%cs', '--name-only'], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch {
    return dates;
  }

  let date = null;
  for (const line of log.split('\n')) {
    const entry = line.trim();
    if (!entry) continue;
    /* A commit header is exactly a date, and no file in this repo is named
       like one. If one ever is, it gets today's date rather than a wrong one,
       which is the right way round for this to fail. */
    if (/^\d{4}-\d{2}-\d{2}$/.test(entry)) {
      date = entry;
      continue;
    }
    if (date && !dates.has(entry)) dates.set(entry, date);
  }

  return dates;
}

/* What this working tree has changed and not committed.

   The sitemap is written after the pages are, so a page this build just
   rewrote turns up here, and "changed today" is the true answer for it rather
   than whatever its last commit said. Without this, deploying from a dirty
   tree would publish a lastmod older than the content it describes. */
function gitUncommittedPaths() {
  const changed = new Set();

  let status;
  try {
    status = execFileSync('git', ['status', '--porcelain', '--untracked-files=all'], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return changed;
  }

  for (const line of status.split('\n')) {
    if (!line.trim()) continue;
    const path = line.slice(3).trim();
    /* A rename reads "old -> new". The new name is the one on disk. */
    const arrow = path.indexOf(' -> ');
    changed.add(arrow === -1 ? path : path.slice(arrow + 4));
  }

  return changed;
}

async function writeSitemap(rendered) {
  const entries = rendered.filter(({ page }) => !page.excludeFromSitemap);

  /* lastmod used to be the build date, on every URL, on every build. That is
     worse than leaving it out. A sitemap claiming all 26 pages changed today,
     every day, is telling search engines something untrue, and it buries the
     one page that genuinely did change in the noise from the twenty-five that
     did not. A lastmod a crawler cannot trust is a lastmod it stops reading.

     Date only, no time. Git records the second, but a page is not accurate to
     the second, and pretending otherwise is the same mistake in miniature. */
  const history = gitLastCommitDates();
  const uncommitted = gitUncommittedPaths();
  const today = new Date().toISOString().slice(0, 10);

  function lastmodFor(outPath) {
    const repoPath = relative(ROOT, outPath).split(sep).join('/');
    if (uncommitted.has(repoPath)) return today;
    return history.get(repoPath) ?? today;
  }

  const urls = entries
    .map(
      ({ page, outPath }) => `  <url>
    <loc>${absoluteUrl(page.path)}</loc>
    <lastmod>${lastmodFor(outPath)}</lastmod>
  </url>`,
    )
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`;

  await writeFile(join(DIST, 'sitemap.xml'), xml, 'utf8');
  return entries.length;
}

/* ---- robots.txt -----------------------------------------------------------
   Generated rather than hand-written for one reason: the Sitemap line needs an
   absolute URL, and a hand-written file would still be pointing at
   picsel.example long after site.config.js was corrected. Same origin, same
   build, so the two can never disagree.

   The policy itself is in ROBOTS in site.config.js, because who may crawl the
   site is a fact about the studio rather than about the build. This function
   only renders it. Everything is allowed; the reasoning, including why there
   are no Disallow lines anywhere, is written down beside the data.

   ONE GROUP PER USER AGENT, ENFORCED BELOW. Until 17 August 2026 Cloudflare
   served a managed robots.txt in front of this one, and between them several
   user agents were named twice. A crawler obeys the most specific group that
   matches it, and crawlers disagree about what to do when two are equally
   specific: some take the first, some the last, some merge them. A file that
   means different things to different readers cannot be reasoned about, which
   is worse than one that is merely restrictive. The managed file is off now
   and this is the only robots.txt served, so a duplicate can only come back
   from this repo. The build stops it. */
async function writeRobots() {
  const { contentSignal, crawlers } = ROBOTS;

  /* A blank line between the groups. robots.txt does not require it; it is
     here so the file is readable by the person checking it, which is the only
     reason anybody ever opens a robots.txt by hand. */
  const BLANK_LINE = '\n';

  /* The wildcard group goes first because a crawler with no group of its own
     has to find it, and Content-Signal rides on it so that it covers the
     crawlers nobody has named yet as well as the ones below. */
  const wildcard = `User-agent: *
Content-Signal: ${contentSignal}
Allow: /
`;

  const groups = crawlers.map(
    ({ agent, who }) => `# ${who}
User-agent: ${agent}
Allow: /
`,
  );

  /* The check that turns the paragraph above from an intention into a fact.
     Case-insensitive, because robots.txt user-agent matching is: "GPTBot" and
     "gptbot" are one crawler to a crawler and two entries to anybody skimming
     the list, which is the worst of both.

     It throws rather than warns. A warning in a build that writes the file
     anyway is a warning nobody reads until a crawler has already made its own
     decision about which of the two groups to obey. */
  const seen = new Set();
  for (const { agent } of [{ agent: '*' }, ...crawlers]) {
    const key = agent.toLowerCase();
    if (seen.has(key)) {
      throw new Error(
        `robots.txt: "${agent}" appears more than once in ROBOTS.crawlers. One `
        + 'group per user agent: crawlers parse duplicates inconsistently, so a '
        + 'second group makes the file mean different things to different '
        + 'readers. Merge them in site.config.js.',
      );
    }
    seen.add(key);
  }

  const robots = `# ${SITE.name}. Format reference:
# https://developers.google.com/search/docs/crawling-indexing/robots/intro
# Generated by tools/build.js. Do not edit by hand; edit site.config.js.
#
# One group per user agent, checked at build time. Everything is allowed and
# nothing is disallowed: /contact/sent/ is kept out of search with a noindex
# tag, which only works if the page can be crawled and read.

${wildcard}
# Named individually so that restricting the wildcard above can never cut them
# off by accident: a crawler that matches its own group ignores the wildcard
# group entirely. Picsel sells being the answer an assistant gives.
${groups.join(BLANK_LINE)}
Sitemap: ${absoluteUrl('/sitemap.xml')}
`;

  await writeFile(join(DIST, 'robots.txt'), robots, 'utf8');
}

/* ---- site.webmanifest -----------------------------------------------------
   Small, and it is what makes the two android-chrome icons in the logo suite
   mean anything: without a manifest naming them they are two files nobody ever
   requests, and a phone saving the site to a home screen falls back to a
   screenshot of the page.

   Generated rather than hand-written so the name and the theme colour cannot
   drift from site.config.js and the meta tag in page.js. display is "browser"
   on purpose: this is a website, not an app pretending to be one, and standalone
   would take away the address bar from someone who never asked for that. */
async function writeWebManifest() {
  const manifest = {
    name: SITE.name,
    short_name: SITE.name,
    description: SITE.description,
    start_url: '/',
    display: 'browser',
    background_color: '#0a0a0a',
    theme_color: '#0a0a0a',
    icons: [
      { src: '/android-chrome-192x192.png', sizes: '192x192', type: 'image/png' },
      { src: '/android-chrome-512x512.png', sizes: '512x512', type: 'image/png' },
    ],
  };

  const json = `${JSON.stringify(manifest, null, 2)}\n`;
  await writeFile(join(DIST, 'site.webmanifest'), json, 'utf8');

  /* Handed back so the asset pass can read the icon paths out of it. The
     manifest is the one generated file that names other files, and it is
     never linked from a stylesheet or a page, so nothing else would find
     them. */
  return json;
}

/* ---- llms.txt -------------------------------------------------------------
   A plain-text summary of the site for an assistant that has landed on it and
   wants the shape of the place without parsing nine pages of markup. The
   convention is young and no crawler is obliged to read it, which is exactly
   why it is generated rather than hand-written: it costs nothing per build, and
   a file nobody maintains is worse than no file at all.

   Every fact in it comes from the same constants the pages do, so it cannot
   describe a different business from the one the site describes. That is the
   entity-consistency rule applied to a file no human will ever read. */
async function writeLlmsTxt(rendered) {
  const projectLines = PROJECTS.map(
    (project) =>
      `- [${project.name}](${absoluteUrl(`/work/${project.slug}/`)}): ${project.sector} in ` +
      `${project.location}. Live site: ${project.url}`,
  ).join('\n');

  /* Built from the real page list, so a new route appears here on the build
     that creates it, exactly as it does in sitemap.xml. The confirmation page
     opts out of both for the same reason. */
  const pageLines = rendered
    .filter(({ page }) => !page.excludeFromSitemap)
    .map(({ page }) => `- [${page.title}](${absoluteUrl(page.path)}): ${page.description}`)
    .join('\n');

  /* The price list, or nothing at all while SHOW_PRICING is off. An assistant
     asked "how much is Picsel" should get no answer rather than a stale one,
     and a heading with an apology under it is still a number-shaped thing for
     a model to quote back at somebody. */
  const COST_SECTION = SHOW_PRICING
    ? `## What it costs

${BUILD_LINE}

${PLANS.map(
  (plan) =>
    `- ${plan.name}: ${money(plan.monthly)} a month, ${plan.term.toLowerCase()}${
      plan.places ? `, ${plan.places} places only` : ''
    }. ${plan.summary}`,
).join('\n')}

The ${money(BUILD_FEE)} build fee is the same on all three. Full prices, including what each plan
does not cover, are at ${absoluteUrl('/prices/')}.

`
    : '';

  const llms = `# ${SITE.name}

> ${SITE.description}

Contact: ${SITE.contact.person}, ${SITE.contact.phoneDisplay}, ${SITE.contact.email}
Area served: ${SITE.areaServed}

${SITE.name} is a new studio. It has built ${PROJECTS.length} live sites, all listed below, and
makes no claims about client numbers, years in business or awards, because it has
none to make. Anything stated here can be checked against the live sites.

## What the studio does

- Websites for tradespeople and small businesses, anywhere in the UK
- Search work, both Google and AI assistants
- Google Business Profile setup and upkeep
- Custom automation tools for repetitive office work

${COST_SECTION}## Work

${projectLines}

## Pages

${pageLines}
`;

  await writeFile(join(DIST, 'llms.txt'), llms, 'utf8');
}

build().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
