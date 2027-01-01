/** The answer to a question: verdict, sources, details. */
export const REPORT = String.raw`
.report { margin-top: 2.8rem; scroll-margin-top: 1rem; }
.verdict { margin-bottom: 1.8rem; overflow-wrap: anywhere; }
.verdict h2, .verdict .word { margin: 0; font-weight: 700; font-size: 2.2rem; line-height: 1.15; letter-spacing: -.02em; }
.verdict.hold h2 { color: var(--hold); } .verdict.review h2 { color: var(--review); } .verdict.busy { color: var(--soft); }
.verdict .means { margin: .35rem 0 0; font-size: 1.2rem; font-weight: 600; }
.verdict .sum { margin: .6rem 0 0; max-width: 48rem; color: var(--soft); }
.verdict .full { margin-top: .7rem; }

.sources { display: grid; grid-template-columns: 1fr 1fr; gap: 1.2rem 2rem; list-style: none; margin: 0; padding: 1.5rem 0 0; border-top: 1px solid var(--hair); }
.sources b { display: block; font-weight: 600; }
.sources strong { display: block; font-weight: 600; } .sources strong:empty { display: none; }
.sources small { display: block; font-size: .94rem; line-height: 1.45; color: var(--soft); }
.sources small a { color: inherit; white-space: nowrap; }
.sources [data-state=busy] strong { color: var(--soft); } .sources [data-state=hit] strong { color: var(--hold); } .sources [data-state=open] strong { color: var(--review); }
.sources [data-state] b { color: var(--soft); font-weight: 400; }
@media (min-width: 60rem) { .sources { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
.quiet { margin: 1.5rem 0 0; color: var(--soft); font-size: .96rem; }

.part { margin-top: 1.8rem; padding-top: 1.5rem; border-top: 1px solid var(--hair); }
.part h3 { margin: 0; font-size: 1.35rem; line-height: 1.3; }
.part .says { margin: .15rem 0 0; font-weight: 600; }
.part > h4 { margin: 1.3rem 0 0; font-size: 1.0625rem; }
.part p { margin: .6rem 0 0; max-width: 44rem; overflow-wrap: anywhere; }
.part ul.plain { overflow-wrap: anywhere; max-width: 50rem; }
.entries { list-style: none; margin: 1rem 0 0; padding: 0; display: grid; gap: .8rem; }
.entries li { min-width: 0; padding: 1rem 1.2rem 1.1rem; border: 1px solid var(--hair); border-radius: var(--round); }
.entries h4 { margin: 0; font-size: 1.0625rem; overflow-wrap: anywhere; }
.entries p { margin: .1rem 0 0; color: var(--soft); }
.entries dl { margin-top: .6rem; font-size: .97rem; grid-template-columns: 6.5rem minmax(0, 1fr); }
.more { margin-top: .9rem; } .more summary, .raw summary, .full summary { width: fit-content; color: var(--blue); }
.part .quiet { margin-top: .8rem; font-size: .94rem; }
@media (min-width: 56rem) { .pair.one .entries { grid-template-columns: repeat(2, minmax(0, 1fr)); } .pair.two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 3rem; } }
`;
