/**
 * Name folding, transliteration and comparison. Pure functions, no I/O.
 *
 * Rough reading of a score: 0.90 and up, the same name allowing for spelling;
 * 0.70 to 0.90, similar, with a named difference; below that, weak.
 * A score says how alike two NAMES are. It never says that two parties are the same.
 */
import type { NameComparison, NormalizedName, TokenWeight } from "./types.ts";

// ------------------------------------------------------------ transliteration

const table = (s: string): Map<string, string> =>
  new Map(s.trim().split(/\s+/).map((p) => {
    const [from, to] = p.split("=");
    return [from!, to ?? ""] as [string, string];
  }));

/** Latin letters that NFKD leaves whole. Applied after lower-casing. */
const LATIN = table("ß=ss ø=o ł=l đ=d ı=i æ=ae œ=oe þ=th ð=d ŋ=n ħ=h ŧ=t ə=a ɛ=e ɔ=o ĸ=k ᴀ=a ʙ=b ᴄ=c ᴅ=d ᴇ=e ꜰ=f ɢ=g ʜ=h ɪ=i ᴊ=j ᴋ=k ʟ=l ᴍ=m ɴ=n ᴏ=o ᴘ=p ꞯ=q ʀ=r ꜱ=s ᴛ=t ᴜ=u ᴠ=v ᴡ=w ʏ=y ᴢ=z ɡ=g ƒ=f ɓ=b ɗ=d ɖ=d ƙ=k ƴ=y ɨ=i ʉ=u ɫ=l ƶ=z ǝ=e ȷ=j");

const CYRILLIC = table(`а=a б=b в=v г=g д=d е=e ё=e ж=zh з=z и=i й=y к=k л=l м=m н=n о=o п=p р=r с=s т=t у=u ф=f
  х=kh ц=ts ч=ch ш=sh щ=shch ъ= ы=y ь= э=e ю=yu я=ya і=i ї=yi є=ye ґ=g ў=u ђ=dj ј=j љ=lj њ=nj ћ=c џ=dz ѓ=gj ќ=kj ѕ=dz
  ә=a ғ=gh қ=q ң=ng ө=o ұ=u ү=u һ=h ҳ=h ҷ=j ӣ=i ӯ=u ѣ=e ѳ=f ѵ=i`);
const UKRAINIAN = new Map([...CYRILLIC, ["г", "h"], ["и", "y"]]);
const BELARUSIAN = new Map([...CYRILLIC, ["г", "h"]]);
/** Same letters as the Serbian Latin alphabet once its accents are folded (ж = ž = z). */
const SERBIAN = new Map([...CYRILLIC, ["ж", "z"], ["ч", "c"], ["ш", "s"], ["ц", "c"], ["х", "h"]]);

const GREEK = table("α=a β=v γ=g δ=d ε=e ζ=z η=i θ=th ι=i κ=k λ=l μ=m ν=n ξ=x ο=o π=p ρ=r σ=s ς=s τ=t υ=y φ=f χ=ch ψ=ps ω=o");

const ARABIC = table(`ا=a أ=a إ=i آ=a ٱ=a ب=b ت=t ث=th ج=j ح=h خ=kh د=d ذ=dh ر=r ز=z س=s ش=sh ص=s ض=d ط=t ظ=z ع= غ=gh
  ف=f ق=q ك=k ل=l م=m ن=n ه=h و=w ؤ=w ي=y ى=a ئ=y ة=a ء= پ=p چ=ch ژ=zh گ=g ک=k ی=y ە=a ہ=h ھ=h ے=y ۀ=h ٹ=t ڈ=d ڑ=r ں=n ڤ=v ۆ=o ێ=e ڕ=r ڵ=l`);
/** Persian and Urdu write these letters as Arabic does and say them otherwise: رضا is Reza. */
const PERSIAN = new Map([...ARABIC, ["ض", "z"], ["ذ", "z"], ["ظ", "z"], ["ث", "s"]]);
/** Letters that Arabic does not have, and the mark that Persian puts between the parts of a word. */
const RE_PERSIAN = /[پچژگکیےٹڈڑں\u200c]/;

const GEORGIAN = table("ა=a ბ=b გ=g დ=d ე=e ვ=v ზ=z თ=t ი=i კ=k ლ=l მ=m ნ=n ო=o პ=p ჟ=zh რ=r ს=s ტ=t უ=u ფ=p ქ=k ღ=gh ყ=q შ=sh ჩ=ch ც=ts ძ=dz წ=ts ჭ=ch ხ=kh ჯ=j ჰ=h");

const RE_CYR = /\p{Script=Cyrillic}/u;
const RE_GREEK = /\p{Script=Greek}/u;
const RE_ARABIC = /\p{Script=Arabic}/u;
const RE_GEORGIAN = /[ა-ჰ]/;
const RE_LATIN = /[a-z]/i;
const RE_CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const RE_CJK_RUN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}ー々]+/gu;

function cyrillic(s: string, whole: string): string {
  const map = /[ђјљњћџ]/.test(whole) ? SERBIAN : /ў|[ыэё].*і|і.*[ыэё]/.test(whole) ? BELARUSIAN : /[іїєґ]/.test(whole) ? UKRAINIAN : CYRILLIC;
  // ъ between consonants is a full vowel (Bulgarian); in Russian it always stands before a vowel.
  return s.replace(/([бвгджзйклмнпрстфхцчшщ])ъ(?=[бвгджзйклмнпрстфхцчшщ])/g, "$1a")
    .replace(/\p{Script=Cyrillic}/gu, (c) => map.get(c) ?? c);
}

/** `soft`: inside a word too, ντ, μπ and γκ are read as d, b and g, as Greek writes these sounds in foreign names. */
function greek(s: string, soft = false): string {
  if (soft) s = s.replace(/ντ/g, "d").replace(/μπ/g, "b").replace(/γκ/g, "g");
  return s.replace(/ου/g, "ou")
    .replace(/([αεη])υ(?=[θκξπσςτφχψ]|(?!\p{L}))/gu, (_, v: string) => GREEK.get(v)! + "f")
    .replace(/([αεη])υ/g, (_, v: string) => GREEK.get(v)! + "v")
    .replace(/(?<!\p{L})μπ/gu, "b").replace(/(?<!\p{L})ντ/gu, "d").replace(/(?<!\p{L})γκ/gu, "g")
    // No Greek word ends so: these are foreign names, "Άσαντ" is Asad.
    .replace(/μπ(?!\p{L})/gu, "b").replace(/ντ(?!\p{L})/gu, "d").replace(/γκ(?!\p{L})/gu, "g")
    .replace(/γγ/g, "ng").replace(/γχ/g, "nch")
    .replace(/\p{Script=Greek}/gu, (c) => GREEK.get(c) ?? c);
}

/**
 * Frequent words that their letters alone do not lead to: too few consonants, vowels that tell two names apart
 * (Hasan and Husayn), or, like Sepah, a false legal form (SpA). Written with the Arabic yeh and kaf.
 */
const ARABIC_WORDS = table(`علي=ali على=ali عيسى=isa عيسي=isa طه=taha يحيى=yahya يحيي=yahya ايران=iran إيران=iran بنك=bank بانك=bank ملي=melli ملى=melli سپه=sepah
  عبد=abd محمد=muhammad احمد=ahmad محمود=mahmud حسن=hasan حسين=husayn خالد=khalid عمر=umar سعيد=said يوسف=yusuf مصطفى=mustafa مصطفي=mustafa ابراهيم=ibrahim إبراهيم=ibrahim
  اسماعيل=ismail إسماعيل=ismail مجتبى=mojtaba مجتبي=mojtaba مرتضى=morteza مرتضي=morteza موسى=musa موسي=musa شيخ=shaykh سيد=sayyid دكتور=dr دكتر=dr رييس=president`);

function arabic(s: string, persian: boolean): string {
  const letters = persian ? PERSIAN : ARABIC;
  return s.replace(/عبد(?=ال)/g, "عبد ")
    .replace(/(?<!\p{L})[اإ]ي[تة] ?الله(?!\p{L})/gu, "ayatollah")
    .replace(/(?<!\p{L})الله(?!\p{L})/gu, "allah")
    .replace(/(?<!\p{L})ال(?=\p{L}{2})/gu, "al ")
    .replace(/(?<!\p{L})\p{Script=Arabic}{2,7}(?!\p{L})/gu, (w) => ARABIC_WORDS.get(w.replace(/ی/g, "ي").replace(/ک/g, "ك")) ?? w)
    // Arabic keyboards give ى for the Persian yeh, and informal writing ه for a final ة. Persian and Urdu do not say that h either.
    .replace(/(?<=[اويی])ى(?!\p{L})/gu, "ي").replace(/(?<=\p{L}{2})[هہ](?!\p{L})/gu, "ة")
    .replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) & 15))
    .replace(/\p{Script=Arabic}/gu, (c) => letters.get(c) ?? "");
}

/** Letters of other alphabets that look like a Latin one. In capitals more of them do, so both cases are listed. */
const SHAPES = table(`А=A В=B С=C Е=E Н=H І=I Ј=J К=K М=M О=O Р=P Ѕ=S Т=T Х=X У=Y Ү=Y Ԛ=Q Ԝ=W а=a с=c е=e һ=h і=i ј=j о=o р=p ѕ=s х=x у=y ԁ=d ԛ=q ԝ=w
  Α=A Β=B Ε=E Ζ=Z Η=H Ι=I Κ=K Μ=M Ν=N Ο=O Ρ=P Τ=T Υ=Y Χ=X Ϲ=C α=a ο=o ρ=p ν=v ι=i κ=k υ=u χ=x τ=t ϲ=c ϳ=j`);
/** The way back, for a Cyrillic word with a Latin letter in it. */
const SHAPES_BACK = table("A=А B=В C=С E=Е H=Н I=І K=К M=М O=О P=Р T=Т X=Х Y=У a=а c=с e=е i=і o=о p=р x=х y=у");
const RE_FOREIGN = /[\p{Script=Cyrillic}\p{Script=Greek}]/gu;

/** One word in letters of two alphabets is read as the word it looks like: "HAM\u0410S" with a Cyrillic A is Hamas. */
function lookAlikes(s: string): string {
  return s.replace(/[\p{L}\p{M}]+/gu, (w) => {
    const foreign = w.match(RE_FOREIGN), latin = w.match(/\p{Script=Latin}/gu);
    if (!foreign || !latin) return w;
    if (foreign.length > latin.length && RE_CYR.test(w) && latin.every((c) => SHAPES_BACK.has(c))) return w.replace(/[a-z]/gi, (c) => SHAPES_BACK.get(c)!);
    return foreign.every((c) => SHAPES.has(c)) ? w.replace(RE_FOREIGN, (c) => SHAPES.get(c)!) : w;
  });
}

/** "V L A D I M I R" is one word. Short runs stay: they are initials or a legal form such as "s p z o o". */
function closeUp(s: string): string {
  const join = (run: string): string => {
    const t = run.replace(/[^\p{L}]/gu, "");
    const low = t.toLowerCase();
    if (LEGAL.has(low) || LEGAL.has(low.slice(1)) || LEGAL.has(low.slice(2))) return run;
    // The gaps that parted the words are gone, but a legal form at either end can still be told.
    return t.replace(/(?<=.{4})(?:llc|ltd|limited|gmbh|inc|company)$/i, " $&").replace(/^(?:ooo|oao|zao|pao|pjsc|ojsc|cjsc|jsc)(?=.{4})/i, "$& ");
  };
  const cells = s.trim().split(/\s+/);
  // Nothing but single letters: a wider gap parts the words.
  if (cells.length >= 4 && cells.every((c) => /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]$/u.test(c))) return s.trim().split(/\s{2,}/).map(join).join(" ");
  return s.replace(/(?<![\p{L}\p{N}])(?:[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}][ _*-]){4,}[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}](?![\p{L}\p{N}])/gu, join);
}

