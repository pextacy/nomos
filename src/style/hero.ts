/** The first screen of the home page: one sentence and one question. */
export const HERO = String.raw`
.hero { padding: clamp(2.4rem, 8vh, 5.2rem) 0 0; text-align: center; }
.hero p { margin: .9rem auto 0; max-width: 38rem; font-size: 1.2rem; line-height: 1.45; color: var(--soft); text-wrap: balance; }
.tool { scroll-margin-top: 1rem; max-width: 56rem; margin: 2.2rem auto 0; }
.switch { display: flex; justify-content: center; gap: 1.6rem; margin: 0 0 .9rem; }
.switch button { border: 0; border-bottom: 2px solid transparent; background: none; color: var(--soft); padding: .4rem 0; }
.switch button:hover { color: var(--ink); }
.switch button[aria-pressed=true] { color: var(--ink); border-color: var(--blue); }
.ask + .ask { margin-top: 1.6rem; }
/* One box: the fields stand side by side in it, with the button at the end. */
.fields { display: grid; align-items: stretch; padding: .5rem; border: 1px solid var(--line); border-radius: .95rem; background: var(--sheet); box-shadow: 0 10px 30px -12px rgb(16 19 28 / .16); }
.fields:focus-within { border-color: var(--blue); box-shadow: 0 0 0 1px var(--blue), 0 10px 30px -12px rgb(16 19 28 / .16); }
.field { min-width: 0; padding: .35rem .9rem .3rem; }
.field label { display: block; font-size: .92rem; line-height: 1.4; color: var(--soft); }
.field label i { font-style: normal; }
.field input { display: block; width: 100%; height: 2rem; padding: 0; border: 0; border-radius: 0; background: none; color: var(--ink); font: 600 1.2rem/1.5 var(--text); text-align: left; text-overflow: ellipsis; }
.field input:focus { outline: 0; }
.field input[aria-invalid=true] { box-shadow: 0 2px 0 var(--review); }
.go { min-height: 3.5rem; padding: 0 1.5rem; color: var(--on-blue); background: var(--blue); border: 0; border-radius: .6rem; white-space: nowrap; }
.go:hover { background: var(--blue-deep); }
.go[aria-disabled=true] { opacity: .75; cursor: progress; }
@media (min-width: 48rem) {
  #partner .fields { grid-template-columns: minmax(0, 1fr) 14rem auto; }
  #person .fields { grid-template-columns: minmax(0, 1fr) 11.5rem 7rem auto; }
  .field + .field { border-inline-start: 1px solid var(--hair); }
}
@media (max-width: 47.99rem) {
  .field { padding-block: .6rem; } .field + .field { border-top: 1px solid var(--hair); }
  #person .fields { grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr); }
  #person .field:first-child, #person .go { grid-column: 1 / -1; }
}
.fault { margin: .9rem 0 0; color: var(--review); font-weight: 600; text-align: center; }
.fault:empty { display: none; }
.tries { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: center; gap: 0 1.1rem; margin: .9rem 0 0; font-size: 1rem; color: var(--soft); }
.tries button { border: 0; background: none; padding: .35rem 0; font-weight: 400; font-size: inherit; color: var(--blue); }
.tries button:hover { text-decoration: underline; text-underline-offset: .22em; }
#status { margin: .8rem 0 0; color: var(--soft); text-align: center; }
/* Afterwards the answer says it all; the line stays for screen readers. */
#status:empty, #status.told { position: absolute; left: -99rem; }
`;
