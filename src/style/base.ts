/**
 * Colours, type, buttons, header, footer, and the parts that several pages share.
 * White, black and one blue. Red and amber appear only as the words of an answer. The site does not follow a dark system theme.
 */
export const BASE = String.raw`
:root {
  color-scheme: light;
  --ground: #ffffff; --panel: #f6f7f9; --sheet: #ffffff; --ink: #10131c; --soft: #59606f; --line: #7d8494; --hair: #e4e7ec;
  --blue: #1d3fd1; --blue-deep: #152f9f; --on-blue: #ffffff; --hold: #b3152d; --review: #855000;
  --text: "Nomos Text", "Avenir Next", "Segoe UI", Roboto, "Noto Sans", system-ui, sans-serif;
  --mono: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
  --round: .75rem;
}
* { box-sizing: border-box; }
[hidden] { display: none !important; }
html { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
body { margin: 0; background: var(--ground); color: var(--ink); font: 1.0625rem/1.55 var(--text); }
a { color: var(--blue); text-decoration-color: color-mix(in srgb, currentColor 35%, transparent); text-underline-offset: .22em; }
a:hover { text-decoration-color: currentColor; }
:focus-visible { outline: 2px solid var(--blue); outline-offset: 2px; border-radius: .25rem; }
button { font: 600 1rem/1.2 var(--text); color: inherit; cursor: pointer; }
.wrap { max-width: 66rem; margin: 0 auto; padding-inline: clamp(1rem, 4vw, 2rem); }
.skip { position: absolute; left: -99rem; }
.skip:focus { left: 1rem; top: .5rem; background: var(--sheet); padding: .5rem 1rem; z-index: 1; }
h1, h2, h3, h4 { font-weight: 700; letter-spacing: -.012em; }
h1 { margin: 0; font-size: clamp(2.2rem, 4.6vw, 3.25rem); line-height: 1.1; letter-spacing: -.025em; text-wrap: balance; }
dl { display: grid; grid-template-columns: 7.5rem minmax(0, 1fr); gap: .35rem 1rem; margin: .8rem 0 0; font-size: 1rem; }
dt { color: var(--soft); } dd { margin: 0; overflow-wrap: anywhere; }
code, .code { font-family: var(--mono); font-size: .88em; }
details summary { cursor: pointer; font-weight: 600; }
pre { overflow: auto; max-height: 30rem; margin: .8rem 0 0; padding: 1rem 1.1rem; background: var(--panel); border-radius: var(--round); font: .82rem/1.6 var(--mono); }
ul.plain { margin: .7rem 0 0; padding-inline-start: 1.15rem; max-width: 44rem; } .plain li + li { margin-top: .4rem; } .plain li::marker { color: var(--line); }

.nav { border-bottom: 1px solid var(--hair); }
.bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0 1.6rem; padding-block: .8rem; }
.mark { margin: 0; font-weight: 800; font-size: 1.35rem; letter-spacing: -.02em; }
.mark a { display: block; padding: .2rem 0; color: var(--ink); text-decoration: none; }
.bar nav { display: flex; flex-wrap: wrap; gap: 0 1.6rem; font-size: 1rem; }
.bar nav a { padding: .4rem 0; color: var(--soft); text-decoration: none; }
.bar nav a:hover { color: var(--ink); } .bar nav a[aria-current] { color: var(--ink); font-weight: 600; }

.pill { display: inline-block; padding: .7rem 1.15rem; border: 1px solid var(--blue); border-radius: .55rem; background: var(--blue); color: var(--on-blue); font-weight: 600; text-decoration: none; }
.pill:hover { background: var(--blue-deep); }
.pill.plain { background: var(--sheet); border-color: var(--hair); color: var(--ink); } .pill.plain:hover { border-color: var(--line); }
.acts { display: flex; flex-wrap: wrap; gap: .6rem; margin-top: 1.3rem; }

.foot { margin-top: 3rem; border-top: 1px solid var(--hair); font-size: .94rem; color: var(--soft); }
.foot .wrap { padding-block: 1.3rem 1.8rem; } .foot p { margin: 0; } .foot a { color: inherit; }
`;
