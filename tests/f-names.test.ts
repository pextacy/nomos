import assert from "node:assert/strict";
import { test } from "node:test";
import {
  compareNames, foldName, hasMixedScripts, isLegalFormOnly, isParticle, isTitle, normalizeName, patronymicsDiffer, readBySound, spaceInitials, tokenKey,
} from "../src/names.ts";

const score = (a: string, b: string): number => compareNames(a, b).score;
const same = (a: string, b: string): void => assert.ok(score(a, b) >= 0.9, `${a} / ${b}: ${score(a, b)}`);
const unlike = (a: string, b: string): void => assert.ok(score(a, b) < 0.72, `${a} / ${b}: ${score(a, b)}`);
/** Found, and never more than "possible". */
const possible = (a: string, b: string): void => {
  const c = compareNames(a, b);
  assert.ok(c.held && c.score >= 0.72 && c.score <= 0.84, `${a} / ${b}: ${c.score}, held ${c.held}`);
};

test("F01 Turkish abbreviations are read in full, San Marino is not", () => {
  assert.ok(compareNames("Kvartzel Enerji San. ve Tic. A.Ş.", "KVARTZEL ENERJI SANAYI VE TICARET ANONIM SIRKETI").exact);
  assert.ok(compareNames("Morvenko İnş. Taah. İth. İhr. Paz. Ltd. Şti.", "Morvenko İnşaat Taahhüt İthalat İhracat Pazarlama Limited Şirketi").exact);
  // A.O. is Anonim Ortaklığı in a Turkish name only.
  assert.ok(compareNames("Türk Kvartzel Yolları A.O.", "Türk Kvartzel Yolları Anonim Ortaklığı").exact);
  assert.ok(compareNames("Kvartzel Bankası T.A.O.", "KVARTZEL BANKASI TÜRK ANONİM ORTAKLIĞI").exact);
  assert.deepEqual(normalizeName("AO Kvartzel").legalForms, ["ao"]);
  assert.deepEqual(normalizeName("Kvartzel A.O.").legalForms, ["ao"]);
  for (const s of ["San Marino Trading", "San Francisco Foods Ltd", "Octavio Paz"]) assert.equal(foldName(s), s.toLowerCase());
});

test("F02 Abd al-, Abdul and the one-word form are one name", () => {
  for (const s of ["Abd al-Malik Morvenko", "Abdulmalik Morvenko", "Abdel Malik Morvenko", "Abdelmalik Morvenko"]) same(s, "Abdul Malik Morvenko");
  same("Abd ar-Rahman Tassinger", "Abdurrahman Tassinger");
  unlike("Abd al-Malik Morvenko", "Abdul Karim Tassinger");
});

test("F03 the Arabic stretching sign is ignored", () => {
  assert.equal(foldName("سمـــير حداد"), foldName("سمير حداد"));
  assert.equal(foldName("حـداد"), foldName("حداد"));
  assert.notEqual(foldName("سمير"), foldName("سمر"));
});

test("F04 Persian letters have their own sounds, Arabic ones keep theirs", () => {
  assert.ok(score("غلامرضا کریمی", "Gholamreza Karimi") >= 0.72);
  assert.ok(score("حمیدرضا خامنه‌ای", "Hamidreza Khamenei") >= 0.72);
  assert.equal(foldName("طیبہ").at(-1), "a"); // the final h is silent
  assert.equal(foldName("رياض"), "ryad");
});

test("F05 Greek ντ, μπ and γκ inside a word are also read as d, b and g", () => {
  same(readBySound("Ραμζάν Καντίροφ")!, "Ramzan Kadirov");
  assert.equal(readBySound("Αλμπέρτο"), "alberto");
  assert.equal(readBySound("Νίκος Παπαδάκης"), null);
});

test("F06 Korean spellings meet, held at possible and only between Korean names", () => {
  possible("Choi Ryong-hae", "CHOE Ryong Hae");
  possible("Lee Yeong-ho", "RI Yong Ho");
  possible("Park Min-il", "PAK Min Il");
  unlike("Bruce Lee", "Bruce Ri");
  // A given name in one word is a second reading, which the lookup holds.
  assert.equal(readBySound("Kim Jongeun"), "kim jong eun");
  assert.equal(readBySound("Jeongeun Kim"), "jeong eun kim");
  possible(readBySound("Kim Jeongeun")!, "Kim Jong Un");
  assert.equal(readBySound("Bruce Lee"), null);
  assert.equal(readBySound("Morvenko Jongeun"), null);
  unlike("Young Living", "Jong Living");
});