/** Short forms in Turkish company names. Most are also ordinary words elsewhere ("San Marino"), so their neighbours decide. */
const TURKISH_SHORT = table("san=sanayi tic=ticaret ith=ithalat ihr=ihracat paz=pazarlama ins=insaat taah=taahhut nak=nakliyat muh=muhendislik");
const TURKISH_TRADE = new Set([...TURKISH_SHORT.keys(), ...TURKISH_SHORT.values(), "sanayii"]);
/** A.O. is Anonim Ortaklığı behind a Turkish name, and a Russian form elsewhere. */
const TURKISH_AO = /^(.*(?<![a-z])(?:turk|turkiye|bankasi|yollari|fabrikalari|isletmeleri|sanayii?|ticaret)(?![a-z]).*) (t ?)?a ?o$/;
function turkishShort(s: string): string {
  s = s.replace(TURKISH_AO, (_, name: string, turk?: string) => `${name}${turk ? " turk" : ""} anonim ortakligi`);
  const t = s.split(" ");
  // In a name that is Turkish beyond doubt, only "san" needs the right neighbour.
  const sure = t.some((w, i) => i > 0 && /^(?:sti|sirketi?|sanayii?|ticaret|tic)$/.test(w)) || t[t.length - 1] === "as";
  const joins = (w: string | undefined): boolean => w === "ve" || w === "and" || w === "dis";
  return t.map((w, i) => {
    const full = TURKISH_SHORT.get(w);
    if (!full || i === 0) return w;
    const before = t[joins(t[i - 1]) ? i - 2 : i - 1], at = joins(t[i + 1]) ? i + 2 : i + 1, after = t[at];
    // The first word is the name itself, as in "San Ticaret".
    const trade = (TURKISH_TRADE.has(before ?? "") && t[0] !== before) || TURKISH_TRADE.has(after ?? "");
    const form = after === "sti" || after === "as" || after === "anonim" || after === "koll" || (after === "a" && t[at + 1] === "s") ||
      ((after === "ltd" || after === "limited") && /^(?:sti|st|sirketi?)$/.test(t[at + 1] ?? ""));
    return trade || form || (sure && w !== "san") ? full : w;
  }).join(" ");
}

