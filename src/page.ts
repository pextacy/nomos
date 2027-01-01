/**
 * The home page at /: the question form and the four sources. The answer appears between them, and its details below.
 * It is kept to one screen; everything that explains is on the other pages.
 */
import { HERO_HTML } from "./home/hero.ts";
import { REPORT_HTML, SCRIPT } from "./home/report.ts";
import { site } from "./site.ts";

const MAIN = `<main id="main" class="wrap">
${HERO_HTML}
${REPORT_HTML}
<noscript><p>Without JavaScript the forms still work, and answer with plain data (JSON).</p></noscript>
</main>`;

const home = site("/", "Nomos: know who you are signing with",
  "Check a business partner against the public company register and the OFAC, UN and EU sanctions lists. Every answer shows its source and date.", MAIN, SCRIPT);
export const PAGE = home.html;
export const PAGE_CSP = home.csp;