test("F07 titles are set aside, also in other languages, but not in the name of a company", () => {
  for (const t of ["Mr.", "President", "Ayatollah", "CEO", "Sheikh", "Sayın", "Господин", "Prime Minister Dr."]) same(`${t} Dravik Morvenko`, "Dravik Morvenko");
  assert.ok(isTitle("ayatollah") && !isTitle("morvenko"));
  assert.ok(score("President Kvartzel Ltd", "Kvartzel Ltd") < score("President Kvartzel", "Kvartzel"));
});

test("F08 look-alike letters of another alphabet are read by their shape", () => {
  for (const [a, b] of [["HAMA\u0405", "HAMAS"], ["\u0405BERBANK", "SBERBANK"], ["\u0392ANK Kvartzel", "Bank Kvartzel"]] as const) {
    assert.equal(foldName(a), b.toLowerCase());
    assert.ok(hasMixedScripts(a) && !hasMixedScripts(b));
    assert.ok(compareNames(a, b).reasons.some((r) => r.includes("two alphabets")));
  }
  assert.equal(foldName("Мoсква"), "moskva"); // a Latin o in a Russian word
  assert.equal(readBySound("НАМАС"), "HAMAC");
  assert.ok(!hasMixedScripts("Банк Kvartzel"));
  assert.equal(foldName("Сахара"), "sakhara");
});

test("F09 invisible characters, small capitals and signs used as letters", () => {
  assert.equal(foldName("Kva\ufe0frt\u3164zel\u20dd"), "kvartzel");
  assert.equal(foldName("ᴋᴠᴀʀᴛᴢᴇʟ"), "kvartzel");
  assert.equal(foldName("Kv@rtzel"), "kvartzel");
  assert.equal(foldName("Ozmarin$"), "ozmarins");
  assert.equal(readBySound("Kv4rtz3l"), "Kvartzel");
  assert.equal(foldName("info@kvartzel.com"), "info kvartzel com");
  assert.equal(readBySound("B2B Media 2024"), null);
});

test("F10 letters spaced out are one word, initials and legal forms are not", () => {
  assert.equal(foldName("D R A V I K  M O R V E N K O"), "dravik morvenko");
  assert.equal(foldName("K-V-A-R-T-Z-E-L Trading"), "kvartzel trading");
  same("D R A V I K M O R V E N K O", "Dravik Morvenko");
  assert.equal(foldName("J R R Tassinger"), "j r r tassinger");
  assert.deepEqual(normalizeName("Kvartzel s p z o o").tokens, ["kvartzel"]);
});

test("F11 initials need no space", () => {
  assert.equal(spaceInitials("V.V.Morvenko"), "V.V. Morvenko");
  possible("D.P.Morvenko", "Dravik Petrovich Morvenko");
  possible("Д.П.Морвенко", "Morvenko Dravik Petrovich");
  unlike("A.B.Morvenko", "Dravik Petrovich Morvenko");
  assert.equal(spaceInitials("Kvartzel S.A."), "Kvartzel S.A.");
});

test("F12 a different patronymic is evidence against", () => {
  const c = compareNames("Dravik Petrovich Morvenko", "Dravik Ivanovich Morvenko");
  assert.ok(c.held && c.score <= 0.84 && c.reasons.some((r) => r.includes("patronymics")));
  assert.ok(patronymicsDiffer("Дравик Сергеевич Морвенко", "Dravik Ivanovich Morvenko"));
  assert.ok(!patronymicsDiffer("Дравик Сергеевич Морвенко", "Dravik Sergeyevich Morvenko"));
  assert.ok(!patronymicsDiffer("Dravik Morvenko", "Dravik Ivanovich Morvenko"));
});

test("F13 consonants alone prove only a rare name that was asked in Arabic script", () => {
  // Latin letters against an Arabic alias: never proof.
  possible("Samir Makhlouf", "سمير مخلوف");
  assert.ok(compareNames("Hüseyin Çetin", "حسن قطانة").score <= 0.84);
  // Arabic letters give all that they can. Two uncommon words with fitting long vowels are enough.
  const c = compareNames("سمير مخلوف", "Samir Makhlouf");
  assert.ok(!c.held && c.score >= 0.85, `${c.score}`);
  possible("كريم مخلوف", "Karim Makhlouf"); // one uncommon word of two
  assert.ok(compareNames("سمر مخلوف", "Samir Makhloof").score >= 0.72);
  assert.ok(compareNames("سمر مخلوف", "Sameer Makhlouf").held); // a long vowel that was not written
  unlike("خالد محمد", "Khalid Mahmud"); // Muhammad is not Mahmud
  assert.ok(compareNames("حسن محمد", "Hussein Muhammad").score <= 0.84);
  assert.ok(compareNames("محمد", "Muhammad").exact);
});

