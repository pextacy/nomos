/** The pages around the tool. What they say about numbers and limits is the same as in README.md; change both together. */
import { site, type Site } from "./site.ts";
import type { ListMeta } from "./types.ts";

const top = (title: string, text: string): string => `<div class="top"><h1>${title}</h1><p>${text}</p></div>`;
const main = (inner: string): string => `<main id="main" class="wrap doc">\n${inner}\n</main>`;
const out = (url: string, text: string): string => `<a href="${url}" target="_blank" rel="noopener noreferrer">${text}<span class="skip"> (opens in a new tab)</span></a>`;
/** One example: the name as written, the listed name, and the verdict with its score. */
const stage = (kind: "hold" | "review", written: string, listed: string, score: string, why = ""): string =>
  `<div class="stage"><div class="names"><p class="hand"><span class="skip">You write: </span><bdi>${written}</bdi></p><p><span class="skip">Listed name: </span><bdi>${listed}</bdi></p></div><p class="call"><b>${kind === "hold" ? "Match" : "Possible"}</b>Score ${score}${why && `<br>${why}`}</p></div>`;
const share = (value: number): string => `<td>${value.toFixed(1)}%</td>`;

// ------------------------------------------------------------------ how it works
const how = site("/how-it-works", "How Nomos works", "How Nomos compares names across alphabets, weighs the context and decides, with measured results.", main(`
${top("From a name to an answer", "No AI model decides here. Fixed rules compare the name with every listed name, and the answer says which rule applied.")}
<section aria-labelledby="names">
<h2 id="names">How names are compared</h2>
<ol class="steps">
<li><div class="say"><h3>Bring it to one alphabet</h3><p>Capitals and accents go. Cyrillic, Greek, Arabic, Persian and Georgian letters are written in Latin. Korean and Hebrew are compared by sound. A foreign letter inside a word is also read by its shape.</p></div>${stage("hold", "Роснефть", "ROSNEFT", "1")}</li>
<li><div class="say"><h3>Set the wrapping aside</h3><p>Legal forms such as Ltd, GmbH or A.Ş. and titles are set aside, and common abbreviations are written out. Words can come in any order.</p></div>${stage("hold", "<span class=\"aside\">ПАО</span> Сбербанк", "Sberbank", "1")}</li>
<li><div class="say"><h3>Compare word by word</h3><p>A rare word counts more than a common one, so sharing only “Trading” or a common first name is not a match. Small spelling differences are allowed.</p></div>${stage("hold", "Bank Me<mark>l</mark>i Iran", "BANK ME<mark>LL</mark>I IRAN", "0.973")}</li>
<li><div class="say"><h3>Weigh the context</h3><p>A country, birth year or type that disagrees lowers the score. It never hides a name that matches by itself.</p></div>${stage("review", "Bank Melli Iran, <mark>Canada</mark>", "BANK MELLI IRAN", "0.84", "Country differs")}</li>
<li><div class="say"><h3>Decide, and say why</h3><p>The score becomes one of three verdicts. Some rules hold a high score at “possible”, for example when only the consonants agree. Wallet addresses and ship numbers must be identical.</p></div>${stage("review", "سبيربنك", "Sb<span class=\"faint\">e</span>rb<span class=\"faint\">a</span>nk", "0.84", "Consonants only")}</li>
</ol>
</section>
<section aria-labelledby="score">
<h2 id="score">From a score to a verdict</h2>
<dl class="three">
<div><dt>None found</dt><dd>Below 0.72. No listed name is similar enough</dd></div>
<div><dt>Possible</dt><dd>From 0.72. Similar, but something differs</dd></div>
<div><dt>Match</dt><dd>From 0.85. Compare the details</dd></div>
</dl>
<p class="note">Text that cannot be compared has no score. It comes back as “not screened”, never as “none found”.</p>
</section>
<section aria-labelledby="company">
<h2 id="company">How a company is looked up</h2>
<p>Nomos asks the GLEIF register live, with at most four requests for each lookup.</p>
<div class="three">
<div><h3>By any of its names</h3><p>Legal, former and trading names count, and so do LEIs and register numbers.</p></div>
<div><h3>In the right country</h3><p>A company of the same name in another country is shown, but it is not a match.</p></div>
<div><h3>With its real status</h3><p>A lapsed LEI, a liquidation and a dissolution are reported as three different things.</p></div>
</div>
</section>
<section aria-labelledby="outcome">
<h2 id="outcome">Two lookups, one outcome</h2>
<p>A company check joins both lookups. It screens the name you wrote, the legal name on record and up to four former names.</p>
<dl class="three">
<div><dt>Hold</dt><dd>The name matches a listed name.</dd><dd><b>Do not pay, ship or sign yet.</b> Compare country, address and identifiers with the listed entry.</dd></div>
<div><dt>Review</dt><dd>The company is not found, not active, in liquidation or registered elsewhere, its LEI has lapsed, a name is similar to a listed one, or a source could not be used.</dd><dd><b>Follow the next steps in the answer.</b></dd></div>
<div><dt>No findings</dt><dd>On record, active, and no similar name on the three lists.</dd><dd><b>Ask who owns the company,</b> and check again before each larger payment.</dd></div>
</dl>
</section>
<section class="beside" aria-labelledby="measured"><div>
<h2 id="measured">Measured, including what got worse</h2>
<p>We change listed names the way people do in practice: typos, abbreviations, other alphabets, a sentence around the name. Then we mix in ordinary names and count what goes wrong.</p>
<p class="note">A “possible” counts as found and as an alarm. We chose the changes ourselves, so real questions will differ. The weakest kinds are two typos in one name, and Persian or Arabic spellings that the lists do not hold.</p>
</div><div>
<div class="sheet" tabindex="0" role="region" aria-label="Measured results"><table>
<caption>Fresh sample of 2,702 questions, 31 December 2026</caption>
<thead><tr><th scope="col">What went wrong</th><th scope="col">Before</th><th scope="col">Now</th></tr></thead>
<tbody>
<tr><th scope="row">Listed names that were missed</th>${share(29.3)}${share(2.7)}</tr>
<tr><th scope="row">Ordinary people that got an alarm</th>${share(5.0)}${share(4.4)}</tr>
<tr><th scope="row">Ordinary people inside a sentence that got an alarm</th>${share(0.8)}${share(4.2)}</tr>
</tbody></table></div>
<p class="note">The last line got worse because Nomos now reads names inside sentences, and finds more look-alikes there.</p>
</div></section>`));

