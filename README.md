# Nomos

> Is this company real, and is it on a list? Answers with the source attached.

Before you sign with a company you ask two things: is it on record, and is it on a sanctions list? Nomos answers both in one call, with the source, the date and the next step. It is built for Telegraph Season II, Part 2 (Legal mission).

| Route | Question it answers | Telegraph intent |
|---|---|---|
| `/` | The website for people: ask, and see what each of the four sources says | |
| `/how-it-works`, `/sources`, `/developers`, `/limits` | Website pages: the method, the data, the API guide, the limits and privacy | |
| `/check` | Both questions for one business partner, with what to do next | |
| `/registry` | Is this company in the public GLEIF register, in this country, and is it active? | `CORPORATE_REGISTRY_LOOKUP_GENERAL` |
| `/sanctions` | Is this name on the US OFAC SDN, UN Security Council or EU financial sanctions list? | `SANCTIONS_SCREENING_MATCH_GENERAL` |
| `/openapi.json` | How does the interface look, field by field? | |

A name match is a candidate, not an identification. Nothing here is a clearance or legal advice.

**What is different about it.** It is built for the inputs on which simple screening goes silent: "San. ve Tic." for "Sanayi ve Ticaret", a Cyrillic letter inside HAMAS, a name inside a question, a wallet address with a missing character, a company in liquidation that its register still calls active. Text that it cannot read is reported as "not screened", never as "none found".

**Try it:** https://nomos-production-efbb2e75.up.railway.app  
**Demo, 2 minutes:** https://pextacy.github.io/nomos/

**Status on 1 January 2027:** hosted on Railway from the Dockerfile in this repository. Two miners are registered on Ethereum Sepolia and passed the node's validation (7980 with 5 of 5 questions, 7981 with 3 of 5), and 149 evaluation cases were uploaded to the Telegraph pool: [registration.md](evidence/registration.md). A real request through Telegraph MCP is in [mcp-request.md](evidence/mcp-request.md).

## Quick start

You need Node 22.18 or later. The service itself has no runtime dependencies. The packages are only for building the lists and for the checks.

```bash
npm install
npm run lists    # downloads the three lists (about 64 MB) and writes lists/data/
npm start        # open http://localhost:8787 in a browser, or set PORT
```

Skip `npm run lists` if `lists/data/lists.json` is already there. To check that the service is up and see the list dates:

```bash
curl http://localhost:8787/health
```

## API

All lookups accept `GET` with query parameters, or `POST` with the same fields as a JSON object, also from a browser on another site. `/openapi.json` lists every field.

| Route | Required | Optional |
|---|---|---|
| `/check` | `company` | `country`, `birth_year`, `type` |
| `/registry` | `company`: name, LEI or register number | `jurisdiction`: country or state, as a name or ISO code |
| `/sanctions` | `name`: a name, a crypto wallet address or an IMO number; up to eight, separated by semicolons or line breaks | `country`, `birth_year`, `type` (`person`, `entity`, `vessel`, `aircraft`, `other`) |

| `verdict` | `/registry` | `/sanctions` |
|---|---|---|
| `match` | `active` is `true` or `false`, or `null` when the record does not settle it, for example during a liquidation | `matched: true` |
| `possible` | Candidates are listed | `matched: null`. Also used when the text could not be screened; the summary says so |
| `none` | `active: null`. Not found never means "not active" | `matched: false` |

`/check` gives an `outcome`: `hold` (a listed name matches), `review` (something is open) or `no_findings`. It also screens up to four former names on record; a former name that matches a list, or a company with more than four former names, makes the outcome `review`.

Values that were not used are in `warnings`, so that a program can see them. With several names, `results` has one verdict for each.

| HTTP status | Meaning | Try again? |
|---|---|---|
| 200 | An answer. "None found" is an answer | |
| 400, 404, 405, 413, 414 | The request cannot be used; the message says why | No, correct it |
| 502 | GLEIF refused the question | No |
| 503 | GLEIF could not be reached, or too much work is waiting. It says nothing about the company | Yes, after `Retry-After` |

Errors look like `{"error": {"code", "message", "param", "retryable"}}`. Allow 45 seconds for a company lookup. In a shell, use `curl -G --data-urlencode`, because accents in a plain address are refused.

### Real output

Captured from this code on 1 January 2027. Fields are left out, but no value is changed.

**One partner, both questions, wrong country**

```bash
curl -G localhost:8787/check --data-urlencode "company=Nokia Oyj" -d country=Sweden
```

`outcome: review`

> Review "Nokia Oyj" before you go on. The GLEIF register has no company of this name in the country given, but it has Nokia Oyj in Finland. No similar name was found in the US OFAC (2026-12-18), UN (2027-01-01) and EU (2026-12-16) sanctions lists.

**A company in liquidation that its register still marks as active**