test("F14 one word that agrees only in sound is at most possible", () => {
  possible("Bayer", "BAJER S.R.L.");
  possible("Morwenko", "Morvenko");
  // Spellings of one well-known name, and names of two words, are not held.
  assert.ok(!compareNames("Hizbullah", "Hezbollah").held);
  assert.ok(!compareNames("Dravik Morwenko", "Dravik Morvenko").held);
});

test("F15 established foreign forms and pet names find the name, held at possible", () => {
  possible("Beşar Esad", "Bashar Assad");
  possible("Ali Hamaney", "Ali Khamenei");
  possible("Eugene Morvenko", "Yevgeny Morvenko");
  possible("Vova Morvenko", "Vladimir Morvenko");
  unlike("Vova Morvenko", "Yevgeny Tassinger");
});

test("F16 more legal forms, also native ones", () => {
  for (const s of ["ЗАТ Квартзел", "ТзОВ Квартзел", "ИП Квартзел", "Kvartzel Kollektif Şirketi", "OÜ Kvartzel"]) {
    const n = normalizeName(s);
    assert.deepEqual(n.tokens, ["kvartzel"], s);
    assert.equal(n.legalForms.length, 1, s);
  }
  assert.deepEqual(normalizeName("شركة النور المحدودة").tokens, normalizeName("النور").tokens);
  assert.deepEqual(normalizeName('קבוצה בע"מ').tokens, ["קבוצה"]);
  assert.deepEqual(normalizeName("腾讯科技(深圳)有限公司"), { ...normalizeName("腾讯科技(深圳)有限公司"), tokens: ["腾讯科技", "深圳"], legalForms: ["ltd"] });
  assert.deepEqual(normalizeName("Kvartzel Anonim Şirketi MORVEN").tokens, ["kvartzel", "morven"]);
  assert.deepEqual(normalizeName("IP Kvartzel").tokens, ["ip", "kvartzel"]); // Latin letters: not a sole trader
});

test("F17 Serbian Đ and Ђ meet, and Russian ё is read both ways", () => {
  same("Ђорђе Морвенко", "Đorđe Morvenko");
  same("Djordje Morvenko", "Đorđe Morvenko");
  assert.equal(foldName("Đức Đinh"), "duc dinh");
  assert.equal(tokenKey("gorbachyov"), tokenKey(foldName("Горбачёв")));
  assert.equal(tokenKey("fyodorov"), tokenKey(foldName("Фёдоров")));
  assert.notEqual(tokenKey("toyota"), tokenKey("teta"));
});

test("F18 reasons quote the words as they were written, the caller's first", () => {
  const spelled = compareNames("Morwenko Dravik", "Dravik Morvenko").reasons.join(". ");
  assert.match(spelled, /"Morwenko" and "Morvenko"/);
  assert.match(compareNames("Dravik Morvenko", "Morwenko Dravik").reasons.join(". "), /"Morvenko" and "Morwenko"/);
  assert.match(compareNames("سمير حداد", "Samir Haddad").reasons.join(". "), /"سمير" and "Samir"/);
  assert.match(compareNames("Kvartzel San. Tic. A.Ş.", "Kvartzel Ozmarin").reasons.join(". "), /"San"|"San\."/);
  assert.doesNotMatch(compareNames("KVARTZEL", "Kvartzel").reasons.join(" "), /folding/);
});

test("helpers for the two lookups", () => {
  for (const s of ["Ltd", "A.Ş.", "Co., Ltd.", "San. ve Tic.", "LLC"]) assert.ok(isLegalFormOnly(s), s);
  for (const s of ["Kvartzel Ltd", "x", ""]) assert.ok(!isLegalFormOnly(s), s);
  assert.ok(isParticle("al") && isParticle("bin") && !isParticle("morvenko"));
});

test("hostile input stays cheap with the new readings", () => {
  const start = performance.now();
  for (const s of ["đa".repeat(500), "a ".repeat(500), "ﷺ".repeat(300), "НA".repeat(500), "a1b2".repeat(250), "san tic ".repeat(120), "a.b.".repeat(250), "abd al ".repeat(140), "@a".repeat(500), "ντ".repeat(500)]) {
    normalizeName(s);
    readBySound(s);
    compareNames(s, `${s} x`);
  }
  assert.ok(performance.now() - start < 1000);
});