// ------------------------------------------------------------------ sources
interface About { name: string; by: string; covers: string; not: string; search: [url: string, text: string] }
const ABOUT: Record<ListMeta["id"], About> = {
  OFAC_SDN: { name: "US OFAC SDN list", by: "US Department of the Treasury", covers: "People, companies, ships, aircraft and crypto wallets whose property is blocked", not: "OFAC’s other lists, and companies that listed parties own by 50 percent or more", search: ["https://sanctionssearch.ofac.treas.gov/", "OFAC sanctions search"] },
  UN_SC: { name: "UN Security Council list", by: "United Nations Security Council", covers: "People and groups under the measures of the Security Council", not: "Measures that single countries add on their own", search: ["https://main.un.org/securitycouncil/en/content/un-sc-consolidated-list", "UN list page"] },
  EU_FSF: { name: "EU financial sanctions list", by: "European Commission", covers: "People and organisations whose funds are frozen in the EU", not: "Sectoral measures, and companies that listed parties own or control", search: ["https://data.europa.eu/apps/eusanctionstracker/", "EU sanctions tracker"] },
};
const day = (iso: string): string => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const sources = (lists: ListMeta[]): Site => site("/sources", "Sources of Nomos", "The public register and the three sanctions lists that Nomos reads, with their dates and what they do not cover.", main(`
${top("Every answer has an address", "Nomos reads four public sources. Here is who publishes them, the date of our copy, and what each one leaves out.")}
<section class="origins" aria-label="The four sources">
<div class="origin"><h2>GLEIF register</h2><p>Asked live, ${out("https://www.gleif.org", "gleif.org")}</p>
<dl><dt>Published by</dt><dd>Global Legal Entity Identifier Foundation</dd><dt>Our copy</dt><dd>None. The register is asked for each question</dd><dt>Covers</dt><dd>Companies and other legal entities that hold an LEI, worldwide</dd><dt>Leaves out</dt><dd>Companies without an LEI, directors, shareholders and beneficial owners</dd><dt>Search it yourself</dt><dd>${out("https://search.gleif.org/", "GLEIF search")}</dd></dl></div>
${lists.map((l) => {
  const about = ABOUT[l.id];
  return `<div class="origin"><h2>${about.name}</h2><p>${l.entries.toLocaleString("en-GB")} entries, ${out(l.page, new URL(l.page).hostname.replace(/^www\./, ""))}</p>
<dl><dt>Published by</dt><dd>${about.by}</dd><dt>Date of the data</dt><dd>${day(l.data_date)}</dd><dt>Downloaded</dt><dd>${day(l.retrieved_at)}</dd><dt>Covers</dt><dd>${about.covers}</dd><dt>Leaves out</dt><dd>${about.not}</dd><dt>Search it yourself</dt><dd>${out(...about.search)}</dd></dl></div>`;
}).join("\n")}
</section>
<section aria-labelledby="taken">
<h2 id="taken">What an answer takes from each source</h2>
<div class="sheet" tabindex="0" role="region" aria-label="What an answer takes from each source"><table>
<thead><tr><th scope="col">Source</th><th scope="col">In the answer</th><th scope="col">How you can check it</th></tr></thead>
<tbody>
<tr><th scope="row">GLEIF register</th><td>Legal and former names, register number, LEI, address, date of incorporation, status, and events such as a merger or liquidation</td><td>A link to the record, and to the national register where we know it</td></tr>
<tr><th scope="row">Sanctions lists</th><td>Listed name and the alias that matched, type, countries, birth years, programme and listing date, as far as the list gives them</td><td>The entry number and a link to the publisher</td></tr>
</tbody></table></div>
</section>
<div class="two">
<section aria-labelledby="fresh">
<h2 id="fresh">How the lists stay current</h2>
<p>The lists do not update themselves. Whoever runs Nomos downloads them again. New data replaces the old only if it passes these checks:</p>
<ul class="plain">
<li>The file is complete, and every entry in it was read.</li>
<li>It is not older than the copy in use.</li>
<li>No more than a tenth of the entries have disappeared.</li>
</ul>
<p>If a list gets too old, the answer says so, and a company check without a match becomes “review”.</p>
<div class="acts"><a class="pill plain" href="/health">See the list status</a></div>
</section>
<section aria-labelledby="terms">
<h2 id="terms">What we change</h2>
<p>The lists are converted to one format.</p>
<ul class="plain">
<li><b>Kept:</b> names, aliases, countries, birth years, programmes, listing dates, ship numbers and wallet addresses.</li>
<li><b>Left out:</b> postal addresses, document numbers and remarks. Open the publisher’s entry to compare them.</li>
</ul>
<p>Only the publishers’ own lists are authoritative.</p>
<p class="note">EU data: European Commission, Consolidated Financial Sanctions List${lists.filter((l) => l.id === "EU_FSF").map((l) => `, ${day(l.data_date)}`).join("")}, converted to another format by Nomos.</p>
</section>
</div>`));

