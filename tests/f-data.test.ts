/** F83: the limits of the screening, held from outside through the public functions. Every name is invented. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { createScreener } from "../src/sanctions.ts";
import type { SanctionsAnswer } from "../src/types.ts";
import { bundle } from "./helpers.ts";

const DAY = 86_400_000;
const screen = createScreener(bundle(), () => new Date("2026-12-28T00:00:00Z"));

/** Every one-letter change of a name, and a second change of some of them: scores of all sizes. */
function misspellings(name: string): string[] {
  const change = (n: string): string[] =>
    [...n].flatMap((_, i) => [n.slice(0, i) + n.slice(i + 1), ...[..."aox"].map((ch) => n.slice(0, i) + ch + n.slice(i + 1))]);
  const once = change(name);
  return [...new Set([name, ...once, ...once.filter((_, i) => i % 9 === 0).flatMap(change)])];
}

test("F83 the verdict changes at a score of 0.85 and at 0.72, and nowhere else", () => {
  const scores: Record<SanctionsAnswer["verdict"], number[]> = { match: [], possible: [], none: [] };
  for (const name of ["Quorlan Ibekwe Tassinger", "Brothers of Tamzirah", "Zelphine"]) {
    for (const text of misspellings(name)) {
      const a = screen({ name: text });
      scores[a.verdict].push(a.match_score);
      const right = a.match_score >= 0.85 ? "match" : a.match_score >= 0.72 ? "possible" : "none";
      assert.equal(a.verdict, right, `${text}: ${a.match_score}`);
      assert.equal(a.matches.length > 0, a.verdict !== "none", text);
      for (const m of a.matches) assert.ok(m.score >= 0.72, `${text}: a candidate of ${m.score}`);
    }
  }
  // The scores come close to both limits, so a limit that moves by a few hundredths is noticed.
  assert.ok(Math.min(...scores.match) < 0.87, `lowest match ${Math.min(...scores.match)}`);
  assert.ok(Math.max(...scores.possible) > 0.82, `highest possible ${Math.max(...scores.possible)}`);
  assert.ok(Math.min(...scores.possible) < 0.74, `lowest possible ${Math.min(...scores.possible)}`);
  assert.ok(scores.none.length > 100);
});

test("F83 a birth year one off still agrees, two off does not", () => {
  // Listed with 1961 and 1970, neither of them approximate.
  for (const [name, listed] of [["Dravik Olegovich Morvenko", 1961], ["Quorlan Ibekwe Tassinger", 1970]] as const) {
    for (const by of [0, 1, -1]) assert.equal(screen({ name, birth_year: listed + by }).verdict, "match", `${name} ${by}`);
    for (const by of [2, -2]) {
      const a = screen({ name, birth_year: listed + by });
      assert.equal(a.verdict, "possible", `${name} ${by}`);
      assert.ok(a.matches.length > 0, "the entry stays visible");
    }
  }
  // A year that fits never makes a stranger a candidate.
  assert.equal(screen({ name: "Emma Taylor", birth_year: 1961 }).verdict, "none");
});

test("F83 a list is stale after 14 days, counted from the date of the list", () => {
  const lists = bundle();
  // A copy as old as the list itself, so that only the age decides.
  for (const l of lists.lists) l.retrieved_at = `${l.data_date}T00:00:00Z`;
  const oldest = Math.min(...lists.lists.map((l) => Date.parse(l.data_date)));
  const at = (time: number) => createScreener(lists, () => new Date(time))({ name: "Emma Taylor" });
  assert.equal(at(oldest + 14 * DAY).stale, false);
  assert.equal(at(oldest + 14 * DAY + 1).stale, true);
  assert.equal(at(oldest + 14 * DAY + 1).verdict, "none", "an old list changes the warning, not the comparison");
  // Downloaded this minute, but published two months ago: the date of the list counts.
  const now = oldest + 60 * DAY;
  for (const l of lists.lists) l.retrieved_at = new Date(now).toISOString();
  assert.equal(at(now).stale, true);
});
