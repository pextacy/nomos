# Nomos: technical notes

## 1. Sources
| Data | Source | Notes |
|---|---|---|
| Legal entities | GLEIF API, `api.gleif.org` | Public, no key. Covers entities with an LEI only: say so in every "not found" |
| US list | OFAC SDN, published by the US Treasury | Download, keep the publication date |
| UN list | UN Security Council consolidated list | XML |
| EU list | EU consolidated financial sanctions list | Check the terms and the download route |

## 2. Structure
```
src/registry.ts    lookup by name, country, LEI
src/sanctions.ts   candidates with score and reasons
src/names.ts       folding, transliteration, tokens
src/known.ts       foreign names of well-known listed organisations
src/places.ts      country names in many languages
src/check.ts       both lookups for one business partner
src/handler.ts     routes, input, errors, load limit
src/page.ts        the home page at /; its parts are in src/home/
src/pages.ts       the other pages of the website
src/site.ts        header, footer and policy of all pages; the styles are in src/style/
src/fonts.ts       the typeface of the website, served from /fonts
src/openapi.ts     description of the interface
src/serve.ts       runs the handler on Node
src/types.ts       shared shapes
lists/build.ts     downloads and packs the lists with dates
bench/             misses and false alarms on a random sample
cases/             evaluation material
```

## 3. Matching names
Fold case and accents, drop legal forms (Ltd, GmbH, SA), sort tokens. Score by shared tokens weighted by rarity, plus edit distance for each token. Country and birth year, where given, lower or raise the score. Return the reasons with the score.

Three verdicts: `match`, `possible`, `none`. Text that cannot be compared is `possible` and "not screened", never `none`.

## 4. Evaluation material
Each case has the question, the expected answer, the link that proves it, and the date. At least a third are cases with the answer "none". Use companies and list entries that are public. Invent no facts about real people.

## 5. Joining the network
Take the intent names and schemas from the live list, not from old documents. The mission says `WEB_SEARCH` and `FACT_CHECK` replaced older names.