// ------------------------------------------------------------------ developers
const COPY = String.raw`
(function () {
  "use strict";
  document.querySelectorAll("[data-origin]").forEach(function (o) { o.textContent = location.origin; });
  /* Marks the section being read in the side navigation. */
  var links = Array.from(document.querySelectorAll(".toc a"));
  var heads = links.map(function (a) { return document.getElementById(a.hash.slice(1)); });
  function mark() {
    var now = 0;
    heads.forEach(function (h, i) { if (h.getBoundingClientRect().top < innerHeight * .35) now = i; });
    if (scrollY > 0 && innerHeight + scrollY >= document.documentElement.scrollHeight - 2) now = heads.length - 1;
    links.forEach(function (a, i) { if (i === now) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current"); });
  }
  if (links.length) { addEventListener("scroll", mark, { passive: true }); mark(); }
  if (!navigator.clipboard) return;
  document.querySelectorAll(".code-box").forEach(function (box) {
    var b = document.createElement("button");
    b.type = "button"; b.className = "copy"; b.textContent = "Copy";
    b.addEventListener("click", function () {
      navigator.clipboard.writeText(box.querySelector("pre").textContent).then(function () { b.textContent = "Copied"; }, function () { b.textContent = "Not copied"; })
        .then(function () { setTimeout(function () { b.textContent = "Copy"; }, 1800); });
    });
    box.append(b);
  });
})();
`;
const O = "<span data-origin>http://localhost:8787</span>";
/** Keys, texts and fixed values of an example answer. The text itself stays as it is. */
const paint = (json: string): string => json.replace(/"(?:\\.|[^"\\])*"(?=:)|"(?:\\.|[^"\\])*"|\b(?:true|false|null|\d+)\b/g, (t, at: number) => `<span class="${t[0] !== '"' ? "val" : json[at + t.length] === ":" ? "key" : "str"}">${t}</span>`);
const ask = (text: string): string => `<div class="code-box"><p>Request</p><pre class="shell" tabindex="0" role="region" aria-label="Request">${text}</pre></div>`;
const reply = (text: string, open = false): string => `<details class="sample"${open ? " open" : ""}><summary>Answer, shortened</summary><pre class="shell" tabindex="0" role="region" aria-label="Answer, shortened">${paint(text)}</pre></details>`;
const fields = (rows: [string, string][]): string => `<div class="sheet" tabindex="0" role="region" aria-label="Fields"><table><thead><tr><th scope="col">Field</th><th scope="col">What to send</th></tr></thead><tbody>${rows.map(([k, v]) => `<tr><th scope="row"><code>${k}</code></th><td>${v}</td></tr>`).join("")}</tbody></table></div>`;
const developers = site("/developers", "Nomos for developers", "The HTTP interface of Nomos: three lookups, their fields, verdicts and errors, with real requests.", main(`
${top("Three lookups, plain HTTP", "Send a GET with query parameters, or a POST with the same fields as JSON. No key. Calls from a browser on another site work too.")}
<div class="guide">
<nav class="toc" aria-label="On this page"><ul><li><a href="#check"><code>/check</code></a></li><li><a href="#registry"><code>/registry</code></a></li><li><a href="#sanctions"><code>/sanctions</code></a></li><li><a href="#several">Several names</a></li><li><a href="#verdicts">Verdicts</a></li><li><a href="#errors">Errors</a></li><li><a href="#sizes">Limits</a></li></ul></nav>
<div class="chapters">
<section class="route" aria-labelledby="check"><div>
<h2 id="check">/check</h2><p>Both questions about one business partner, with what to do next. It also screens up to four former names on record.</p>
${fields([["company", "Name, LEI or register number. Required"], ["country", "Name or ISO code. Recommended"], ["birth_year, type", "Optional details for the screening"]])}
<p><b>You get</b> an <code>outcome</code>, a <code>summary</code> in plain words, <code>next_steps</code>, and both full answers.</p>
</div><div>
${ask(`curl -G ${O}/check \\
  --data-urlencode "company=Nokia Oyj" \\
  -d country=Sweden`)}
${reply(`{
  "name": "Nokia Oyj",
  "outcome": "review",
  "summary": "Review \\"Nokia Oyj\\" before you go on. ...",
  "next_steps": [ "Ask the partner which company ..." ],
  "registry": { "verdict": "none", ... },
  "sanctions": { "verdict": "none", ... }
}`, true)}
</div></section>
<section class="route" aria-labelledby="registry"><div>
<h2 id="registry">/registry</h2><p>Is this company in the GLEIF register, in this country, and is it active? Allow 45 seconds, because GLEIF can be slow.</p>
${fields([["company", "Name, LEI or register number. Required"], ["jurisdiction", "Country or state, as a name or ISO code"]])}
<p><b>You get</b> the record, and also <code>registered_address</code>, <code>incorporated</code>, <code>previous_names</code>, <code>legal_events</code>, and <code>candidates</code> when the company is not settled.</p>
</div><div>
${ask(`curl -G ${O}/registry \\
  --data-urlencode "company=Nokia Oyj" \\
  -d jurisdiction=Finland`)}
${reply(`{
  "verdict": "match",
  "legal_name": "Nokia Oyj",
  "registration_id": "0112038-9",
  "active": true,
  "jurisdiction": "FI",
  "lei": "549300A0JPRWG1KI7U06",
  ...
}`, true)}
</div></section>
<section class="route" aria-labelledby="sanctions"><div>
<h2 id="sanctions">/sanctions</h2><p>Is this name on the OFAC SDN, UN or EU list? Send up to eight names at once, separated by semicolons or line breaks.</p>
${fields([["name", "Name, crypto wallet address or IMO ship number. Required"], ["country", "Name or ISO code"], ["birth_year", "For people"], ["type", "<code>person</code>, <code>entity</code>, <code>vessel</code>, <code>aircraft</code> or <code>other</code>"]])}
<p><b>You get</b> up to ten <code>matches</code>, each with its <code>score</code>, <code>reasons</code>, <code>programs</code> and a <code>source</code> link.</p>
</div><div>
${ask(`curl -G ${O}/sanctions \\
  --data-urlencode "name=Сбербанк"`)}
${reply(`{
  "name": "Сбербанк",
  "verdict": "match",
  "matched": true,
  "match_score": 1,
  "matches": [ {
    "list": "EU_FSF",
    "entry_id": "142064",
    "entry_name": "Sberbank",
    ...
  } ]
}`, true)}
</div></section>
<section class="route" aria-labelledby="several"><div>
<h2 id="several">Several names in one POST</h2><p>Send the fields as JSON to keep names out of addresses and their logs. Each name gets its own verdict in <code>results</code>, and the most serious one leads.</p>
<p>The same works in <code>GET</code>. In a shell, use <code>--data-urlencode</code>, because accents in a plain address are refused.</p>
</div><div>
${ask(`curl ${O}/sanctions \\
  -H "content-type: application/json" \\
  -d '{"name": "Bank Melli Iran; Blue Fjord Larkmoor"}'`)}
${reply(`{
  "verdict": "match",
  "results": [
    { "name": "Bank Melli Iran",
      "verdict": "match", ... },
    { "name": "Blue Fjord Larkmoor",
      "verdict": "none", ... }
  ],
  ...
}`)}
</div></section>
<section aria-labelledby="verdicts">
<h2 id="verdicts">Read the verdict</h2>
<div class="sheet" tabindex="0" role="region" aria-label="Verdicts"><table>
<thead><tr><th scope="col"><code>verdict</code></th><th scope="col"><code>/registry</code></th><th scope="col"><code>/sanctions</code></th></tr></thead>
<tbody>
<tr><th scope="row"><code>match</code></th><td><code>active</code> is true or false, or null when the record does not settle it, for example in a liquidation</td><td><code>matched</code> is true</td></tr>
<tr><th scope="row"><code>possible</code></th><td>Candidates are listed</td><td><code>matched</code> is null. Also when the text could not be screened; the summary says so</td></tr>
<tr><th scope="row"><code>none</code></th><td><code>active</code> is null. Not found never means “not active”</td><td><code>matched</code> is false</td></tr>
</tbody></table></div>
<p><code>/check</code> gives an <code>outcome</code> instead: <code>hold</code>, <code>review</code> or <code>no_findings</code>. Values that were not used are listed in <code>warnings</code>.</p>
</section>
<div class="two">
<section aria-labelledby="errors">
<h2 id="errors">When a request fails</h2>
<div class="sheet" tabindex="0" role="region" aria-label="Errors"><table>
<thead><tr><th scope="col">Status</th><th scope="col">Meaning</th><th scope="col">Try again?</th></tr></thead>
<tbody>
<tr><th scope="row">400, 404, 405, 413, 414</th><td>The request cannot be used; the message says why</td><td>No, correct it</td></tr>
<tr><th scope="row">500</th><td>A fault on our side</td><td>It will probably not help</td></tr>
<tr><th scope="row">502</th><td>GLEIF refused the question</td><td>No</td></tr>
<tr><th scope="row">503</th><td>GLEIF could not be reached, or too much work is waiting. It says nothing about the company</td><td>Yes, after <code>Retry-After</code></td></tr>
</tbody></table></div>
<p>“None found” is an answer, so it comes with status 200. <code>/check</code> still answers when GLEIF is down: <code>registry</code> is then null and the outcome is at least <code>review</code>. An error always has this form:</p>
<pre class="shell" tabindex="0" role="region" aria-label="Example of an error">${paint(`{ "error": {
  "code": "bad_request",
  "message": "name is required.",
  "param": "name",
  "retryable": false
} }`)}</pre>
</section>
<section aria-labelledby="sizes">
<h2 id="sizes">Limits of one request</h2>
<div class="sheet" tabindex="0" role="region" aria-label="Limits of one request"><table><tbody>
<tr><th scope="row">Name</th><td>300 characters, and up to eight names on <code>/sanctions</code></td></tr>
<tr><th scope="row">Country</th><td>100 characters. A longer one is not used, and <code>warnings</code> says so</td></tr>
<tr><th scope="row">Body or query</th><td>8 KB</td></tr>
<tr><th scope="row">Time</th><td>Allow 45 seconds when a company is looked up. GLEIF takes about 60 requests a minute, and one lookup needs up to four</td></tr>
<tr><th scope="row">Caching</th><td>None. Every answer is sent with <code>no-store</code></td></tr>
</tbody></table></div>
<div class="acts"><a class="pill" href="/openapi.json">Open the OpenAPI file</a><a class="pill plain" href="/health">See the list status</a></div>
</section>
</div>
</div></div>`), COPY);

// ------------------------------------------------------------------ limits
const faq = (...items: [string, string][]): string => `<div class="faq">${items.map(([q, a], i) => `<details${i === 0 ? " open" : ""}><summary>${q}</summary><p>${a.replace(/^(?:Yes|No|Not necessarily)\./, "<strong>$&</strong>")}</p></details>`).join("")}</div>`;
const limits = site("/limits", "Limits of Nomos", "What Nomos does not cover, and what happens to the names you enter.", main(`
${top("Where the check stops", "Nomos helps you ask better questions before you sign. It does not replace a compliance officer, a lawyer or the national register.")}
<div class="reach">
<div><h2>Checked</h2><ul><li>Names and aliases on three sanctions lists</li><li>Ships by IMO number, and wallet addresses on the OFAC list</li><li>Companies that hold an LEI, with status and events</li><li>Up to four former names of a company</li></ul></div>
<div><h2>Not checked</h2><ul><li>Who owns or controls a company</li><li>Directors, shareholders and who may sign</li><li>Lists of other countries</li><li>Companies without an LEI</li></ul></div>
</div>
<section aria-labelledby="yourself">
<h2 id="yourself">What to check yourself</h2>
<ol class="path four">
<li><h3>The owners</h3><p>Ask who owns or controls the partner, and screen those names here too. A company can be blocked because of its owners.</p></li>
<li><h3>The register extract</h3><p>Ask for a recent extract from the national register, and compare number, address and status.</p></li>
<li><h3>The signature</h3><p>Ask for proof that the person who signs may sign for the company.</p></li>
<li><h3>Other lists</h3><p>If the deal touches another country, search its list too, such as the ${out("https://www.gov.uk/government/publications/the-uk-sanctions-list", "UK")} or ${out("https://www.seco.admin.ch/seco/en/home/Aussenwirtschaftspolitik_Wirtschaftliche_Zusammenarbeit/Wirtschaftsbeziehungen/exportkontrollen-und-sanktionen/sanktionen-embargos.html", "Swiss")} list.</p></li>
</ol>
</section>
<div class="two">
<section class="qa" aria-labelledby="lists">
<h2 id="lists">About the sanctions lists</h2>
${faq(
  ["Can a listed name be missed?", "Yes. Nomos compares spellings, not meanings. If a list holds only the English translation of a Persian name, the Persian name can come back as “none”. Arabic and Persian also leave out vowels, so check the Latin or English name too."],
  ["Does “no similar name” mean the company is not sanctioned?", "No. A company owned or controlled by listed parties can be blocked without being listed, and Nomos does not check ownership. It also covers only three lists, not those of other countries."],
  ["Why do I see a similar name that is clearly someone else?", "Details that disagree lower a match to “possible” instead of hiding it. That gives more look-alikes, but you decide, not the software."],
  ["Which scripts cannot be screened?", "Names in Chinese and some other scripts are compared only with the few listed names in the same script. If none fits, the answer says that the name was not screened. It never says “none found” for text it could not read."],
  ["Can I screen a passport or register number?", "Not as a sanctions question, and the answer says so. The company check looks up the company behind a register number and screens its name. Ships are found by IMO number where the lists give one."],
  ["Can I check several names at once?", "Yes. Under “Person, ship or wallet”, separate up to eight names with semicolons. Each one gets its own verdict."],
  ["What if the match is a different person?", "Compare the country, birth year and programme, then open the publisher’s entry for the details that we leave out. If you still cannot tell, ask a compliance officer or a lawyer."],
)}
</section>
<section class="qa" aria-labelledby="register">
<h2 id="register">About the company register</h2>
${faq(
  ["A company is not found. Is it fake?", "Not necessarily. GLEIF lists only entities that hold an LEI, and many small companies have none. Ask the partner for the register number, and look in the national register."],
  ["Does “active” mean the company is healthy?", "No. It is the status in the GLEIF record. Liquidations that GLEIF records are shown, but others can be missing."],
  ["Can I see owners or directors?", "No. The register has no directors, shareholders or beneficial owners."],
  ["Why is a short name often “undecided”?", "Many companies share a single common word. Add the country or the register number to settle it."],
  ["The company exists, but in another country. Is that a match?", "No. Nomos shows it and keeps it apart. Ask the partner which company would sign, then check again with that country."],
  ["What does a lapsed LEI mean?", "Nobody has renewed the record, so address and status may be out of date. It does not mean that the company has closed."],
  ["How long does a lookup take?", "Usually a few seconds. GLEIF can be slow, so this site waits up to a minute before it gives up."],
)}
</section>
</div>
<section aria-labelledby="privacy">
<h2 id="privacy">What happens to the names you enter</h2>
<ol class="path">
<li><b>Your browser</b><h3>Kept out of the address</h3><p>This site sends your question in the body of the request, so it does not land in your browser history.</p></li>
<li><b>Nomos</b><h3>Not logged</h3><p>The service does not write the names you ask about to its logs.</p></li>
<li><b>GLEIF</b><h3>Shared with one register</h3><p>A company name goes to GLEIF to look it up. Sanctions are searched here, and nothing is sent on.</p></li>
</ol>
</section>`));

export const PAGES: Record<string, (lists: ListMeta[]) => Site> = {
  "/how-it-works": () => how,
  "/sources": sources,
  "/developers": () => developers,
  "/limits": () => limits,
};

export const notFound: Site = site("", "Page not found", "There is no such page.", main(`<div class="lost">${top("There is no page here", "The address may be mistyped. Start from the home page, or read how the interface works.")}
<div class="acts"><a class="pill" href="/">Go to the home page</a><a class="pill plain" href="/developers">Read the API guide</a></div></div>`));