/** Đ is dj in Serbian and Croatian and d in Vietnamese, whose words have one syllable and mostly marks of their own. */
const dStroke = (s: string): string => s.replace(/\p{L}*đ\p{L}*/gu, (w) =>
  /[ăâêôơưạảấầẩẫậắằẳẵặẹẻẽềếểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/.test(w) || !/[aeiou].*[^aeiou].*[aeiou]/.test(w) ? w : w.replace(/đ/g, "dj"));

/** Traditional and Japanese forms to simplified ones: only characters common in names. */
const HAN = new Map(
  ("國国 為为 爲为 號号 龐庞 盧卢 賴赖 蕭萧 閻阎 顧顾 顏颜 魯鲁 鮑鲍 莊庄 嚴严 趨趋 確确 塗涂 噸吨 紡纺 緯纬 紹绍 練练 縱纵 東东 車车 長长 門门 馬马 魚鱼 鳥鸟 龍龙 龜龟 華华 廣广 業业 電电 貿贸 銀银 鐵铁 鋼钢 無无 萬万 與与 義义 興兴 實实 寶宝 達达 運运 遠远 " +
    "進进 連连 過过 還还 選选 際际 陽阳 陰阴 陳陈 陸陆 隊队 險险 雲云 靈灵 韓韩 順顺 風风 飛飞 養养 館馆 駿骏 麗丽 黃黄 齊齐 齒齿 聯联 聖圣 聞闻 " +
    "臺台 舊旧 蘇苏 蘭兰 藝艺 藥药 蔣蒋 葉叶 術术 衛卫 裝装 見见 規规 視视 覺觉 觀观 計计 訊讯 設设 許许 證证 誠诚 語语 調调 論论 謝谢 識识 議议 護护 " +
    "貝贝 財财 貨货 責责 貴贵 費费 資资 賓宾 賢贤 質质 贊赞 趙赵 軍军 軟软 輝辉 輪轮 輸输 農农 鄧邓 鄭郑 醫医 針针 錢钱 錦锦 鍾钟 鐘钟 鑫鑫 開开 關关 " +
    "體体 點点 會会 傳传 備备 優优 億亿 兒儿 兩两 創创 勝胜 動动 務务 勞劳 區区 協协 參参 雙双 發发 變变 員员 問问 啟启 單单 團团 園园 圓圆 圖图 場场 " +
    "報报 塊块 夢梦 奧奥 婦妇 孫孙 學学 寧宁 寫写 專专 將将 導导 島岛 嶺岭 師师 幣币 幫帮 幹干 應应 慶庆 戰战 擔担 據据 數数 斷断 時时 書书 條条 " +
    "極极 構构 標标 樂乐 機机 權权 歐欧 歲岁 歷历 殺杀 氣气 漢汉 灣湾 測测 濟济 濱滨 熱热 爾尔 獨独 環环 現现 產产 畫画 當当 療疗 監监 盤盘 礦矿 " +
    "禮礼 種种 積积 節节 範范 築筑 簡简 糧粮 紅红 紀纪 級级 紙纸 組组 細细 終终 結结 統统 經经 綠绿 維维 網网 線线 總总 織织 羅罗 習习 楊杨 吳吴 " +
    "劉刘 張张 們们 個个 倉仓 偉伟 劃划 県县 縣县 広广 鉄铁 発发 気气 図图 対对 伝传 薬药 沢泽 澤泽 浜滨 総总 経经 両两 県县 栄荣 榮荣 円圆 斉齐 辺边 邊边").split(" ")
    .map((p) => [[...p][0]!, [...p][1]!] as [string, string]),
);

/** No real name is longer; hostile input must not cost more. */
const MAX_CHARS = 1000;

/** Fold one string to lower-case Latin (or CJK) words separated by single spaces. */
export function foldName(s: string): string {
  let t = s.length > MAX_CHARS ? s.slice(0, MAX_CHARS) : s;
  let persian = false;
  if (/[^\x20-\x7e]/.test(t)) {
    // One sign can stand for a whole phrase, so the length is limited again.
    t = t.normalize("NFKC").slice(0, MAX_CHARS).replace(/[\u{1f150}-\u{1f169}\u{1f170}-\u{1f189}]/gu, (c) => String.fromCharCode(65 + ((c.codePointAt(0)! - 0x1f150) & 31)));
    persian = RE_PERSIAN.test(t);
    // Before the Persian mark, and only there, a written h inside a word is silent. The Arabic stretching sign is decoration.
    if (RE_ARABIC.test(t)) t = t.replace(/(?<=\p{L}{2})[هہ]\u200c(?=\p{L})/gu, "").replace(/\u0640/g, "");
    t = t.replace(/[\p{Default_Ignorable_Code_Point}\p{Me}]/gu, "");
    if (RE_LATIN.test(t) && (RE_CYR.test(t) || RE_GREEK.test(t))) t = lookAlikes(t);
    if (/(?:^|[^\p{L}])\p{L}[ _*-]\p{L}[ _*-]/u.test(t)) t = closeUp(t);
    t = t.toLowerCase();
    if (t.includes("đ")) t = dStroke(t);
    if (/[й]/.test(t)) t = t.replace(/й/g, "\ue000");
    if (/[їўѓќ]/.test(t)) t = t.replace(/ї/g, "\ue001").replace(/ў/g, "\ue002").replace(/ѓ/g, "\ue003").replace(/ќ/g, "\ue004");
    if (/[آأإؤئۀ]/.test(t)) t = t.replace(/[آأ]/g, "ا").replace(/إ/g, "\ue005").replace(/ؤ/g, "و").replace(/ئ/g, "ي").replace(/ۀ/g, "ه");
    t = t.normalize("NFKD").replace(/[\u0300-\u036f\u0483-\u0489\u064b-\u065f\u0670\u06d6-\u06ed]/g, "").normalize("NFC")
      .replace(/[\ue000-\ue005]/g, (c) => "йїўѓќإ"[c.charCodeAt(0) - 0xe000]!)
      .replace(/[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, "")
      .replace(/[^\x00-\x7f]/g, (c) => LATIN.get(c) ?? c)
      .replace(/(?<=[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}])\p{Mn}+/gu, "");
  } else {
    if (/(?:^|[^a-z])[a-z][ _*-][a-z][ _*-]/i.test(t)) t = closeUp(t);
    t = t.toLowerCase();
  }
  // Signs used as letters: "Sberb@nk", "Ke$ha". An address keeps its sign.
  if (t.includes("@")) t = t.replace(/(?<=\p{L})@(?=\p{L}+(?![\p{L}\p{N}.@-]))/gu, "a");
  if (t.includes("$")) t = t.replace(/\$(?=\p{L})|(?<=\p{L}{3})\$(?![\p{L}\p{N}])/gu, "s");
  t = t.replace(/(?<=[\p{L}\p{N}])['`’‘ʻʼʾʿ´′ʹ](?=\p{L})/gu, "").replace(/&|\+(?=\s)/g, " and ");
  // S.A. -> sa, S.p.A. -> spa, but "J. Smith" keeps its initial.
  if (t.includes(".")) t = t.replace(/(?<![\p{L}\p{N}])(?:\p{L}\.){1,}\p{L}(?![\p{L}\p{N}])\.?/gu, (m) => m.replace(/\./g, "") + " ");
  if (RE_CYR.test(t)) t = cyrillic(t, t);
  if (RE_GREEK.test(t)) t = greek(t);
  if (RE_ARABIC.test(t)) t = arabic(t, persian);
  if (RE_GEORGIAN.test(t)) t = t.replace(/[ა-ჰ]/g, (c) => GEORGIAN.get(c) ?? c);
  if (RE_CJK.test(t)) {
    t = t.replace(/(?<=[\p{Script=Hiragana}\p{Script=Katakana}ー])・(?=\p{Script=Katakana})/gu, "").replace(RE_CJK_RUN, " $& ");
  }
  t = t.replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
  // "Abd al-Malik" and "Abdul Malik" are one name; before some letters the l is written as the next one ("Abd ar-Rahman").
  if (t.includes("abd ")) t = t.replace(/(?<!\p{L})abd allah(?!\p{L})/gu, "abdullah").replace(/(?<!\p{L})abd [aeiou](?:l|r|s|sh|n|z|d|dh|t|th) (?=\p{L}{2})/gu, "abdul ");
  return / (?:san|tic|ith|ihr|paz|ins|taah|nak|muh|t?ao)(?: |$)/.test(t) ? turkishShort(t) : t;
}

/** Korean syllables in the spelling that the lists use for North Korean names. */
const HANGUL_START = "k kk n t tt r m p pp s ss  j jj ch k t p h".split(" ");
const HANGUL_VOWEL = "a ae ya yae o e yo ye o wa wae oe yo u wo we wi yu u ui i".split(" ");
const HANGUL_END = " k k ks n nj n t l lk lm lb ls lt lp l m p ps t t ng t t k t p t".split(" ");
/** Hebrew leaves vowels out as Arabic does, so its letters are read as the Arabic ones. */
const HEBREW = table("א=ا ב=ب ג=گ ד=د ה=ه ו=و ז=ز ח=ح ט=ط י=ي כ=ك ך=ك ל=ل מ=م ם=م נ=ن ן=ن ס=س ע=ع פ=پ ף=ف צ=ص ץ=ص ק=ق ר=ر ש=ش ת=ت");

/** Digits that stand for letters inside a word: "R0sneft". Never two in a row, which is a number. */
const DIGITS = table("0=o 1=i 3=e 4=a 5=s 7=t 8=b");
const digitsAsLetters = (w: string): string =>
  /^\p{L}+(?:[0134578]\p{L}+){1,2}$/u.test(w) && w.length >= 6 ? w.replace(/\d/g, (d) => DIGITS.get(d)!) : w;

/** A word wholly in Cyrillic or Greek capitals that all look Latin: "\u041d\u0410\u041c\u0410\u0421" is Namas by sound and HAMAC by shape. */
const shapeOf = (w: string): string =>
  RE_LATIN.test(w) && !hasMixedScripts(w) || w.length < 4 || ![...w].every((c) => SHAPES.has(c) || /[A-Z]/.test(c)) ? w : [...w].map((c) => SHAPES.get(c) ?? c).join("");

/**
 * A second reading of a name: by sound, in a script that foldName keeps as it is or cannot map, or of letters that can be read
 * in two ways (Greek ντ inside a word, digits and foreign letters that stand for Latin ones). Hold what it finds at "possible".
 * Null when there is none: Han and kana need a dictionary, and long Korean words cannot be cut into names.
 */
export function readBySound(s: string): string | null {
  let t = s.slice(0, MAX_CHARS).normalize("NFC");
  const hangul = t.match(/[가-힣]+/g) ?? [];
  if (/\p{Script=Hebrew}/u.test(t)) {
    t = t.replace(/[\u0591-\u05c7]/g, "").replace(/(?<!\p{L})בע["'״׳]*מ(?!\p{L})/gu, " ").replace(/[א-ת]/g, (c) => HEBREW.get(c) ?? c);
  } else if (hangul.length && hangul.every((w) => w.length <= 4)) {
    // The surname Ri is written and said without its r in the South.
    t = t.replace(/(?<![가-힣])이(?=\s?[가-힣])/, "리").replace(/[가-힣]/g, (c) => {
      const n = c.charCodeAt(0) - 0xac00;
      return `${HANGUL_START[Math.floor(n / 588)]}${HANGUL_VOWEL[Math.floor((n % 588) / 28)]}${HANGUL_END[n % 28]} `;
    });
  } else if (RE_GREEK.test(t)) {
    const plain = t.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
    if (/\p{L}(?:ντ|μπ|γκ)\p{L}/u.test(plain)) return greek(plain, true).trim();
  }
  if (t === s.normalize("NFC")) {
    const other = t.replace(/[\p{L}\p{M}\p{N}]+/gu, (w) => shapeOf(digitsAsLetters(w)));
    return other === t ? splitGiven(t) : other;
  }
  return /[^\p{Script=Latin}\p{Script=Arabic}\p{Script=Common}\p{Script=Inherited}]/u.test(t) ? null : t.trim();
}

// ----------------------------------------------------------- spelling variants

/** One key for common spellings of one sound: y/i/j, kh/h, -ov/-off, ou/u, w/v, ph/f, ue/u. */
function foldSounds(t: string): string {
  if (t.length <= 2 || /[^a-z]/.test(t)) return /^\d+$/.test(t) ? t.replace(/^0+(?=\d)/, "") : t;
  if (t.length === 3) return t.replace(/y/g, "i");
  let k = t;
  // Abdulmalik, Abdelmalik; Abdurrahman is Abd ar-Rahman.
  if (k.length >= 7 && k.startsWith("abd")) k = k.replace(/^abd[aeiou]?(?:l|([rsnzdt])(?=\1))(?=.{3})/, "abdul");
  // Most words need few of these rules, so each is tried only when its letters are there: this runs for every listed word.
  if (k.length >= 5) {
    const end = k[k.length - 1]!;
    if (end === "f") k = k.replace(/off$/, "ov").replace(/eff$/, "ev");
    else if ("hzcs".includes(end)) k = k.replace(/(?:itsch|itch|icz|ich|ic|its|itz)$/, "iC");
  }
  if (k.includes("h") || k.includes("j")) k = k.replace(/schtsch|shch|tsch|tch|sch|sh/g, (m) => (m === "tsch" || m === "tch" ? "C" : "S")).replace(/ch/g, "C").replace(/dzh|dj/g, "j").replace(/zh/g, "z")
    .replace(/([kgdt])h/g, (_, c: string) => (c === "k" ? "h" : c)).replace(/ph/g, "f");
  if (k.includes("tz")) k = k.replace(/tz/g, "ts");
  if (k.includes("c")) k = k.replace(/ck/g, "k").replace(/c(?=[eiy])/g, "s").replace(/c/g, "k");
  if (k.includes("q")) k = k.replace(/q/g, "k");
  if (k.includes("x")) k = k.replace(/x/g, "ks");
  if (k.includes("w")) k = k.replace(/w/g, "v");
  // Russian ё is written e or yo: Gorbachev, Gorbachyov, Khrushchov; Fedorov, Fyodorov.
  if (k.includes("yo")) k = k.replace(/(?<=[b-df-hj-np-tvxzCS])yo(?=[dklmnrsvz])(?!ng)/g, "e");
  if (k.endsWith("ov") || k.endsWith("ova")) k = k.replace(/(?<=[CS])ov(?=a?$)/, "ev");
  if (k.includes("y") || k.includes("j")) k = k.replace(/[yj]/g, "i");
  if (k.includes("o")) k = k.replace(/ou|oo/g, "u");
  if (k.includes("e")) k = k.replace(/ee/g, "i").replace(/([uoa])e/g, "$1").replace(/ie/g, "e");
  for (let i = 1; i < k.length; i++) if (k[i] === k[i - 1]) return k.replace(/(.)\1+/g, "$1");
  return k;
}

/** Names repeat their words, so most keys are computed once. Emptied when full, and never filled with long hostile words. */
const KEY_CACHE = new Map<string, string>();
const KEY_CACHE_MAX = 50_000;
function soundKey(t: string): string {
  let key = KEY_CACHE.get(t);
  if (key === undefined) {
    key = foldSounds(t);
    if (t.length > 40) return key;
    if (KEY_CACHE.size >= KEY_CACHE_MAX) KEY_CACHE.clear();
    KEY_CACHE.set(t, key);
  }
  return key;
}

/** Spellings, short forms and cognates treated as one word. The first is the shared key. */
const VARIANT_GROUPS = `
muhammad mohammed mohamed mohammad muhammed mohamad mohamed muhamad muhamed mohd mohammod muhammet
yusuf youssef yousef yousuf yosef yusif yussuf youcef yousif
ahmad ahmed ahmet achmad
husayn hussein husain hossein hussain husein hossain hussayn huseyin houssein
hasan hassan
umar omar omer
usama osama oussama
khalid khaled
said saeed saeid sayid
sayyid sayed seyed syed sayyed seyyed
ibrahim ebrahim ibraheem brahim
ismail ismael esmail esmaeil ismaeel
mustafa mostafa moustafa mustapha mostapha
mahmud mahmoud mahmood
qasim qasem qassem kassem kasim ghasem qassim
jamal gamal djamal cemal
faysal faisal feisal faycal
sulayman suleiman suleyman soleiman sulaiman
nasir nasser naser nassir
abdul abdel abdal abdol abdoul abdil
abdullah abdallah abdulla abdollah abdellah
abdulrahman abdelrahman abdurrahman abdalrahman abdirahman abderrahmane abdolrahman
abdulaziz abdelaziz abdalaziz
rashid rasheed rachid
karim kareem
walid waleed oualid
tariq tarek tarik
hamid hameed
majid majeed majed
qadhafi gaddafi qaddafi kadhafi gadhafi khadafi
qaida qaeda qaidah
ladin laden
hizballah hezbollah hizbullah hizbollah hezballah
shaykh sheikh sheik shaikh
hajji haji hadj hajj
aleksandr alexander aleksander oleksandr alexandr aliaksandr alexandre aleksandar
aleksei alexey alexei oleksiy oleksii aliaksei
sergei sergey serhiy serhii siarhei serguei
vladimir volodymyr uladzimir wladimir
dmitri dmitry dmitriy dmytro dimitri dzmitry
nikolai nikolay mykola mikalai
mikhail mykhailo mikhailo michail mikhael
andrei andrey andriy andrii
yevgeny evgeny evgeni yevgeni yevhen yauhen evgenii
viktor victor viktar
igor ihor ihar
oleg oleh aleh
pavel pavlo pavlos
yuri yury yurii iurii iouri
elena olena yelena alena
ekaterina yekaterina kateryna katerina
natalia natalya nataliya natalie
international intl internationale internacional internazionale int
national natl
manufacturing mfg manufacture
brothers bros
association assoc assn
company co companies
corporation corp
group grp groupe grupo gruppe gruppo grubu jituan
holding holdings hldg hldgs
industry industries
service services svc svcs
technology technologies tech technol keji jishu
investment investments
development devt
engineering engg engr
enterprise enterprises
system systems
product products
solution solutions
resource resources
government govt
department dept
university univ
saint st
import imports
export exports
ticaret tic
sanayi sanayii
chemical chemicals
textile textiles
trading maoyi
bank yinhang bankasi banka
aviation hangkong
djordje dorde djorde
pyotr petr piotr petro`;

const VARIANTS = new Map<string, string>();
for (const line of VARIANT_GROUPS.trim().split("\n")) {
  const words = line.split(" ");
  const head = soundKey(words[0]!);
  for (const w of words) if (!VARIANTS.has(soundKey(w))) VARIANTS.set(soundKey(w), head);
}

/**
 * Forms that are more than another spelling: names as another language has them, and pet names. They find an entry and never
 * prove it. The first is the shared key.
 */
const KNOWN_GROUPS = `
asad esad
bashar besar beshar
khamenei hamaney hamanei hameney
zawahiri zevahiri
qaida kaide
isil isis daesh daish deas isid
yevgeny eugene zhenya
vladimir vova volodya
aleksandr sasha alex
mikhail misha
dmitri dima
nikolai kolya
sergei seryozha serezha
aleksei lyosha lesha alyosha
anatoly tolya
konstantin kostya
pyotr petya
ivan vanya
boris borya
gennady gena
natalia natasha
ekaterina katya
maria masha
tatiana tanya
anastasia nastya
robert bob
william bill
michael mike
david dave
thomas tom
james jim
joseph joe
nicholas nick
stephen steven steve
anthony tony
daniel dan
samuel sam
jose pepe
francisco paco
guillermo memo`;
/** Syllables of Korean names in the spellings of the North and of the South. They count only between two names that both look Korean. */
const KOREAN_GROUPS = `
choe choi chwe
ri lee yi rhee
pak park bak
jong jeong chong jung chung
chol cheol
yong yeong young ryong ryeong
un eun
song seong sung
hyon hyeon hyun
kyong gyeong kyung kyeong
yun yoon
jo cho
kang gang
kwon gwon
rim lim im
ryu yu yoo
ro roh noh
ryol yeol yol ryeol
chon cheon jeon jon
myong myeong myung
pyong byeong byung
paek baek paik
o oh
so seo suh
ho heo hur
su soo
ju joo
kun geun
sok seok suk
son seon sun
won weon
hui hee
ok ock
u woo`;
interface Loose { head: string; group: number; korean: boolean }
const LOOSE = new Map<string, Loose>();
const hardKey = (t: string): string => { const k = soundKey(t); return VARIANTS.get(k) ?? k; };
for (const [korean, text] of [[false, KNOWN_GROUPS], [true, KOREAN_GROUPS]] as const) {
  for (const line of text.trim().split("\n")) {
    const list = line.split(" ");
    const loose = { head: hardKey(list[0]!), group: LOOSE.size, korean };
    for (const w of list) LOOSE.set(w, loose);
  }
}

const surnames = ("kim gim choe choi chwe ri lee yi rhee pak park bak jong jeong chong jung chung kang gang jo cho han yun yoon o oh im lim rim " +
  "ryu yu yoo ro roh noh sin shin so seo suh kwon gwon hwang an ahn song hong paek baek paik ho heo hur nam sim shim mun moon yang ryang ko go koh " +
  "son sohn pae bae chon jeon jun kwak gwak cha chu ju joo u woo min hyon hyun ra na om eom tae jang chang won pang bang pyon byun ji chi jin myong").split(" ");
/** With every other spelling of the same syllable. */
const KOREAN_SURNAMES = new Set([...surnames, ...KOREAN_GROUPS.trim().split("\n").map((l) => l.split(" ")).filter((l) => l.some((w) => surnames.includes(w))).flat()]);
const KOREAN_WORD = /^(?:(?:kk|tt|pp|ss|jj|ch|sh|th|ph|kh|[kgntdrlmpbsjh])?(?:yae|yeo|wae|weo|ae|ya|eo|ye|wa|we|oe|oi|yo|wo|wi|yu|oo|eu|ui|ee|you|[aeoui])(?:ng|ck|rk|h(?![aeouiyw])|[knlmptbgr])?){1,2}$/;
/** Two to four short words, a Korean surname first or last. */
const looksKorean = (t: string[]): boolean =>
  t.length >= 2 && t.length <= 4 && (KOREAN_SURNAMES.has(t[0]!) || KOREAN_SURNAMES.has(t[t.length - 1]!)) && t.every((w) => KOREAN_WORD.test(w));

const KOREAN_SYLLABLE = new RegExp(KOREAN_WORD.source.replace("{1,2}", ""));
/** "Kim Jongeun" as "kim jong eun": a given name in one word beside a Korean surname. Null when there is none. */
function splitGiven(name: string): string | null {
  const t = foldName(name).split(" ");
  if (t.length !== 2 || !looksKorean(t)) return null;
  const known = (w: string): number => Number(LOOSE.get(w)?.korean === true || KOREAN_SURNAMES.has(w));
  const at = KOREAN_SURNAMES.has(t[0]!) ? 1 : 0, given = t[at]!;
  let best: string | null = null, most = -1;
  // "jongeun" is jong-eun before jon-geun: usual syllables first, then the longer first half.
  for (let i = given.length - 1; i > 0; i--) {
    const a = given.slice(0, i), b = given.slice(i);
    if (a.length + b.length < 4 || !KOREAN_SYLLABLE.test(a) || !KOREAN_SYLLABLE.test(b) || known(a) + known(b) <= most) continue;
    most = known(a) + known(b);
    best = `${a} ${b}`;
  }
  return best && (at ? `${t[0]} ${best}` : `${best} ${t[1]}`);
}

/** Key shared by spellings of one word. Use it to index tokens. */
export const tokenKey = (token: string): string => LOOSE.get(token)?.head ?? hardKey(token);

/** Consonants only, for text whose vowels were never written. */
function skeleton(t: string): string {
  let out = "", last = "";
  for (let i = 0; i < t.length; i++) {
    let c = t[i]!;
    if (t[i + 1] === "h" && "sczkgdtp".includes(c)) {
      c = c === "s" ? "S" : c === "c" ? "C" : c === "z" ? "Z" : c === "k" ? "h" : c === "p" ? "f" : c;
      i++;
    } else if (c === "d" && t[i + 1] === "j") {
      c = "j";
      i++;
    } else if (c === "q" || c === "c") c = "k";
    else if (c === "p") c = "b";
    if ("aeiouywv".includes(c) || c === last) continue;
    out += last = c;
  }
  return out.length > 1 && last === "h" ? out.slice(0, -1) : out;
}

/** True when the vowels that Arabic did write also stand in the Latin spelling, in order. */
function longVowelsAgree(ar: string, la: string): boolean {
  const same = (x: string, y: string): boolean => x === y || (x === "w" && "uov".includes(y)) || (x === "y" && "iej".includes(y)) ||
    (x === "a" && "aeiou".includes(y)) || (x === "q" && "kgc".includes(y)) || (x === "k" && "qc".includes(y)) || (x === "z" && y === "d") || (x === "p" && y === "b") || (x === "b" && y === "p");
  let i = 0;
  const x = ar.replace(/a$/, "");
  for (let j = 0; j < la.length && i < x.length; j++) if (same(x[i]!, la[j]!)) i++;
  return i === x.length;
}

// ---------------------------------------------------------------- legal forms

/** canonical: spellings. Spellings are given as folded, dots already joined. */
const LEGAL_TABLE = `
ltd: ltd, limited, co ltd, company limited, co limited, corp ltd, ltd co, limited company
pvt ltd: pvt ltd, private limited, private ltd, pvt limited, p ltd, pvt, co pvt ltd, co private limited
pte ltd: pte ltd, pte limited, pte
pty ltd: pty ltd, pty limited, pty, proprietary limited
inc: inc, incorporated, co inc, company inc
corp: corp, corporation
co: co, company, cie, compagnie, and co, and company, et cie, und co, shrkh, shrka, shrkt
llc: llc, limited liability company, limited liability co, co llc, company llc, lc, ltd liability co, limited liability partnership company
llp: llp, limited liability partnership
lp: lp, limited partnership
plc: plc, public limited company, public ltd co
dac: dac, designated activity company
clg: clg
gmbh: gmbh, mbh, gesellschaft mit beschrankter haftung, ges mbh, gesmbh, ggmbh
gmbh co kg: gmbh and co kg, gmbh co kg, gmbh and co, gmbh and co kgaa, gmbh and co ohg
ug: ug, ug haftungsbeschrankt, unternehmergesellschaft haftungsbeschrankt, unternehmergesellschaft
ag: ag, aktiengesellschaft
kg: kg, kommanditgesellschaft, and co kg
kgaa: kgaa, ag and co kgaa, se and co kgaa
ohg: ohg
ev: ev
eg: eg
se: se, societas europaea
sa: sa, societe anonyme, sociedad anonima, sociedade anonima, s a, sociedad anonima abierta, sa unipersonal
sarl: sarl, sa rl, s ar l, societe a responsabilite limitee, sarlu
sas: sas, sasu, societe par actions simplifiee
sca: sca
scs: scs
snc: snc
eurl: eurl
spa: spa, societa per azioni, sociedad por acciones
srl: srl, srls, societa a responsabilita limitata, sociedad de responsabilidad limitada, srl unipersonale, sociedad responsabilidad limitada
sl: sl, slu, sociedad limitada, sociedad limitada unipersonal, sl unipersonal
sau: sau
sa de cv: sa de cv, sab de cv, sapi de cv, sociedad anonima de capital variable
srl de cv: s de rl de cv, srl de cv, s de rl, sociedad de responsabilidad limitada de capital variable
ltda: ltda, limitada, cia ltda, ltda me, eireli
eirl: eirl
sac: sac, saa
ca: ca, compania anonima
lda: lda, unipessoal lda
bv: bv, besloten vennootschap, besloten vennootschap met beperkte aansprakelijkheid
nv: nv, naamloze vennootschap
vof: vof
bvba: bvba, bvba sprl, sprl
cv: cv
stichting: stichting
ab: ab, aktiebolag, abp, ab publ, publ ab
asa: asa, allmennaksjeselskap
as: as, aksjeselskap, aktieselskab, anonim sirketi, anonim sirket, anonim ortakligi, aktsiaselts, akciova spolecnost, ansirketi
aps: aps, anpartsselskab
ivs: ivs
ans: ans
oy: oy, osakeyhtio, oy ab
oyj: oyj, julkinen osakeyhtio
ehf: ehf, einkahlutafelag
hf: hf, hlutafelag
ltd sti: ltd sti, limited sirketi, limited sirket, ltd sirketi, ltd st, sti
spzoo: sp z oo, sp zoo, spzoo, spolka z ograniczona odpowiedzialnoscia, spolka z oo, sp z o o
sp j: sp j
sp k: sp k, spk, spolka komandytowa, sp z oo sp k
sa: spolka akcyjna
sro: sro, s ro, spol s ro, spol sro, spolecnost s rucenim omezenym, spolocnost s rucenim obmedzenym
kft: kft, korlatolt felelossegu tarsasag
zrt: zrt, zartkoruen mukodo reszvenytarsasag
nyrt: nyrt, nyilvanosan mukodo reszvenytarsasag
rt: rt
bt: bt
doo: doo, drustvo s ogranicenom odgovornoscu, drustvo sa ogranicenom odgovornoscu, druzba z omejeno odgovornostjo
dd: dd, dionicko drustvo, delniska druzba
ad: ad, akcionarsko drustvo, aktsionerno druzhestvo
ead: ead
ood: ood, druzhestvo s ogranichena otgovornost
eood: eood
uab: uab, uzdaroji akcine bendrove
sia: sia, sabiedriba ar ierobezotu atbildibu
ou: ou, osauhing
ooo: ooo, obshchestvo s ogranichennoy otvetstvennostyu, obschestvo s ogranichennoy otvetstvennostyu, obshestvo s ogranichennoy otvetstvennostyu
ao: ao, aktsionernoe obshchestvo, aktsionernoye obshchestvo, aktsionernoe obschestvo
pao: pao, publichnoe aktsionernoe obshchestvo, publichnoye aktsionernoye obshchestvo, publichnoe aktsionernoe obschestvo
oao: oao, otkrytoe aktsionernoe obshchestvo, otkrytoye aktsionernoye obshchestvo, otkrytoe aktsionernoe obschestvo
zao: zao, zakrytoe aktsionernoe obshchestvo, zakrytoye aktsionernoye obshchestvo, zakrytoe aktsionernoe obschestvo
nao: nao
tov: tov, tovarystvo z obmezhenoyu vidpovidalnistyu, tovarystvo z obmezhenoiu vidpovidalnistiu
prat: prat, pryvatne aktsionerne tovarystvo
pat: pat, publichne aktsionerne tovarystvo
odo: odo
too: too, tovarishchestvo s ogranichennoy otvetstvennostyu
fgup: fgup, federalnoe gosudarstvennoe unitarnoe predpriyatie
jsc: jsc, joint stock company, joint stock co, js co
pjsc: pjsc, public joint stock company, public joint stock co, pjs co
ojsc: ojsc, open joint stock company
cjsc: cjsc, closed joint stock company
pjs: pjs, private joint stock company, private joint stock
ae: ae, anonymi etaireia, anonymos etaireia, anonymos etairia, anonymi etairia, aebe, aeve
epe: epe, etaireia periorismenis efthynis
ike: ike
srl ro: sc srl
kk: kk, kabushiki kaisha, kabushiki gaisha, kabushikikaisha, co kk
gk: gk, godo kaisha
yk: yk, yugen kaisha
sdn bhd: sdn bhd, sendirian berhad, sdn berhad
bhd: bhd, berhad
pt: pt, perseroan terbatas
tbk: tbk
tnhh: tnhh, cong ty tnhh, cong ty trach nhiem huu han
ctcp: ctcp, cong ty co phan
fze: fze, fz e, free zone establishment
fzco: fzco, fzc, fz co, free zone company
fz llc: fz llc, fzllc
dmcc: dmcc
wll: wll, with limited liability
sal: sal, sal offshore, sal holding
sae: sae
bsc: bsc, bsc c
ksc: ksc, kscc, kscp
saog: saog, saoc
qsc: qsc, qpsc
dhmm: dhmm, shmm
koll sti: koll sti, kollektif sirketi, kollektif sirket
kom sti: kom sti, komandit sirketi, komandit sirket
ltd: בע מ, בעמ, المحدودة, محدودة, ذات مسؤولية محدودة, ذات المسؤولية المحدودة, با مسئولیت محدود, จำกัด
jsc: مساهمة, المساهمة, مساهمة عامة, المساهمة العامة, จำกัด มหาชน
pjs: سهامی خاص
pjsc: سهامی عام
co: บริษัท`;
/** Forms that become an ordinary short word once folded, so they are recognised by the letters of the original. */
const NATIVE_FORMS: [RegExp, string, string][] = [
  [/(?<!\p{L})ип(?!\p{L})/iu, "ip", "ip"], [/(?<!\p{L})фоп(?!\p{L})/iu, "fop", "ip"], [/(?<!\p{L})чп(?!\p{L})/iu, "chp", "ip"],
  [/(?<!\p{L})зат(?!\p{L})/iu, "zat", "zao"], [/(?<!\p{L})тзов(?!\p{L})/iu, "tzov", "tov"],
  [/(?<!\p{L})oü(?!\p{L})/iu, "ou", "ou"], [/(?<!\p{L})შპს(?!\p{L})/u, "shps", "llc"],
];

const looseWord = (t: string): string => (t.length > 4 ? soundKey(t) : t);
const LEGAL = new Map<string, string>();
/** Forms so long that they are nothing else, also in the middle of a name: "... Anonim Şirketi TÜPRAŞ". */
const LEGAL_LONG = new Set<string>();
const LONG_START = new Set<string>();
let LEGAL_MAX = 1;
for (const line of LEGAL_TABLE.trim().split("\n")) {
  const at = line.indexOf(":");
  const canon = line.slice(0, at) === "srl ro" ? "srl" : line.slice(0, at);
  for (const form of line.slice(at + 1).split(",")) {
    const words = (/[^\x00-\x7f]/.test(form) ? foldName(form) : form.trim()).split(" ");
    LEGAL_MAX = Math.max(LEGAL_MAX, words.length);
    const loose = words.map(looseWord).join(" ");
    LEGAL.set(loose, canon);
    if (form.length >= 14 && !/compan|corporation|incorporated/.test(form)) { LEGAL_LONG.add(loose); LONG_START.add(words[0]!); }
  }
}
const words = (s: string): string[] => s.trim().split(/\s+/);
/** Forms also written in front of the name. */
const LEGAL_START = new Set(words("ooo ao pao oao zao nao tov prat pat odo too fgup ip pt uab sia ab as oy pjsc ojsc cjsc jsc gmbh llc ltd sarl tnhh ctcp stichting doo ad ae co kk sc"));
/** Forms that are nothing else, so they are dropped inside a name as well. */
const LEGAL_ANY = new Set(words("ltd llc llp inc gmbh plc ooo oao zao pao pjsc ojsc cjsc jsc sarl srl kft zrt nyrt spzoo doo eood uab bhd pty pvt pte wll dmcc fze fzco"));
/** Plain words that carry meaning unless they close the name. */
const LEGAL_END_ONLY = new Set(["limited", "company", "corporation", "incorporated", "compagnie", "cie", "co"]);
/** Also surnames or words: "Sa" in a mixed-case name is not the form "SA". */
const LEGAL_CASED = new Set(words("sa as ao ad se ca pat too eg ev ans ou sal cv dd"));

const CJK_LEGAL: [string, string][] = [
  ["股份有限公司", "co ltd"], ["有限责任公司", "llc"], ["有限公司", "ltd"], ["集团公司", "group co"], ["公司", "co"],
  ["株式会社", "kk"], ["有限会社", "yk"], ["合同会社", "gk"], ["주식회사", "kk"], ["유한회사", "ltd"], ["유한책임회사", "llc"],
];
const simplifyHan = (s: string): string => s.replace(/\p{Script=Han}/gu, (c) => HAN.get(c) ?? c);
const CJK_FORMS = CJK_LEGAL.map(([f, c]) => [simplifyHan(f), c] as const).sort((a, b) => b[0].length - a[0].length);

const STOP = new Set(words("and the of for in at on by to a an und et y e i ve va de del della di da do dos das du des la le les el los las der die das den van von zu z s al ul bin ibn ben bint binti bt abu abou umm und oder w og och en"));

function legalAt(tokens: string[], from: number, to: number): string | undefined {
  const part = tokens.slice(from, to);
  const direct = LEGAL.get(part.map(looseWord).join(" "));
  if (direct) return direct;
  return part.length >= 2 && part.every((t) => t.length === 1) ? LEGAL.get(part.join("")) : undefined;
}

function splitLegal(original: string, all: string[]): { tokens: string[]; legalForms: string[] } {
  const forms: string[] = [];
  let tokens = all;
  let cased: Set<string> | undefined;
  /** Short words written "Sa", "As" or "Sá" in a mixed-case name. */
  // "A.S.Brod" are initials glued to a surname, not the form A.S.
  const glued = /^\s*((?:\p{Lu}\.){2,3})\p{Lu}\p{Ll}/u.exec(original)?.[1];
  const isWord = (t: string): boolean => {
    if (glued && t === all[0] && t === foldName(glued)) return true;
    if (!LEGAL_CASED.has(t)) return false;
    if (!cased) {
      cased = new Set();
      for (const w of original.normalize("NFC").match(/[\p{L}\p{M}\p{N}]+/gu) ?? []) {
        if (/^\p{Lu}\p{Ll}+$/u.test(w) || (/á|ã|â/i.test(w) && w.length === 2)) cased.add(foldName(w));
      }
    }
    return cased.has(t);
  };
  // CJK forms are glued to the name.
  if (RE_CJK.test(original)) {
    tokens = tokens.flatMap((t) => {
      if (!RE_CJK.test(t)) return t;
      let s = simplifyHan(t);
      for (let again = true; again;) {
        again = false;
        for (const [f, c] of CJK_FORMS) {
          if (s.endsWith(f) || s.startsWith(f)) {
            s = s.endsWith(f) ? s.slice(0, -f.length) : s.slice(f.length);
            forms.push(c);
            again = s.length > 0;
            break;
          }
        }
      }
      return s || [];
    });
    const rest = tokens.filter((t) => {
      const form = t === "株" || t === "주" ? "kk" : t === "有" || t === "유" ? "ltd" : CJK_FORMS.find(([f]) => f === t)?.[1];
      if (form) forms.push(form);
      return !form;
    });
    if (rest.length) tokens = rest;
    else {
      tokens = all;
      forms.length = 0;
    }
  }
  if (tokens.length > 1 && /[^\x00-\x7f]/.test(original)) {
    for (const [written, token, form] of NATIVE_FORMS) {
      const at = tokens[0] === token ? 0 : tokens[tokens.length - 1] === token ? tokens.length - 1 : -1;
      if (at < 0 || tokens.length < 2 || !written.test(original)) continue;
      tokens = tokens.filter((_, i) => i !== at);
      forms.push(form);
    }
  }
  const substantial = (list: string[]): boolean => list.some((t) => !STOP.has(t) || list.length > 1);
  for (let again = true; again;) {
    again = false;
    for (let n = Math.min(LEGAL_MAX, tokens.length - 1); n >= 1; n--) {
      const form = legalAt(tokens, tokens.length - n, tokens.length);
      if (!form || (n === 1 && isWord(tokens[tokens.length - 1]!))) continue;
      const rest = tokens.slice(0, -n);
      while (rest.length > 1 && rest[rest.length - 1] === "and") rest.pop();
      if (!substantial(rest)) continue;
      tokens = rest;
      forms.unshift(form);
      again = true;
      break;
    }
  }
  for (let again = true; again;) {
    again = false;
    for (let n = Math.min(LEGAL_MAX, tokens.length - 1); n >= 1; n--) {
      const form = legalAt(tokens, 0, n);
      if (!form || !LEGAL_START.has(form) || (n === 1 && (isWord(tokens[0]!) || LEGAL_END_ONLY.has(tokens[0]!)))) continue;
      if (!substantial(tokens.slice(n))) continue;
      // "PAT" or "KK" in front of nothing but generic words is the name itself, as in "PAT Holding GmbH".
      if (n === 1 && tokens[0]!.length <= 3 && !LEGAL_ANY.has(tokens[0]!) &&
        tokens.slice(1).every((t) => LEGAL.has(t) || STOP.has(t) || GENERIC.has(tokenKey(t)))) continue;
      tokens = tokens.slice(n);
      forms.push(form);
      again = true;
      break;
    }
  }
  for (let at = 1; at < tokens.length - 1; at++) {
    if (!LONG_START.has(tokens[at]!)) continue;
    for (let n = Math.min(LEGAL_MAX, tokens.length - 1 - at); n >= 1; n--) {
      if (!LEGAL_LONG.has(tokens.slice(at, at + n).map(looseWord).join(" "))) continue;
      forms.push(legalAt(tokens, at, at + n)!);
      tokens = [...tokens.slice(0, at), ...tokens.slice(at + n)];
      break;
    }
  }
  if (tokens.length > 1 && tokens.some((t) => LEGAL_ANY.has(t))) {
    const rest = tokens.filter((t) => !LEGAL_ANY.has(t));
    if (rest.length && substantial(rest)) {
      for (const t of tokens) if (LEGAL_ANY.has(t)) forms.push(LEGAL.get(t) ?? t);
      tokens = rest;
    }
  }
  return { tokens, legalForms: [...new Set(forms)] };
}

export function normalizeName(s: string): NormalizedName {
  const original = String(s ?? "");
  const folded = foldName(original);
  const all = folded ? folded.split(" ") : [];
  return { original, folded, ...splitLegal(original, all) };
}

// -------------------------------------------------------------- token weights

const keySet = (s: string): Set<string> => new Set(words(s).map(tokenKey));

/** Words that say what a business does, not which one it is. */
const GENERIC = keySet(`trading trade general global international national group holding holdings company corporation enterprise business
  commercial commerce industry industrial service services investment investments capital finance financial fund bank banking insurance
  management consulting consultancy solutions technology technologies systems engineering construction contracting building development
  import export importers exporters logistics transport transportation shipping maritime marine freight cargo travel tours agency
  energy oil gas petroleum petrochemical chemical chemicals power electric electronics electronic mining metals steel products production
  manufacturing factory plant equipment machinery parts materials supply supplies distribution wholesale retail store shop market marketing
  media communications telecommunications telecom network software digital data computer information research institute center centre centr
  center university college school foundation association organization organisation society union federation committee council office bureau
  department ministry government state public private limited partners partnership brothers sons associates real estate property properties
  food foods agricultural agriculture pharmaceutical pharma medical health healthcare textile textiles garment design security defense defence
  aviation airlines airways air auto automotive motors jewelry jewellery exchange money establishment est project projects joint venture
  ticaret sanayi sirketi dis ithalat ihracat insaat taahhut muhendislik turizm pazarlama nakliyat gida tekstil
  torgovyy torgovaya dom kompaniya firma zavod predpriyatie gruppa nauchno proizvodstvennoe obedinenie promyshlennaya
  handel handels gesellschaft vertrieb verwaltungs beteiligungs dienstleistungen comercio comercial servicios inversiones industria industrias
  compania societe commerciale generale etablissements constructora importadora exportadora distribuidora sociedad empresa
  shipmanagement vessel ship mv mt co corp inc ltd llc branch division new one first world`);
/** Offices that a company can also carry in its name ("President Chain Store"). */
const OFFICES = keySet("president ceo cfo coo cto chairman chairwoman minister premier senator governor ambassador director secretary judge marshal admiral commander captain general major");
/** Titles and honorifics, set aside when names of persons are compared. */
const TITLES = new Set([...OFFICES, ...keySet(`mr mrs ms miss mister dr prof professor doctor eng sir madam dame lord haji hajji mullah molla maulvi mawlawi maulana shaykh sayyid
  colonel gen col capt lt sgt lieutenant brigadier qari ayatollah ayatullah hojatoleslam hojjatoleslam hazrat hazret sayin gospodin gospozha gospozja
  herr frau monsieur madame mme mlle senor senora signor signora comrade tovarishch prezident prezidenti cumhurbaskani`)]);
/** Widely borne names and places: they prove little alone. */
const COMMON = keySet(`muhammad ahmad ali husayn hasan umar khalid ibrahim ismail mustafa mahmud yusuf abdul abdullah abdulrahman said karim
  hamid rashid nasir jamal khan hussain singh kumar ivan aleksandr sergei vladimir dmitri nikolai mikhail andrei aleksei yevgeny viktor igor oleg
  pavel yuri anna maria elena olga natalia john james robert michael william david george peter paul thomas jose juan carlos luis antonio francisco
  jean pierre kim lee park li wang zhang chen liu ivanov petrov smith garcia hernandez lopez martinez rodriguez gonzalez perez
  china chinese russia russian iran iranian korea korean syria syrian iraq turkey turkish india indian america american usa uk europe european
  asia asian africa african middle east eastern west western north northern south southern central united islamic arab gulf
  london paris moscow beijing shanghai shenzhen dubai tehran istanbul hong kong singapore berlin
  smirnov kuznetsov sokolov popov lebedev kozlov novikov morozov volkov solovyov solovyev soloviev vasilyev vasiliev zaytsev
  pavlov semyonov semenov golubev vinogradov bogdanov vorobyov vorobyev fyodorov fedorov mikhaylov mikhailov belyaev tarasov belov
  komarov orlov kiselyov kiselev makarov andreev andreyev kovalyov kovalev ilyin gusev titov kuzmin kudryavtsev baranov kulikov alekseev
  alekseyev stepanov yakovlev sorokin sergeev sergeyev romanov zakharov borisov korolyov korolev gerasimov ponomaryov ponomarev grigoryev grigoriev
  ivanova petrova smirnova kuznetsova sokolova popova lebedeva kozlova novikova morozova volkova solovyova vasilyeva pavlova semenova
  shevchenko kovalenko bondarenko tkachenko kravchenko kovalchuk
  star sun golden gold royal alpha blue green red black white sea ocean city house`);

const W_STOP = 0.05;
const W_GENERIC = 0.15;
const W_COMMON = 0.45;


function ceiling(token: string, key: string): number {
  if (STOP.has(token)) return W_STOP;
  if (GENERIC.has(key) || LEGAL_ANY.has(token)) return W_GENERIC;
  if (TITLES.has(key)) return W_GENERIC;
  // A legal form left standing inside a name, or a short surname that looks like one.
  if (LEGAL.has(token)) return LEGAL_CASED.has(token) ? W_COMMON : W_GENERIC;
  if (/^[a-z]$/.test(token)) return 0.2;
  if (COMMON.has(key)) return W_COMMON;
  return 1;
}

/** Weights without a corpus: only the built-in lists of common words. */
export const defaultTokenWeight: TokenWeight = (token) => ceiling(token, tokenKey(token));

/**
 * Inverse document frequency scaled to 0..1. Words never seen weigh the most.
 * Pass every name of the corpus once; spellings of one word are counted together.
 */
export function makeTokenWeight(names: Iterable<string>): TokenWeight {
  const lists: string[][] = [];
  for (const name of names) lists.push(normalizeName(name).tokens);
  return weightOf(lists);
}

function weightOf(lists: string[][]): TokenWeight {
  const df = new Map<string, number>();
  for (const tokens of lists) {
    for (const k of new Set(tokens.map(tokenKey))) df.set(k, (df.get(k) ?? 0) + 1);
  }
  // A small corpus says little about rarity.
  const size = Math.max(lists.length, 1000);
  const top = Math.log(size);
  return (token) => {
    const key = tokenKey(token);
    const cap = ceiling(token, key);
    if (cap <= W_GENERIC) return cap;
    const idf = Math.log(size / (df.get(key) ?? 1)) / top;
    return Math.min(cap, Math.max(/\d/.test(token) ? 0.5 : 0.2, idf));
  };
}

// ----------------------------------------------------------------- comparison

const MAX_TOKENS = 30;
const W_PATRONYMIC = 0.25;
const PATRONYMIC = /.{2}(?:[oe]v[iy](?:ch|tj|c)|[oe]vna|ich?na)$/;
/** Two patronymics of different fathers. The endings say nothing, so only what stands before them is compared. */
function otherFather(a: string, b: string): boolean {
  const stem = (t: string): string => tokenKey(t.replace(/(?:[oe]v[iy](?:ch|tj|c)|[oe]vna|ich?na)$/, ""));
  const x = stem(a), y = stem(b);
  return x !== y && distance(x, y, 1) > (Math.min(x.length, y.length) >= 5 ? 1 : 0);
}
/** Extra words that do not hint at a different party. */
const NEUTRAL = new Set([...TITLES, ...keySet("group holding company corporation co corp inc ltd llc mv mt")]);

/** A normalized name with everything a comparison needs, computed once. */
export interface PreparedName extends NormalizedName {
  keys: string[];
  /** One bit per letter, to reject unlike tokens without measuring them. */
  masks: number[];
  weights: number[];
  total: number;
  weightFn: TokenWeight;
  /** Written in Arabic script, so short vowels are missing. */
  unvowelled: boolean;
  /** Two to four syllables that read as a Korean name. */
  korean: boolean;
  /** Tokens that are two or three initials written together: "V.V." */
  initials: Set<string>;
  patronymic: string | null;
  /** One word in letters of two alphabets. */
  mixed: boolean;
  /** Each token as its writer had it. Filled when reasons are given. */
  written?: string[];
  /** All tokens as one word. */
  joined: string;
  /** Two or three neighbours written as one word, longest first. */
  joins: { at: number; size: number; text: string; key: string; mask: number }[];
}

function mask(k: string): number {
  let m = 0;
  for (let i = 0; i < k.length; i++) m |= 1 << (k.charCodeAt(i) & 31);
  return m;
}
function bits(x: number): number {
  let v = x - ((x >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

/** Do this once per listed name, with the same weight function as the comparison. */
export function prepareName(name: string | NormalizedName, weight: TokenWeight = defaultTokenWeight): PreparedName {
  const n = typeof name === "string" ? normalizeName(name) : name;
  const tokens = n.tokens.length > MAX_TOKENS ? n.tokens.slice(0, MAX_TOKENS) : n.tokens;
  const keys = tokens.map(tokenKey);
  const weights = tokens.map(weight);
  // A patronymic is often left out: it says less than a surname. With two such words we cannot tell which is which.
  const patronymics = tokens.length >= 3 ? tokens.flatMap((t, i) => (PATRONYMIC.test(t) ? [i] : [])) : [];
  if (patronymics.length === 1) weights[patronymics[0]!] = Math.min(weights[patronymics[0]!]!, W_PATRONYMIC);
  // "Prime Minister Dr.": one title says as little as three. In the name of a company an office is a word like others.
  const company = n.legalForms.length > 0 || tokens.some((_, i) => GENERIC.has(keys[i]!) && !TITLES.has(keys[i]!));
  let titles = 0;
  keys.forEach((k, i) => {
    if (company ? OFFICES.has(k) && !GENERIC.has(k) : TITLES.has(k) && titles++ > 0) weights[i] = company ? W_COMMON : W_STOP;
  });
  tokens.forEach((t, i) => { if ((t === "prime" || t === "vice" || t === "deputy") && i + 1 < keys.length && OFFICES.has(keys[i + 1]!)) weights[i] = W_STOP; });
  const initials = new Set<string>();
  if (n.original.includes(".")) {
    for (const m of n.original.matchAll(/(?<![\p{L}\p{N}.])(?:\p{Lu}\.){2,3}(?!\p{L}(?!\p{L}))/gu)) initials.add(foldName(m[0]));
    tokens.forEach((t, i) => { if (initials.has(t)) weights[i] = W_COMMON; });
  }
  const joins: PreparedName["joins"] = [];
  for (let size = 3; size >= 2; size--) {
    for (let at = 0; at + size <= tokens.length; at++) {
      const parts = tokens.slice(at, at + size);
      // Three words written as one nearly always hold a particle or an initial ("Abd al-Rahman").
      if (size === 3 && !parts.some((t) => t.length <= 4)) continue;
      const text = parts.join("");
      const key = tokenKey(text);
      joins.push({ at, size, text, key, mask: mask(key) });
    }
  }
  return {
    original: n.original, folded: n.folded, tokens, legalForms: n.legalForms, keys, masks: keys.map(mask), weights,
    total: weights.reduce((a, b) => a + b, 0), weightFn: weight,
    unvowelled: RE_ARABIC.test(n.original) && !RE_LATIN.test(n.original), korean: looksKorean(tokens), mixed: hasMixedScripts(n.original), initials,
    patronymic: patronymics.length === 1 ? tokens[patronymics[0]!]! : null, joined: tokens.join(""), joins,
  };
}

/** Edits allowed for a token of this length. Up to four letters must agree exactly. */
const allowed = (len: number): number => (len <= 4 ? 0 : len <= 7 ? 1 : len <= 11 ? 2 : 3);

let ROWS = [new Uint16Array(64), new Uint16Array(64), new Uint16Array(64)];

/** Edit distance with swaps of neighbours, or max + 1 when above max. */
function distance(a: string, b: string, max: number): number {
  const n = a.length, m = b.length;
  if (Math.abs(n - m) > max) return max + 1;
  if (m >= ROWS[0]!.length) ROWS = ROWS.map(() => new Uint16Array(2 * m + 2));
  let before = ROWS[0]!, prev = ROWS[1]!, row = ROWS[2]!;
  for (let j = 0; j <= m; j++) prev[j] = j;
  for (let i = 1; i <= n; i++) {
    row[0] = i;
    let low = i;
    const c = a.charCodeAt(i - 1);
    for (let j = 1; j <= m; j++) {
      const e = b.charCodeAt(j - 1);
      let v = prev[j - 1]!;
      if (c !== e) {
        v = Math.min(v, prev[j]!, row[j - 1]!) + 1;
        if (i > 1 && j > 1 && c === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === e) v = Math.min(v, before[j - 2]! + 1);
      }
      row[j] = v;
      if (v < low) low = v;
    }
    if (low > max) return max + 1;
    const spare = before;
    before = prev;
    prev = row;
    row = spare;
  }
  return prev[m]!;
}

const HAS_DIGIT = /\d/;

/** Likeness of two different keys, 0 when they are too far apart. */
function fuzzy(ka: string, ma: number, kb: string, mb: number): number {
  const len = Math.min(ka.length, kb.length);
  const longest = Math.max(ka.length, kb.length);
  if (ka.charCodeAt(0) > 0x2e7f || kb.charCodeAt(0) > 0x2e7f) return cjkLike(ka, kb);
  const max = allowed(len);
  if (max === 0 || longest - len > max || bits(ma ^ mb) > 2 * max) return 0;
  if (HAS_DIGIT.test(ka) || HAS_DIGIT.test(kb)) return 0;
  const d = distance(ka, kb, max);
  if (d > max) return 0;
  return Math.max(0, 1 - (1.1 * d) / longest - (ka[0] === kb[0] ? 0 : 0.1));
}

/**
 * The sound key hides real differences ("Siemens" and "Cement" are one letter apart in it),
 * so a near match must also hold between the words as written.
 */
function alike(ta: string, ka: string, ma: number, tb: string, kb: string, mb: number): number {
  const sim = fuzzy(ka, ma, kb, mb);
  if (sim === 0 || ka.charCodeAt(0) > 0x2e7f) return sim;
  const limit = allowed(Math.min(ka.length, kb.length)) + 1;
  const d = distance(ta, tb, limit);
  if (d > limit) return 0;
  return Math.max(0, 0.6 * sim + 0.4 * (1 - (1.1 * d) / Math.max(ta.length, tb.length)));
}

/** Different spellings under one key. "Jong" and "Yong" are two names more often than one. */
function spelling(a: string, b: string): number {
  if (a[0] === b[0] || !"jy".includes(a[0]!) || !"jy".includes(b[0]!)) return 0.95;
  return Math.min(a.length, b.length) <= 4 ? 0.5 : 0.85;
}

/**
 * Whether consonants may prove a name. Only for a name asked in Arabic script, which gives all that its writer can give: then the
 * long vowels must fit, and enough words agree that few people bear. How rare a word is, the listed name says.
 */
function consonantsProve(asked: PreparedName, listed: PreparedName, pairs: Pairing[], swapped: boolean): boolean {
  if (!asked.unvowelled || listed.unvowelled) return false;
  let words = 0, rare = 0;
  const count = (weight: number): void => { if (weight > W_GENERIC) words++; if (weight > W_COMMON) rare++; };
  for (const p of pairs) {
    const [x, y] = swapped ? [p.b, p.a] : [p.a, p.b];
    if (p.kind === KIND.consonants && !vowelsFit(x.replace(/ /g, ""), y.replace(/ /g, ""))) return false;
    const at = swapped ? p.i : p.j;
    count(at >= 0 ? listed.weights[at]! : Math.max(...listed.tokens.map((t, i) => (y.split(" ").includes(t) ? listed.weights[i]! : 0))));
  }
  asked.tokens.forEach((t) => { const j = listed.tokens.indexOf(t); if (j >= 0) count(listed.weights[j]!); });
  return rare >= 2 || (words >= 3 && rare >= 1);
}

/** How two different words with one key agree, or null when their languages do not allow it. */
function underOneKey(a: string, b: string, A: PreparedName, B: PreparedName): { kind: Kind; sim: number } | null {
  const x = LOOSE.get(a), y = LOOSE.get(b);
  if (x || y) {
    const korean = x?.korean && y?.korean && x.group === y.group;
    if (korean || hardKey(a) !== hardKey(b)) return korean || x?.korean || y?.korean ? (A.korean && B.korean ? { kind: KIND.korean, sim: 0.92 } : null) : { kind: KIND.known, sim: 0.92 };
  }
  // The vowels were supplied by us, unless the word is one that we know.
  if (A.unvowelled !== B.unvowelled && !VARIANTS.has(soundKey(a))) return { kind: KIND.consonants, sim: 0.86 };
  return { kind: KIND.spelling, sim: spelling(a, b) };
}

/** Spellings of one well-known name, or no more than a doubled letter apart: as good as the same word. */
const sureSpelling = (a: string, b: string): boolean =>
  (VARIANTS.has(soundKey(a)) && VARIANTS.has(soundKey(b))) || a.replace(/(.)\1+/g, "$1") === b.replace(/(.)\1+/g, "$1");

/** Characters carry much more than letters: names up to three must agree exactly. */
function cjkLike(a: string, b: string): number {
  if (!RE_CJK.test(a) || !RE_CJK.test(b)) return 0;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  if (s.length >= 2 && l.startsWith(s)) return 0.45 + (0.5 * s.length) / l.length;
  if (s.length < 4) return 0;
  const max = Math.floor(l.length / 4);
  const d = distance(a, b, max);
  return d > max ? 0 : 1 - d / l.length;
}

/** Likeness of an Arabic-script token to a Latin one, by consonants. */
function byConsonants(ar: string, la: string): number {
  // A word whose vowels we know is no riddle: محمد is Muhammad and not Mahmud.
  if (VARIANTS.has(soundKey(ar))) return 0;
  const s = skeleton(ar);
  if (s.length < 2 || s !== skeleton(la)) return 0;
  return (s.length === 2 ? 0.74 : 0.86) - (longVowelsAgree(ar, la) ? 0 : 0.16);
}

/** The vowels before, between and after the consonants that skeleton() keeps. */
function vowelGaps(t: string): string[] {
  const out = [""];
  let last = "";
  for (let i = 0; i < t.length; i++) {
    let c = t[i]!;
    if ("aeiouywv".includes(c)) { out[out.length - 1] += c; continue; }
    if (t[i + 1] === "h" && "sczkgdtp".includes(c)) c += t[++i];
    else if (c === "d" && t[i + 1] === "j") i++;
    if (c !== last) out.push("");
    last = c;
  }
  return out;
}
/**
 * True when each long vowel that one side writes stands at the same place on the other. Hussein has a long one that حسن (Hasan)
 * lacks, and Mahmoud one that محمد (Muhammad) lacks.
 */
function vowelsFit(ar: string, la: string): boolean {
  const x = vowelGaps(ar), y = vowelGaps(la);
  if (x.length !== y.length) return false;
  return x.every((a, i) => {
    const l = y[i]!, end = i === x.length - 1;
    if (i === 0) return true;
    if (/ou|oo|uo|[ao]w|au|v|w/.test(l) && !a.includes("w")) return false;
    if (/ei|ee|ii|[eao]y|ai/.test(l) && !a.includes("y")) return false;
    if (end && /[iy]$/.test(l) && !a.includes("y")) return false;
    return (!a.includes("w") || /[uowv]/.test(l)) && (!a.includes("y") || /[ieyj]/.test(l) || (end && l === "a")) && (!a.includes("a") || end || /[aeo]/.test(l));
  });
}

/** Different words for one line of business: worth a look, never proof. */
const SYNONYMS = [keySet("air airline airlines airways aviation")];
const synonyms = (a: string, b: string): boolean => SYNONYMS.some((s) => s.has(a) && s.has(b));

const KIND = { spelling: 0, letters: 1, joined: 2, consonants: 3, initial: 4, acronym: 5, part: 6, synonym: 7, known: 8, korean: 9 } as const;
type Kind = (typeof KIND)[keyof typeof KIND];
/** i and j: the places of the two words, or -1 when one of them is several words. */
interface Pairing { kind: Kind; i: number; j: number; a: string; b: string; sim: number }

const LIMITED = new Set(["ltd", "pvt ltd", "pte ltd", "pty ltd", "llc", "gmbh", "ug", "sarl", "srl", "srl de cv", "sl", "ltda", "lda", "bv", "bvba", "ltd sti", "spzoo", "sro", "kft", "doo", "ood", "eood", "uab", "sia", "ou", "ooo", "tov", "too", "odo", "aps", "epe", "yk", "gk", "sdn bhd", "tnhh", "fz llc", "wll", "dhmm", "eurl", "fze", "fzco"]);
const PARTNERSHIP = new Set(["llp", "lp", "kg", "gmbh co kg", "ohg", "snc", "scs", "vof", "sp j", "sp k", "koll sti", "kom sti"]);
/** "co" and "group co" say nothing about the kind of company. */
const legalClass = (f: string): number => (f === "co" || f === "group co" || f === "stichting" || f === "ip" ? 0 : LIMITED.has(f) ? 1 : PARTNERSHIP.has(f) ? 2 : 3);
function legalConflict(a: string[], b: string[]): boolean {
  const ca = a.map(legalClass).filter(Boolean), cb = b.map(legalClass).filter(Boolean);
  return ca.length > 0 && cb.length > 0 && !ca.some((c) => cb.includes(c));
}

const quote = (list: string[]): string => list.slice(0, 4).map((t) => `"${t}"`).join(", ") + (list.length > 4 ? " and others" : "");
/** Highest score of an agreement that is never proof. */
const HELD = 0.84;

/** The tokens of a name as its writer had them, so that a reason quotes "San." and not our "sanayi". */
function asWritten(p: PreparedName): string[] {
  if (p.written) return p.written;
  const words = p.original.slice(0, MAX_CHARS).split(/[\s,;()"«»“”/_–—-]+/).filter(Boolean);
  const folded = words.map((w) => foldName(w).split(" "));
  const at: number[] = [];
  let from = 0;
  for (const t of p.tokens) {
    const j = folded.findIndex((f, x) => x >= from && f.includes(t));
    at.push(j);
    if (j >= 0) from = folded[j]!.length > 1 ? j : j + 1;
  }
  return p.written = p.tokens.map((t, i) => {
    let text: string;
    if (p.initials.has(t)) return t.toUpperCase().replace(/./gu, "$&.");
    if (at[i]! >= 0) {
      const word = words[at[i]!]!, within = word.toLowerCase().indexOf(t);
      text = folded[at[i]!]!.length === 1 ? word : within >= 0 ? word.slice(within, within + t.length) : STOP.has(t) ? t : word;
    }
    else {
      // The words between those that were found: "Abd al" for our "abdul".
      const before = at.slice(0, i).findLast((j) => j >= 0) ?? -1, after = at.slice(i + 1).find((j) => j >= 0) ?? words.length;
      const gap = words.slice(before + 1, after);
      let first = i;
      while (first > 0 && at[first - 1]! < 0) first--;
      const alone = first === i && !(at[i + 1]! < 0) && !TURKISH_TRADE.has(t);
      text = alone && gap.length <= 3 ? gap.join(" ") : (alone ? t : gap[i - first] ?? t);
    }
    return text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{M}\p{N}.]+$/gu, "").replace(/(?<=\p{L}{4})\.$/u, "") || t;
  });
}

const round = (x: number): number => Math.round(Math.min(1, Math.max(0, x)) * 1000) / 1000;

/**
 * Compare two names. Strings work; for many comparisons pass names from prepareName,
 * made with the same `weight`, and nothing is computed twice. Put the name asked about first: reasons quote it first, and
 * agreement in consonants only can prove a name asked in Arabic script, never one asked in Latin letters.
 */
export function compareNames(
  a: string | NormalizedName | PreparedName,
  b: string | NormalizedName | PreparedName,
  weight?: TokenWeight,
): NameComparison {
  const own = (x: string | NormalizedName | PreparedName): x is PreparedName => typeof x !== "string" && "weightFn" in x;
  const w = weight ?? (own(b) ? b.weightFn : own(a) ? a.weightFn : defaultTokenWeight);
  let A = own(a) && a.weightFn === w ? a : prepareName(a, w);
  let B = own(b) && b.weightFn === w ? b : prepareName(b, w);
  // One fixed order, so that the score does not depend on which name comes first.
  const swapped = A.tokens.length > B.tokens.length || (A.tokens.length === B.tokens.length && A.folded > B.folded);
  if (swapped) [A, B] = [B, A];
  const na = A.tokens.length, nb = B.tokens.length;
  if (!na || !nb) return { score: 0, exact: false, reasons: ["One of the names has no readable words"] };

  let usedA = 0, usedB = 0;
  let sumA = 0, sumB = 0;
  /** Matched tokens that tell parties apart, and the weight they carry. */
  let strong = 0, evidence = 0;
  const pairs: Pairing[] = [];
  /** Never more than "possible". */
  let held = false;
  const take = (i: number, sizeA: number, j: number, sizeB: number, sim: number): void => {
    let wa = 0, wb = 0;
    for (let x = i; x < i + sizeA; x++) { usedA |= 1 << x; wa += A.weights[x]!; }
    for (let x = j; x < j + sizeB; x++) { usedB |= 1 << x; wb += B.weights[x]!; }
    sumA += sim * wa;
    sumB += sim * wb;
    const m = sim * Math.min(wa, wb);
    evidence += m;
    if (m >= 0.2 && sim >= 0.7) strong++;
  };

  const cross = A.unvowelled !== B.unvowelled;
  // 1. The same word, or a known spelling of it.
  let sameRaw = 0;
  for (let i = 0; i < na; i++) {
    const k = A.keys[i]!;
    let hit = -1, how: { kind: Kind; sim: number } | null = null;
    for (let j = 0; j < nb; j++) {
      if (B.keys[j] !== k || usedB & (1 << j)) continue;
      if (A.tokens[i] === B.tokens[j]) { hit = j; how = null; break; }
      if (hit < 0 && (how = underOneKey(A.tokens[i]!, B.tokens[j]!, A, B))) hit = j;
    }
    if (hit < 0) continue;
    take(i, 1, hit, 1, how ? how.sim : 1);
    if (!how) sameRaw++;
    else pairs.push({ kind: how.kind, i, j: hit, a: A.tokens[i]!, b: B.tokens[hit]!, sim: how.sim });
  }
  const exact = sameRaw > 0 && A.tokens.every((t) => B.tokens.includes(t)) && B.tokens.every((t) => A.tokens.includes(t));
  const fullA = (1 << na) - 1, fullB = (1 << nb) - 1;

  if (!exact && (usedA !== fullA || usedB !== fullB)) {
    if (A.joined === B.joined) {
      // 2a. Only the spaces differ.
      usedA = usedB = 0; sumA = sumB = strong = evidence = 0; pairs.length = 0;
      take(0, na, 0, nb, 0.98);
      strong = 2;
      pairs.push({ kind: KIND.joined, i: -1, j: -1, a: A.tokens.join(" "), b: B.tokens.join(" "), sim: 0.98 });
    } else {
      // 2b. One word here, two or three there.
      if (na > 1 || nb > 1) {
        for (const flip of [false, true]) {
          const S = flip ? B : A, L = flip ? A : B;
          for (let i = 0; i < S.tokens.length; i++) {
            const whole = S.tokens[i]!;
            if (whole.length < 2) continue;
            for (const g of L.joins) {
              if (Math.abs(g.text.length - whole.length) > 4) continue;
              // "J P" is "JP", but two short words do not make a third.
              if (whole.length < 4 && (g.text !== whole || g.size !== whole.length)) continue;
              let sim = g.text === whole ? 0.98 : g.key === S.keys[i] ? 0.94 : 0;
              if (!sim && g.key.length >= 7) sim = alike(g.text, g.key, g.mask, whole, S.keys[i]!, S.masks[i]!) * 0.97;
              let kind: Kind = KIND.joined;
              if (cross && sim < 0.86) {
                const c = S.unvowelled ? byConsonants(whole, g.text) : byConsonants(g.text, whole);
                if (c > sim) { sim = c; kind = KIND.consonants; }
              }
              // Two words run together and then also misspelt: allow very little.
              if (sim < (kind === KIND.joined ? 0.88 : 0.7)) continue;
              const span = ((1 << g.size) - 1) << g.at;
              if ((flip ? usedB : usedA) & (1 << i)) break;
              if ((flip ? usedA : usedB) & span) continue;
              const text = L.tokens.slice(g.at, g.at + g.size).join(" ");
              if (flip) take(g.at, g.size, i, 1, sim); else take(i, 1, g.at, g.size, sim);
              pairs.push({ kind, i: flip ? -1 : i, j: flip ? i : -1, a: flip ? text : whole, b: flip ? whole : text, sim });
              break;
            }
          }
        }
      }
      // 3. Small spelling differences, best pair first.
      for (;;) {
        let best = 0, bi = -1, bj = -1, kind: Kind = KIND.letters;
        for (let i = 0; i < na; i++) {
          if (usedA & (1 << i)) continue;
          for (let j = 0; j < nb; j++) {
            if (usedB & (1 << j)) continue;
            let sim = alike(A.tokens[i]!, A.keys[i]!, A.masks[i]!, B.tokens[j]!, B.keys[j]!, B.masks[j]!);
            // Every written letter counts in Arabic script, so one that differs in a short word says more.
            if (sim && A.unvowelled && B.unvowelled && Math.min(A.tokens[i]!.length, B.tokens[j]!.length) <= 5) sim *= 0.8;
            let k: Kind = sim && A.keys[i]!.charCodeAt(0) > 0x2e7f && (A.keys[i]!.startsWith(B.keys[j]!) || B.keys[j]!.startsWith(A.keys[i]!)) ? KIND.part : KIND.letters;
            if (cross && sim < 0.86) {
              const c = A.unvowelled ? byConsonants(A.tokens[i]!, B.tokens[j]!) : byConsonants(B.tokens[j]!, A.tokens[i]!);
              if (c > sim) { sim = c; k = KIND.consonants; }
            }
            if (sim < 0.7 && synonyms(A.keys[i]!, B.keys[j]!)) { sim = 0.7; k = KIND.synonym; }
            if (sim > best) { best = sim; bi = i; bj = j; kind = k; }
          }
        }
        if (bi < 0) break;
        take(bi, 1, bj, 1, best);
        pairs.push({ kind, i: bi, j: bj, a: A.tokens[bi]!, b: B.tokens[bj]!, sim: best });
      }
      // 4. An initial for a word, only next to a real match.
      if (strong > 0) {
        for (let i = 0; i < na; i++) {
          if (usedA & (1 << i)) continue;
          for (let j = 0; j < nb; j++) {
            if (usedB & (1 << j)) continue;
            const x = A.tokens[i]!, y = B.tokens[j]!;
            if ((x.length === 1) === (y.length === 1) || x[0] !== y[0] || !/^[a-z]/.test(x) || STOP.has(x.length > 1 ? x : y)) continue;
            take(i, 1, j, 1, 0.6);
            pairs.push({ kind: KIND.initial, i, j, a: x, b: y, sim: 0.6 });
            break;
          }
        }
        // "V.V." for two words side by side.
        for (const flip of [false, true]) {
          const S = flip ? B : A, L = flip ? A : B;
          if (!S.initials.size) continue;
          for (let i = 0; i < S.tokens.length; i++) {
            const t = S.tokens[i]!;
            if ((flip ? usedB : usedA) & (1 << i) || !S.initials.has(t)) continue;
            for (let j = 0; j + t.length <= L.tokens.length; j++) {
              const span = ((1 << t.length) - 1) << j;
              if ((flip ? usedA : usedB) & span || ![...t].every((c, x) => L.tokens[j + x]![0] === c)) continue;
              if (flip) take(j, t.length, i, 1, 0.75); else take(i, 1, j, t.length, 0.75);
              const text = L.tokens.slice(j, j + t.length).join(" ");
              held = true;
              pairs.push({ kind: KIND.initial, i: flip ? -1 : i, j: flip ? i : -1, a: flip ? text : t, b: flip ? t : text, sim: 0.75 });
              break;
            }
          }
        }
      }
      // 5. An acronym for three or more words.
      for (const flip of [false, true]) {
        const S = flip ? B : A, L = flip ? A : B;
        if (L.tokens.length < 3) continue;
        for (let i = 0; i < S.tokens.length; i++) {
          const t = S.tokens[i]!;
          if ((flip ? usedB : usedA) & (1 << i) || t.length < 3 || t.length > 7 || !/^[a-z]+$/.test(t)) continue;
          const sim = t.length === 3 ? 0.6 : 0.72;
          for (let j = 0; j + t.length <= L.tokens.length; j++) {
            // Joining words may be left out of the acronym.
            let x = j, y = 0;
            const taken = flip ? usedA : usedB;
            while (x < L.tokens.length && y < t.length && !(taken & (1 << x))) {
              if (L.tokens[x]![0] === t[y]) y++;
              else if (y === 0 || !STOP.has(L.tokens[x]!)) break;
              x++;
            }
            if (y < t.length) continue;
            if (flip) take(j, x - j, i, 1, sim); else take(i, 1, j, x - j, sim);
            const text = L.tokens.slice(j, x).join(" ");
            pairs.push({ kind: KIND.acronym, i: flip ? -1 : i, j: flip ? i : -1, a: flip ? text : t, b: flip ? t : text, sim });
            break;
          }
        }
      }
    }
  }

  if (!usedA) return { score: 0, exact: false, reasons: ["No word in common"] };

  const covA = sumA / A.total, covB = sumB / B.total;
  const lo = Math.min(covA, covB), hi = Math.max(covA, covB);
  const conflict = legalConflict(A.legalForms, B.legalForms);
  let score = exact ? 1 : strong >= 2 ? 0.4 * hi + 0.6 * lo : 0.2 * hi + 0.8 * lo;
  let numbers = false, fathers = false;
  if (!exact) {
    // Shared generic words alone prove little, however large their share.
    if (usedA !== fullA || usedB !== fullB) score *= 0.4 + 0.6 * Math.min(1, evidence / 0.4);
    // Each name has a word the other lacks: more likely two parties than one short form.
    let restA = 0, restB = 0, digitA = false, digitB = false;
    for (let i = 0; i < na; i++) if (!(usedA & (1 << i))) { restA = Math.max(restA, A.weights[i]!); digitA ||= HAS_DIGIT.test(A.tokens[i]!); }
    for (let j = 0; j < nb; j++) if (!(usedB & (1 << j))) { restB = Math.max(restB, B.weights[j]!); digitB ||= HAS_DIGIT.test(B.tokens[j]!); }
    if (restA > W_STOP && restB > W_STOP) score *= 0.88;
    // Common words only, and still not all of them: "Bank of China" is not "Agricultural Bank of China".
    let telling = pairs.some((p) => p.kind === KIND.acronym);
    for (let i = 0; i < na && !telling; i++) telling = (usedA & (1 << i)) !== 0 && A.weights[i]! > W_COMMON;
    if (!telling && Math.max(restA, restB) > W_STOP) score *= 0.85;
    // "X" and "X Investment" are often two companies of one family.
    const adds = (p: PreparedName, used: number): boolean =>
      p.tokens.some((_, i) => !(used & (1 << i)) && p.weights[i] === W_GENERIC && !NEUTRAL.has(p.keys[i]!));
    if (adds(A, usedA) || adds(B, usedB)) score *= 0.93;
    numbers = digitA && digitB;
    if (numbers) score = Math.min(score * 0.8, 0.7);
    if (pairs.some((p) => p.kind === KIND.acronym)) score = Math.min(score, 0.75);
    if (pairs.some((p) => p.kind === KIND.synonym || p.kind === KIND.known || p.kind === KIND.korean)) held = true;
    if (pairs.some((p) => p.kind === KIND.consonants)) {
      if (consonantsProve(swapped ? B : A, swapped ? A : B, pairs, swapped)) score = Math.min(score, 0.88);
      else held = true;
    }
    // One telling word, and only its sound agrees: Bayer and Bajer are two companies.
    const telling1 = (p: PreparedName): boolean => p.weights.filter((x) => x > W_GENERIC).length === 1;
    if ((telling1(A) || telling1(B)) && pairs.some((p) => p.kind === KIND.spelling && p.i >= 0 && Math.max(A.weights[p.i]!, B.weights[p.j]!) > W_GENERIC && !sureSpelling(p.a, p.b))) held = true;
    fathers = A.patronymic !== null && B.patronymic !== null && otherFather(A.patronymic, B.patronymic);
    if (fathers) held = true;
    score = Math.min(score, held ? HELD : 0.99);
  }
  if (conflict) score -= 0.03;
  score = round(score);
  const limit = held ? { held } : {};
  if (score < 0.3) return { score, exact, reasons: ["Little in common beyond ordinary words"], ...limit };

  // Quoted as each side wrote them, the caller's word first.
  const wa = asWritten(A), wb = asWritten(B);
  const mine = swapped ? wb : wa;
  const reasons: string[] = [];
  if (exact) {
    const ordered = A.tokens.join(" ") === B.tokens.join(" ");
    reasons.push(!ordered ? "Same words in a different order" : A.original === B.original ? "Same name" : "Same name; only capitals, accents, alphabet, punctuation or legal form may differ");
  } else {
    const rare: string[] = [], plain: string[] = [];
    for (let i = 0; i < na; i++) {
      const j = B.tokens.indexOf(A.tokens[i]!);
      if (j >= 0 && A.weights[i]! > W_STOP) (A.weights[i]! > W_COMMON ? rare : plain).push(mine[swapped ? j : i]!);
    }
    if (rare.length) reasons.push(`Shared distinctive word: ${quote([...new Set(rare)])}`);
    if (plain.length) reasons.push(`Shared common word: ${quote([...new Set(plain)])}`);
  }
  const both = (p: Pairing): string => {
    const x = p.i >= 0 ? wa[p.i]! : p.a, y = p.j >= 0 ? wb[p.j]! : p.b;
    return swapped ? `"${y}" and "${x}"` : `"${x}" and "${y}"`;
  };
  const byConsonant = pairs.filter((p) => p.kind === KIND.consonants);
  if (byConsonant.length) {
    reasons.push(`Agree in consonants only: ${byConsonant.map(both).join(", ")}. Arabic script leaves out short vowels, so this is weaker evidence`);
  }
  for (const p of pairs) {
    if (p.kind === KIND.consonants) continue;
    reasons.push(`${both(p)} ${
      p.sim <= 0.5 ? "may be spellings of one word, or two names"
        : p.kind === KIND.spelling ? "are treated as spellings of one word"
        : p.kind === KIND.known ? "are often used for one name, which alone is not proof"
        : p.kind === KIND.korean ? "may be one Korean name in the spellings of North and South"
        : p.kind === KIND.letters ? "differ by a small spelling change"
        : p.kind === KIND.joined ? "differ mainly in spacing"
        : p.kind === KIND.initial ? "agree only as an initial"
        : p.kind === KIND.synonym ? "mean nearly the same"
        : p.kind === KIND.part ? "agree only in part: one is the beginning of the other"
        : "agree only as an acronym"}`);
  }
  if (!exact) {
    const only = [...wa.filter((_, i) => !(usedA & (1 << i)) && !STOP.has(A.tokens[i]!)), ...wb.filter((_, j) => !(usedB & (1 << j)) && !STOP.has(B.tokens[j]!))];
    if (only.length) reasons.push(`In only one of the two names: ${quote([...new Set(only)])}`);
    if (numbers) reasons.push("The numbers in the names differ");
    if (fathers) reasons.push(`Different patronymics, "${swapped ? B.patronymic : A.patronymic}" and "${swapped ? A.patronymic : B.patronymic}": these are children of different fathers`);
  }
  if (conflict) reasons.push(`Different legal forms: ${(swapped ? B : A).legalForms.join(", ")} and ${(swapped ? A : B).legalForms.join(", ")}`);
  if (A.mixed || B.mixed) reasons.push("The name mixes letters of two alphabets that look alike; it was read as it looks");
  return { score, exact, reasons, ...limit };
}

// ------------------------------------------------------------ helpers for the lookups

/** True for a word that joins or introduces a name ("bin", "al", "van", "the") and is no name itself. Expects a folded token. */
export const isParticle = (token: string): boolean => STOP.has(token);

/** True for a title or an office ("mr", "sheikh", "ayatollah", "president"). Expects a folded token. */
export const isTitle = (token: string): boolean => TITLES.has(tokenKey(token));

/** True when the text is nothing but legal forms and joining words: "Ltd", "A.Ş.", "Co., Ltd." It names nobody. */
export function isLegalFormOnly(text: string): boolean {
  const tokens = foldName(text).split(" ").filter(Boolean);
  let form = tokens.length > 1 && tokens.every((t) => STOP.has(t) || TURKISH_TRADE.has(t));
  for (let i = 0; i < tokens.length;) {
    let n = Math.min(LEGAL_MAX, tokens.length - i);
    while (n > 0 && !legalAt(tokens, i, i + n)) n--;
    if (n) form = true;
    else if (!STOP.has(tokens[i]!) && !TURKISH_TRADE.has(tokens[i]!)) return false;
    i += n || 1;
  }
  return form;
}

/** True when one word of the text mixes Latin letters with Cyrillic or Greek ones, as in "HAM\u0410S". */
export function hasMixedScripts(text: string): boolean {
  return /[^\x00-\x7f]/.test(text) && (text.normalize("NFKC").match(/[\p{L}\p{M}]+/gu) ?? []).some((w) => RE_LATIN.test(w) && (RE_CYR.test(w) || RE_GREEK.test(w)));
}

/** The one patronymic of a personal name of three or more words ("petrovich"), or null. */
export function patronymicOf(name: string | NormalizedName): string | null {
  const { tokens } = typeof name === "string" ? normalizeName(name) : name;
  const found = tokens.length >= 3 ? tokens.filter((t) => PATRONYMIC.test(t)) : [];
  return found.length === 1 ? found[0]! : null;
}

/**
 * True when both names have a patronymic and these are different names, not spellings of one: another father, so another person.
 * Ask it for every strong name of an entry, because the alias that fits best may leave the patronymic out.
 */
export function patronymicsDiffer(a: string | NormalizedName, b: string | NormalizedName): boolean {
  const x = patronymicOf(a), y = patronymicOf(b);
  return x !== null && y !== null && otherFather(x, y);
}

/** "V.V.Putin" with a space after the initials: "V.V. Putin". Other text is unchanged. */
export const spaceInitials = (text: string): string => text.replace(/(?<=(?<!\p{L})(?:\p{Lu}\.){1,3})(?=\p{Lu}\p{Ll})/gu, " ");
