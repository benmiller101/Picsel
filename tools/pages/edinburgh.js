/* ---- edinburgh.js — /websites-for-tradesmen-edinburgh ---------------------
   The one page on this site that names a place Picsel works from. Ben lives in
   Edinburgh now, so it is true, and a trade plus this city is a search a one
   man studio can compete for in a way "websites for tradesmen" across the
   whole UK is not.

   ONE PAGE, NOT A CHANGE OF MIND ABOUT THE REST. Every other page still says
   the UK, and findLocationClaims in tools/build.js still fails the build if a
   place name turns up on one. This page is let off for the word Edinburgh and
   nothing else; see AREA_PAGES there.

   IT IS NOT IN SERVICES. That list is one page per thing sold and its index
   says "four things we do". This sells the first of them to one city, so it
   borrows the service page's template and stays out of the count.

   WRITTEN AS "I" RATHER THAN "WE". The pitch is that Ben is local and is who
   picks up the phone, and "we" would argue with it.

   NO PROJECT ON HERE IS DESCRIBED AS LOCAL, because none of them is. When
   there is an Edinburgh job to show, it belongs at the top of the work list. */

import { SITE, SHOW_PRICING, EDINBURGH_PATH } from '../../site.config.js';
import { PLANS, BUILD_FEE, money } from '../../pricing.js';
import { REVIEWS } from '../../reviews.js';
import { countWord } from '../templates/words.js';
import { renderService } from './services.js';

const [ONLINE, MANAGED, LOCAL] = PLANS;

/* Two years, build included, against the low-fee, higher-monthly way of selling
   the same thing. Nobody is named, because a competitor's price is theirs to
   change. £99 and £45 is a real Edinburgh offer, checked on 27 December 2026.

   THE LAST SENTENCE OF THE COMPARISON IS NOT OPTIONAL. That offer includes
   small changes and Online does not, and on Managed, which does, Picsel is the
   dearer of the two. Without it the comparison is not a fair one. */
const twoYears = (build, monthly) => money(build + monthly * 24);

const price = (plan) => (SHOW_PRICING ? `, ${money(plan.monthly)}` : '');

export const EDINBURGH_PAGE = renderService({
  slug: 'edinburgh',
  path: EDINBURGH_PATH,
  trail: [
    { name: 'Home', path: '/' },
    { name: 'Websites for tradesmen in Edinburgh', path: EDINBURGH_PATH },
  ],
  title: SHOW_PRICING
    ? `Websites for tradesmen in Edinburgh, ${money(BUILD_FEE)} | Picsel`
    : 'Websites for tradesmen in Edinburgh | Picsel',
  h1: 'Websites for tradesmen in Edinburgh',
  description: SHOW_PRICING
    ? `Edinburgh web designer for trades. ${money(BUILD_FEE)} to build, then from ${money(ONLINE.monthly)} a month. Live about a week after you send your logo and photos. Call Ben on ${SITE.contact.phoneDisplay}.`
    : `Edinburgh web designer for trades. A homepage and up to five pages, live about a week after you send your logo and photos. Call Ben on ${SITE.contact.phoneDisplay}.`,
  serviceType: 'Website design and build',
  areaServed: { '@type': 'City', name: 'Edinburgh' },
  lead:
    "I'm Ben. I live in Edinburgh and I build websites for trades. " +
    (SHOW_PRICING
      ? `It's ${money(BUILD_FEE)} to build, then from ${money(ONLINE.monthly)} a month. `
      : '') +
    'You deal with me the whole way through, including when you ring up.',
  ctaLabel: 'Send me a message',
  ctaPhone: true,
  sections: [
    {
      h2: SHOW_PRICING ? `What ${money(BUILD_FEE)} gets you` : 'What you get',
      paragraphs: [
        'A homepage and up to five more pages, so each of your main jobs gets its own. I also ' +
          'set up your Google Business Profile, add a contact form and send you a pack of ' +
          'review cards.',
        /* Not "the site". OWNERSHIP in pricing.js is the rule: the template
           system the site is built on stays with Picsel. */
        'You own the domain, the content and your Google profile.',
      ],
    },
    {
      h2: 'Getting found in Edinburgh',
      layout: 'split',
      paragraphs: [
        'A joiner in Leith and a roofer in Corstorphine need to show up for different searches. ' +
          'Your site says what you do and which areas you cover, in words your customers would ' +
          'type.',
        "I can't promise you the top spot on Google. Nobody can.",
      ],
    },
    {
      h2: "Work I've done for other trades",
      list: [
        '<a href="/work/wolf-pine/">Wolf Pine</a>, tree surgery. Website, SEO and Google profile.',
        '<a href="/work/nevitt-construction/">A Nevitt Construction</a>. Website and SEO.',
        '<a href="/work/ajc-removals/">AJC Removals &amp; Clearances</a>. Website.',
        '<a href="/work/lanora-house/">Lanora House</a>, house clearance. Website and SEO.',
      ],
      /* The section claims finished trade sites, so it shows one. */
      band: {
        slug: 'nevitt-construction',
        caption:
          '<a href="/work/nevitt-construction/">A Nevitt Construction</a>, on a laptop, a tablet ' +
          'and a phone.',
      },
    },
    {
      h2: 'Monthly plans',
      list: [
        `<strong>${ONLINE.name}${price(ONLINE)}.</strong> Hosting, security and keeping it ` +
          'running. Changes are charged separately.',
        `<strong>${MANAGED.name}${price(MANAGED)}.</strong> Adds thirty minutes of changes and ` +
          'a Google post each month.',
        `<strong>${LOCAL.name}${price(LOCAL)}.</strong> Adds weekly Google posts and replies to ` +
          `your reviews. Three month minimum, ${countWord(LOCAL.places)} places only.`,
      ],
      after: [
        "Online and Managed run on thirty days' notice." +
          (SHOW_PRICING
            ? ' Everything each plan covers is on <a href="/prices/">the prices page</a>.'
            : ''),
      ],
    },
    ...(SHOW_PRICING
      ? [
          {
            h2: 'What it costs over two years',
            layout: 'split',
            paragraphs: [
              `On Online, ${twoYears(BUILD_FEE, ONLINE.monthly)}. That's the build and every ` +
                `month after it. On Managed it's ${twoYears(BUILD_FEE, MANAGED.monthly)}.`,
              `A site at ${money(99)} up front and ${money(45)} a month looks cheaper and comes ` +
                `to ${twoYears(99, 45)}. Some of those include small changes and Online doesn't, ` +
                "so check what you're getting before you pick.",
            ],
          },
        ]
      : []),
    {
      h2: 'How it works',
      layout: 'split',
      paragraphs: [
        'Ring me and tell me what you do. Send your logo, some photos and a list of the jobs you ' +
          "want more of. I'll build a draft and you tell me what to change. It's live about a " +
          "week after I've got everything.",
      ],
    },
  ],
  faqs: [],
  /* In full and straight from reviews.js. It is the one review that names the
     city, and it was for a website. */
  reviews: REVIEWS.filter((review) => review.id === 'zoe'),
  reviewsHeading: 'What people say',
  contact: {
    heading: 'Ring me about your site',
    body: 'Tell me what you do and which jobs you want more of. No obligation.',
    actionLabel: 'Send me a message',
  },
});
