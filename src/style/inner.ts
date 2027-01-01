/** How it works, Sources, Developers, Limits and the page for a wrong address. Everything is inside .doc. */
export const INNER = String.raw`
.doc .top { padding-top: clamp(2rem, 6vh, 3.6rem); }
.doc .top p { margin-top: .8rem; font-size: 1.2rem; line-height: 1.45; color: var(--soft); max-width: 44rem; text-wrap: pretty; }
.doc section { padding-top: 3.2rem; }
.doc h2 { margin: 0; font-size: 1.6rem; line-height: 1.25; scroll-margin-top: 1rem; }
.doc h3 { margin: 0; font-size: 1.0625rem; line-height: 1.4; }
.doc p { margin: .5rem 0 0; max-width: 44rem; color: var(--soft); } .doc p b, .doc p code { color: var(--ink); }
.doc ul.plain { color: var(--soft); } .doc ul.plain b { color: var(--ink); }
.doc .note { font-size: .96rem; }

.doc .steps { margin: 1.1rem 0 0; padding: 0; list-style: none; counter-reset: s; border-bottom: 1px solid var(--hair); }
.doc .steps > li { counter-increment: s; display: grid; gap: .8rem 3rem; padding: 1.2rem 0; border-top: 1px solid var(--hair); }
.doc .steps h3::before { content: counter(s) ". "; }
.doc .steps .say p { margin-top: .15rem; }
.doc .stage { display: grid; grid-template-columns: minmax(0, 1fr) 8.5rem; gap: 1.2rem; align-items: start; }
.doc .names p { margin: 0; color: var(--ink); font-weight: 600; } .doc .names .hand { color: var(--soft); font-weight: 400; }
.doc .call { margin: 0; color: var(--soft); font-size: .96rem; line-height: 1.5; } .doc .call b { display: block; font-size: 1.0625rem; font-weight: 600; font-variant-numeric: tabular-nums; }
.doc mark { background: none; color: inherit; text-decoration: underline; text-decoration-color: var(--blue); text-decoration-thickness: 2px; text-underline-offset: .2em; }
.doc .aside { text-decoration: line-through; } .doc .faint { color: var(--line); font-weight: 400; }
@media (min-width: 56rem) { .doc .steps > li { grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); } }

/* Three things side by side: verdicts, outcomes, rules of the lookup. */
.doc .three { display: grid; grid-template-columns: 1fr; gap: 1.3rem 2.5rem; margin: 1.2rem 0 0; }
.doc .three > div { min-width: 0; padding-top: 1rem; border-top: 1px solid var(--hair); } .doc .three dt { color: var(--ink); font-weight: 700; } .doc .three dd { margin-top: .2rem; color: var(--soft); } .doc .three dd b { color: var(--ink); } .doc .three p { margin-top: .2rem; }

/* Tables scroll in their own box. */
.doc .sheet { overflow-x: auto; margin-top: 1rem; }
.doc table { width: 100%; border-collapse: collapse; font-size: 1rem; }
.doc caption { text-align: start; color: var(--soft); padding-bottom: .4rem; }
.doc th, .doc td { padding: .7rem 1.2rem .7rem 0; text-align: start; vertical-align: top; border-top: 1px solid var(--hair); font-variant-numeric: tabular-nums; }
.doc tbody th { font-weight: 600; } .doc thead th { border-top: 0; color: var(--soft); font-weight: 400; }
.doc td code { white-space: nowrap; }
@media (max-width: 40rem) {
  .doc [aria-labelledby=verdicts] table { min-width: 34rem; }
  /* On a phone each row becomes a block, so that no column is out of sight. */
  .doc [aria-labelledby=taken] thead { position: absolute; left: -99rem; }
  .doc [aria-labelledby=taken] :is(tbody, tr, tbody th, td) { display: block; }
  .doc [aria-labelledby=taken] tr { padding: .7rem 0; border-top: 1px solid var(--hair); }
  .doc [aria-labelledby=taken] :is(tbody th, td) { padding: .1rem 0; border: 0; }
  .doc [aria-labelledby=taken] td:last-child { color: var(--soft); }
}

.doc .two, .doc .beside { display: grid; gap: 0 3rem; } .doc :is(.two, .beside) > * { min-width: 0; }
@media (min-width: 56rem) { .doc .two, .doc .beside { grid-template-columns: repeat(2, minmax(0, 1fr)); } .doc .three { grid-template-columns: repeat(3, minmax(0, 1fr)); } .doc .beside .sheet { margin-top: .2rem; } }

.doc .origins { display: grid; gap: 1rem; padding-top: 2.2rem; } .doc .origin { min-width: 0; padding: 1.3rem 1.4rem 1.4rem; border: 1px solid var(--hair); border-radius: var(--round); }
.doc .origin h2 { font-size: 1.2rem; } .doc .origin p { margin: 0; }
.doc .origin dl { grid-template-columns: 8rem minmax(0, 1fr); font-size: .98rem; }
@media (min-width: 56rem) { .doc .origins { grid-template-columns: 1fr 1fr; } }

.doc .toc { margin-top: 1.2rem; } .doc .toc ul { display: flex; flex-wrap: wrap; gap: .2rem 1.3rem; list-style: none; margin: 0; padding: 0; } .doc .toc a { text-decoration: none; } .doc .toc a:hover { text-decoration: underline; }
.doc .route { display: grid; gap: 1rem 3rem; } .doc .route > * { min-width: 0; }
@media (min-width: 56rem) { .doc .route { grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr); } }
.doc .code-box { position: relative; } .doc .code-box p, .doc .sample summary { margin: 0; font-size: .96rem; font-weight: 600; color: var(--ink); }
.doc .sample { margin-top: 1rem; } .doc .shell { margin-top: .4rem; }
.doc .str, .doc .val { color: var(--blue); }
.doc .copy { position: absolute; top: -.3rem; right: 0; padding: .4rem 0; border: 0; background: none; color: var(--blue); font-size: .94rem; }

.doc .reach { display: grid; gap: 1rem; margin-top: 2.2rem; } .doc .reach > div { padding: 1.3rem 1.4rem 1.4rem; border: 1px solid var(--hair); border-radius: var(--round); }
.doc .reach h2 { font-size: 1.2rem; } .doc .reach ul { margin: .5rem 0 0; padding: 0; list-style: none; color: var(--soft); } .doc .reach li + li { margin-top: .25rem; }
@media (min-width: 48rem) { .doc .reach { grid-template-columns: 1fr 1fr; } }
.doc .faq { margin-top: .9rem; border-bottom: 1px solid var(--hair); }
.doc .faq details { border-top: 1px solid var(--hair); } .doc .faq summary { padding: .85rem 0; } .doc .faq summary:hover { color: var(--blue); }
.doc .faq p { margin: 0 0 1.1rem; } .doc .faq strong { color: var(--ink); }
.doc .path { display: grid; gap: 1.4rem 2.5rem; list-style: none; margin: 1.1rem 0 0; padding: 0; } .doc .path b { color: var(--soft); font-weight: 400; } .doc .path p { margin-top: .2rem; }
@media (min-width: 48rem) { .doc .path { grid-template-columns: repeat(3, minmax(0, 1fr)); } .doc .path.four { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (min-width: 60rem) { .doc .path.four { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
`;
