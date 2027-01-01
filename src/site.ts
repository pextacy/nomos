/**
 * What all pages share: the look, the header and the footer. No framework, and nothing is loaded from other sites: the fonts are served from /fonts.
 * Nothing on the site is green: "no findings" is not a clearance and must not look like one.
 */
import { createHash } from "node:crypto";
import { FIRST, FONT_CSS } from "./fonts.ts";
import { BASE } from "./style/base.ts";
import { HERO } from "./style/hero.ts";
import { INNER } from "./style/inner.ts";
import { REPORT } from "./style/report.ts";

/** The order counts: later parts may refine earlier ones. */
const STYLE = [FONT_CSS, BASE, HERO, REPORT, INNER].join("");

const hash = (s: string): string => `'sha256-${createHash("sha256").update(s).digest("base64")}'`;

const ICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Crect width='16' height='16' rx='3' fill='%231d3fd1'/%3E%3Cpath d='M5 12V4l6 8V4' fill='none' stroke='%23fff' stroke-width='2'/%3E%3C/svg%3E";

const NAV: [string, string][] = [["/how-it-works", "How it works"], ["/sources", "Sources"], ["/developers", "Developers"], ["/limits", "Limits"]];

export interface Site { html: string; csp: string }
/** A whole page. `main` and `script` are our own text, never input. Only our own style and script run, and only this service is asked. */
export function site(path: string, title: string, description: string, main: string, script = ""): Site {
  const links = NAV.map(([to, text]) => `<a href="${to}"${to === path ? ' aria-current="page"' : ""}>${text}</a>`).join("");
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${description}">
<link rel="icon" href="${ICON}">
<link rel="preload" href="${FIRST}" as="font" type="font/woff2" crossorigin>
<style>${STYLE}</style>
</head>
<body>
<a class="skip" href="#main">Skip to the content</a>
<header class="nav"><div class="wrap bar">
<p class="mark"><a href="/">Nomos</a></p>
<nav aria-label="Pages">${links}</nav>
</div></header>
${main}
<footer class="foot"><div class="wrap">
<p>A name match is a candidate, not proof of identity. Not legal advice.</p>
<p>Names are not logged here. A company name is sent to GLEIF to look it up. <a href="/limits#privacy">Privacy</a></p>
</div></footer>
${script && `<script>${script}</script>\n`}</body>
</html>
`;
  const csp = `default-src 'none'; ${script && `script-src ${hash(script)}; `}style-src ${hash(STYLE)}; connect-src 'self'; img-src data:; font-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`;
  return { html, csp };
}