```bash
curl -G localhost:8787/registry -d company=213800XGDN3DR7G58F76 --data-urlencode "jurisdiction=United Arab Emirates"
```

`verdict: match`, `active: null`

> ARAMCO TRADING FUJAIRAH FZE (أرامكو للتجارة الفجيرة م م ح) is registered in the United Arab Emirates but is IN LIQUIDATION (effective date on record: 2024-12-02), according to the GLEIF register of legal entities. [...] Source: GLEIF, data of 2027-01-01.

**A listed name in another alphabet**

```bash
curl -G localhost:8787/sanctions --data-urlencode "name=Сбербанк"
```

`verdict: match`, `matched: true`, `match_score: 1`

> Match: "Сбербанк" matches a listed name, Sberbank (company or organisation, Russia), on the EU list (entry 142064, UKR) and US OFAC SDN list (entry 17018, UKRAINE-EO13662). Score 1. [...] Nothing similar on the UN list. A name match is a candidate, not proof of identity: compare the details with the entry.

**A listed name with a country that the list does not give**

```bash
curl -G localhost:8787/sanctions --data-urlencode "name=Bank Melli Iran" -d country=Canada
```

`verdict: possible`, `matched: null`, `match_score: 0.84`

> Possible match only, undecided: the closest listed name to "Bank Melli Iran" (Canada) is BANK MELLI IRAN [...] Country differs: Canada asked, Iran, France, Hong Kong and Iraq listed. [...]

**An invented name**

```bash
curl -G localhost:8787/sanctions --data-urlencode "name=Blue Fjord Larkmoor Logistics"
```

`verdict: none`, `matched: false`

> None found for "Blue Fjord Larkmoor Logistics": no listed name is similar enough. Lists checked: US OFAC SDN list (2026-12-18), UN list (2027-01-01), EU list (2026-12-16). Ownership was not checked: a company that listed parties own (OFAC 50 percent rule) or own or control (EU rules) can be blocked without being listed. Other lists and sectoral measures are not covered.

## Sources and dates

