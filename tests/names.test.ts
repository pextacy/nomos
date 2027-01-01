import assert from "node:assert/strict";
import { test } from "node:test";
import { compareNames, foldName, makeTokenWeight, normalizeName, readBySound, tokenKey } from "../src/names.ts";

test("folding removes case, accents, punctuation and invisible characters", () => {
  assert.equal(foldName("  Žofie   ÅNGSTRÖM-Łuk "), foldName("zofie angstrom luk"));
  assert.equal(foldName("O'Hara"), "ohara");
  assert.equal(foldName("Kvar\u200btzel"), "kvartzel");
  assert.equal(foldName("Ｋｖａｒｔｚｅｌ"), "kvartzel");
  assert.equal(foldName("Fox & Hen"), "fox and hen");
});

test("Cyrillic, Greek and Arabic names meet their Latin spelling", () => {
  for (const [other, latin] of [["Дравик Морвенко", "Dravik Morvenko"], ["Νίκος Παπαδάκης", "Nikos Papadakis"]] as const) {
    assert.match(foldName(other), /^[a-z ]+$/);
    assert.ok(compareNames(other, latin).score >= 0.85, `${other}: ${compareNames(other, latin).score}`);
  }
  // Arabic does not write short vowels, so it agrees in consonants only.
  assert.ok(compareNames("سمير حداد", "Samir Haddad").score > 0.7);
});

test("frequent Persian and Arabic words are read as they are usually spelled", () => {
  for (const s of ["بانک ملی ایران", "بنك ملي ايران", "بانك ملى إيران"]) assert.equal(foldName(s), "bank melli iran", s);
  // Finding: "سپه" became "spa" and was dropped as the Italian legal form, which left only "bank".
  assert.deepEqual(normalizeName("بانک سپه"), { original: "بانک سپه", folded: "bank sepah", tokens: ["bank", "sepah"], legalForms: [] });
});

test("a Cyrillic letter that looks Latin does not hide a name", () => {
  assert.ok(compareNames("Kv\u0430rtzel Morvenko", "Kvartzel Morvenko").score >= 0.9);
});

test("legal forms are split off, whatever their spelling", () => {
  const tokens = (s: string) => normalizeName(s).tokens;
  for (const s of ["Kvartzel Ltd", "KVARTZEL LIMITED", "Kvartzel GmbH", "Kvartzel S.A.", "ООО Квартзел"]) {
    assert.deepEqual(tokens(s), ["kvartzel"], s);
    assert.ok(normalizeName(s).legalForms.length > 0, s);
  }
  assert.deepEqual(normalizeName("Kvartzel Ltd").legalForms, normalizeName("Kvartzel Limited").legalForms);
});

test("a name that is nothing but a legal form or generic words keeps its words", () => {
  assert.ok(normalizeName("Ltd").tokens.length > 0);
  // Finding: "KK" was read as a Japanese legal form, which left only "Holding".
  assert.ok(normalizeName("KK Holding GmbH").tokens.includes("kk"));
});

test("common spellings share one key, different names do not", () => {
  for (const [a, b] of [["sergey", "sergei"], ["mohammed", "muhammad"], ["yusuf", "youssef"]] as const) assert.equal(tokenKey(a), tokenKey(b));
  assert.notEqual(tokenKey("morvenko"), tokenKey("tassinger"));
});

test("comparison is symmetric, bounded and gives reasons", () => {
  const names = ["Dravik Morvenko", "Morvenko Dravik", "Dravik Morvenka", "Kvartzel Trading", "Ozmarin Bank", "", "Ltd"];
  for (const a of names) {
    for (const b of names) {
      const ab = compareNames(a, b);
      assert.equal(ab.score, compareNames(b, a).score, `${a} / ${b}`);
      assert.ok(ab.score >= 0 && ab.score <= 1);
      assert.ok(ab.reasons.length > 0);
    }
  }
});

test("word order and small slips lower the score a little, other names a lot", () => {
  const same = compareNames("Dravik Morvenko", "Morvenko Dravik");
  assert.ok(same.exact && same.score >= 0.9);
  const typo = compareNames("Dravik Morvenko", "Dravik Morvemko");
  assert.ok(!typo.exact && typo.score > 0.7 && typo.score < same.score);
  assert.ok(compareNames("Dravik Morvenko", "Quorlan Tassinger").score < 0.4);
});

test("one shared common word is not a match", () => {
  assert.ok(compareNames("Kvartzel Trading", "Ozmarin Trading").score < 0.6);
  assert.ok(compareNames("Ivan Morvenko", "Ivan Tassinger").score < 0.72);
});

test("rare words weigh more than frequent and generic ones", () => {
  const weight = makeTokenWeight([...Array.from({ length: 300 }, (_, i) => `Delvor Firm${i}`), "Kvartzel Trading"]);
  assert.ok(weight("kvartzel") > weight("delvor"));
  assert.ok(weight("delvor") > weight("trading"));
});

test("Hangul and Hebrew are read by sound, Han is not guessed", () => {
  assert.match(readBySound("박지수") ?? "", /^[a-z ]+$/);
  assert.notEqual(readBySound("דוד לוי"), null);
  assert.equal(readBySound("山田"), null);
  assert.equal(readBySound("Morvenko"), null);
});

test("hostile input stays cheap", () => {
  const start = performance.now();
  normalizeName("a.".repeat(100_000));
  compareNames("abdul ".repeat(2000), "abdul ".repeat(2000));
  compareNames("x".repeat(50_000), "y".repeat(50_000));
  assert.ok(performance.now() - start < 2000);
});
