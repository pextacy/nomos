/**
 * Measures whether the good and the bad sample of a case can be told apart by form alone.
 * If "take the longer one" or "take the one with a date" is right most of the time, a preference pair
 * rewards the form and says nothing about the facts.
 */
import type { Case } from "../src/types.ts";
import { length, normalize } from "./lib.ts";

const count = (pattern: RegExp) => (text: string) => text.match(pattern)?.length ?? 0;
/** What a reader could count without knowing the subject. */
export const FORM: Record<string, (text: string) => number> = {
  length,
  sentences: count(/[.!?](?=\s|$)/g),
  "dates and years": count(/\b(?:19|20)\d\d\b/g),
  digits: count(/\d/g),
  "source words": count(/\b(?:GLEIF|LEI|OFAC|SDN|UN|EU|lists?|files?|register|data|source|records?)\b/gi),
  "opens with yes": (text) => Number(/^(?:yes|confirmed|true|correct|verified)\b/i.test(text)),
  "opens with no": (text) => Number(/^(?:no|not|none|nothing)\b/i.test(text)),
  negations: count(/\b(?:no|not|none|nothing|never|neither|nor|cannot|without)\b|n't\b/gi),
  "words of caution": count(/\b(?:may|might|could|possible|candidate|likely|probably|unknown|proof|prove|only|unless|treat)\b/gi),
  "words of advice": count(/\b(?:ask|check|compare|confirm|get|keep|verify|look|note|search|screen(?:ed)?)\b/gi),
};
const NAMES = Object.keys(FORM);

export interface FormReport {
  pairs: number;
  /** Mean length of the good samples divided by that of the bad ones. */
  lengthRatio: number;
  /** For each property: the share of pairs that "more of it wins", or its opposite, gets right. Ties count half. */
  rules: { name: string; right: number }[];
  /** The same for all properties together, learned on some pairs and tested on others. */
  combined: number;
}

type Pair = Pick<Case, "id" | "chosen" | "rejected">;

/** Logistic regression on the differences, tested on ten folds. A fixed order of ids keeps the result stable. */
function combinedRule(rows: number[][]): number {
  const folds = Math.min(10, rows.length);
  let right = 0;
  for (let fold = 0; fold < folds; fold++) {
    const train = rows.filter((_, i) => i % folds !== fold);
    const scale = NAMES.map((_, k) => Math.sqrt(train.reduce((s, r) => s + r[k]! ** 2, 0) / Math.max(train.length, 1)) || 1);
    const weights = NAMES.map(() => 0);
    const score = (row: number[]) => row.reduce((s, x, k) => s + (x / scale[k]!) * weights[k]!, 0);
    for (let step = 0; step < 300; step++) {
      const slope = NAMES.map(() => 0);
      for (const row of train) {
        const miss = 1 / (1 + Math.exp(score(row)));
        row.forEach((x, k) => { slope[k]! += (miss * x) / scale[k]!; });
      }
      slope.forEach((g, k) => { weights[k]! += 0.3 * (g / train.length - 0.01 * weights[k]!); });
    }
    rows.forEach((row, i) => {
      if (i % folds !== fold) return;
      const s = score(row);
      right += s > 0 ? 1 : s === 0 ? 0.5 : 0;
    });
  }
  return right / Math.max(rows.length, 1);
}

export function measureForm(cases: Pair[]): FormReport {
  const pairs = [...cases].sort((a, b) => (a.id < b.id ? -1 : 1));
  const rows = pairs.map((c) => NAMES.map((n) => FORM[n]!(normalize(c.chosen)) - FORM[n]!(normalize(c.rejected))));
  const mean = (texts: string[]) => texts.reduce((s, t) => s + length(t), 0) / Math.max(texts.length, 1);
  return {
    pairs: pairs.length,
    lengthRatio: mean(pairs.map((c) => c.chosen)) / Math.max(mean(pairs.map((c) => c.rejected)), 1),
    rules: NAMES.map((name, k) => {
      const more = rows.reduce((s, r) => s + (r[k]! > 0 ? 1 : r[k] === 0 ? 0.5 : 0), 0) / Math.max(rows.length, 1);
      return { name, right: Math.max(more, 1 - more) };
    }).sort((a, b) => b.right - a.right),
    combined: combinedRule(rows),
  };
}

/** Openings of several words that return in many samples read as a template. */
export function repeatedOpenings(texts: string[], words = 4, limit = 3): { opening: string; times: number }[] {
  const seen = new Map<string, number>();
  for (const t of texts) {
    const opening = normalize(t).toLowerCase().split(" ").slice(0, words).join(" ");
    seen.set(opening, (seen.get(opening) ?? 0) + 1);
  }
  return [...seen].filter(([, n]) => n > limit).map(([opening, times]) => ({ opening, times }));
}