| Data | Publisher | Date of the data | Entries |
|---|---|---|---|
| Legal entities | [GLEIF](https://www.gleif.org), live API, no key | Given in each answer | Asked per request |
| OFAC SDN | [US Treasury](https://sanctionslist.ofac.treas.gov/Home/SdnList) | 18 Dec 2026 | 19,635 |
| UN consolidated list | [UN Security Council](https://main.un.org/securitycouncil/en/content/un-sc-consolidated-list) | 1 Jan 2027 | 1,008 |
| EU financial sanctions | [European Commission](https://data.europa.eu/data/datasets/consolidated-list-of-persons-groups-and-entities-subject-to-eu-financial-sanctions) | 16 Dec 2026 | 8,009 |

The three lists were downloaded on 1 January 2027. `lists/data/manifest.json` holds each file's date and SHA-256. The lists do not update themselves: run `npm run lists:refresh`, which shows what changed and keeps the old data if the new data fails a check, and redeploy. A list published more than 14 days ago counts as old unless our copy was downloaded within the last 2 days; after 45 days it always does. While a list is old, every answer says so and a company check without a match becomes "review".

## How names are matched

1. **Fold.** Case and accents are removed. Cyrillic, Greek, Arabic, Persian and Georgian letters are written in Latin. Korean and Hebrew are compared by sound. A letter of another alphabet inside a word is also read by its shape.
2. **Split.** Legal forms (Ltd, GmbH, OOO, A.Ş.) and titles are set aside, and common abbreviations are written out. Words can come in any order.
3. **Compare.** Rare words count more than common ones, so sharing only "Trading" or a common first name is not a match. Small spelling differences are allowed.
4. **Weigh the context.** A country, birth year or type that disagrees lowers the score. It never hides a name that matches by itself.
5. **Decide.** On the sanctions lists, 0.85 and above is `match` and 0.72 and above is `possible`. Some rules hold a high score at `possible`, for example agreement in consonants only. Wallet addresses and IMO numbers must be identical.

For companies, Nomos also compares former and trading names and register numbers. It keeps a record from another country apart, and treats a lapsed LEI, a liquidation and a dissolution as three different things. One lookup makes at most four requests to GLEIF.

## Measured

### Misses and false alarms

`npm run bench` changes listed names the way people do in practice (typos, abbreviations, other alphabets, a sentence around the name) and mixes in ordinary names that are not listed. No private case is in it.

| 2,702 questions in each sample, 31 December 2026 | First sample, before | First sample, now | Fresh sample, before | Fresh sample, now |
|---|---|---|---|---|
| Listed names that got `none` | 28.2% | 2.7% | 29.3% | **2.7%** |
| Ordinary people that got an alarm | 4.0% | 2.1% | 5.0% | **4.4%** |
| Ordinary people inside a sentence that got an alarm | 0.8% | 2.1% | 0.8% | **4.2%** |

The last row got worse: Nomos now reads names inside sentences, and so finds more look-alikes there too. The fresh sample is `npm run bench -- --seed 777`.

A `possible` counts as found, and as an alarm. The code was improved with the first sample in view, so the fresh one is the fairer figure. The changes to the names were our choice; real queries will differ. The weakest kinds are two typos in one name, and Persian or Arabic spellings that the lists do not hold.

### Our own cases

We wrote 149 cases from the primary sources, not from our own output. In 77 of them the right answer is "none".

| Intent | First run | Now | Not run |
|---|---|---|---|
| Company register | 65 of 74 | 74 of 74 | 0 |
| Sanctions | 67 of 75 | 75 of 75 | 0 |

Read this with care:
- We fixed the code after seeing which cases failed, so this does not measure accuracy on new questions.
- One expected answer was changed on 31 December: for a company in liquidation, `active` is now expected to be `null` instead of `true`, because Companies House gives its status as "Liquidation".
- The runs were local. They are not network scores.

The cases are not in this repository, because evaluation material must stay private until it is reviewed. `cases/README.md` describes the tools.

## Limits

**Company register**
- GLEIF lists only entities that hold an LEI. Many small companies have none, so "not found" does not mean "does not exist".
- It has no directors, shareholders, beneficial owners or registered agent.
- For very common words, not every record is compared. The summary says how many were.
- A name of one word is often `possible`, and so is a register number without a country.
- "Active" is the status in the GLEIF record. Liquidations that GLEIF records are shown, but others can be missing: Wirecard AG has none on record. When the LEI has lapsed, the first sentence says so.
- For some countries, such as Ireland, India and mainland China, we give no link to the national register.
- GLEIF allows about 60 requests a minute, which is about 15 lookups in the worst case.

**Sanctions**
- **A listed name can be missed.** For example, "شرکت ملی صنایع پتروشیمی", the Persian name of the National Petrochemical Company, gives `none`: the lists hold that entry under its English translation, and Nomos compares spellings, not meanings. A short table (`src/known.ts`) covers about twenty well-known organisations, such as the Revolutionary Guards and the National Iranian Oil Company, and an answer through it is at most `possible`. Arabic and Persian also leave out vowels, so check the Latin or English name too.
- A listed one-word company beside other words ("Rosneft Bakery Istanbul") can be `none`; the summary then points to the listed name. `/check` mentions it too, but does not turn it into `review` by itself, because many ordinary companies share a word such as "Elektronik".
- Details that disagree lower a match to `possible` instead of clearing it, so ordinary names that resemble a listed one come back as `possible` more often.
- Names in Chinese and some other scripts are compared only with the few listed names in the same script. If none fits, the answer is `possible` with `matched: null`, and says that the name was not screened.
- Companies that share one distinctive word with a listed company can come back as `possible`.
- Only three lists are covered. OFAC's non-SDN lists, EU sectoral measures, lists of other countries and companies owned by listed parties are not.
- Passport numbers, LEIs and company register numbers are not screened by `/sanctions`, and the answer says so. `/check` looks up the company behind the number and screens its name. Ships are found by IMO number where the lists give one.

**Service**
- The Docker image runs within 512 MB, but no free host has been tried. With a tenth of a processor it needs about a minute to start.
- All work runs on one thread. Beyond a short queue, requests get a 503 with `Retry-After`.
- The website was tried in Chrome at desktop, tablet and phone widths, not yet in Safari or Firefox, and not with a real screen reader.

## Terms of the lists

| List | Reuse |
|---|---|
| OFAC SDN | US government work, not under US copyright by our reading. We found no reuse statement from OFAC |
| UN | **Open point.** The UN website terms allow personal, non-commercial use, without redistribution or derivative works |
| EU | Reuse is allowed if the source is named |

EU data: European Commission, Consolidated Financial Sanctions List, 16 December 2026, converted to another format by Nomos. Details and links: [lists/TERMS.md](lists/TERMS.md). The lists name real people, so data protection law still applies to anyone who reuses them.

## What AI did

AI agents (Claude) drafted the code, the documents and the evaluation cases, under the direction of the owner. The expected answers were taken from the public registers and lists, and every case carries a link to its proof. The cases are marked `source_kind: "llm"` for the evaluation pool. No AI model runs inside the service: the matching is fixed rules.

## Layout

```
src/        the service: names, registry, sanctions, HTTP, website
            (src/fonts: Sofia Sans, SIL Open Font License 1.1)
lists/      list builder, dates, terms
cases/      tools for the evaluation material
deploy/     the two miner files and hosting notes
evidence/   a real request through Telegraph MCP, with its result and cost
bench/      misses and false alarms (npm run bench)
tests/      automated tests (npm test)
```

Test network only. The miner files are for Ethereum Sepolia.

The code is under the [MIT License](LICENSE). The lists and the font keep their own terms.
