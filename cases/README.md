# Evaluation cases

Each case is a question, the answer the primary source gives, and the link that proves it. The type is `Case` in `src/types.ts`. The cases live in `data/<label>.json`, one array per file.

`data/` and `out/` are in `.gitignore`: evaluation material must not be public before review.

## Tools

| Command | What it does |
|---|---|
| `node cases/check.ts` | Validates every file. Errors would lose a row or break a rule; warnings need a look |
| `node cases/run.ts` | Asks our own code and compares. `--url <base url>` tests a running service instead |
| `node cases/export.ts` | Writes `out/<INTENT>.jsonl`. Refuses if the check has errors |
| `node cases/upload.ts` | Dry run: prints counts, sha256 and the message to sign. Makes no request |

All four take `--data <folder>`. All but `check` take `--out <folder>`.

## What the check covers

- Lengths after normalisation: prompt 16 to 16,000 characters; truth, chosen and rejected 8 to 32,000 each; one row up to 64 KiB.
- A warning when the prompt is over 400 characters or the truth over 700, because the judge reads no further.
- Ids are unique, kebab-case and start with the file name. Prompts are unique, and those 85% or more similar within an intent, across all files, are errors. The node does not publish how it measures this, so we take the highest of three measures (edit distance, letter triples, shared words). The pool can still judge a pair differently, and it also compares with questions from other contributors, which we cannot see.
- Truth, chosen and rejected all differ.
- Proof links are https. The check does not open them.
- Form: how often length, dates, digits, source words, openings, negations or advice alone tell `chosen` from `rejected`. The aim is at most 60%, so that a pair teaches the facts and not the form. The check warns above that, with one standard error allowed for chance.
- Two cases with the same intent and params.
- LEI check digits, list entry ids, parameters, dates.
- At least a third of the cases have the verdict `none`.

It cannot tell whether an answer is right. The expected answer comes from the primary source, never from running `src/`.

## How a run is judged

- **verdict** must be the expected one or in `also_ok`.
- **must_include**: the entry is among the first five candidates.
- **must_exclude**: the entry is not returned as a match. For sanctions that means any entry listed under the verdict `match`; for the registry it means the company chosen as the match.
- **active** must be equal. With an `also_ok` verdict, `null` is accepted too.
- **matched** (sanctions) must agree with the verdict.

A network error, a timeout, or HTTP 429, 502, 503 or 504 is **not run**. It is never a pass or a fail. Other HTTP errors are failures, because the network counts them as unanswered.

Registry cases start at least 5 seconds after the last one ended (`--gap <ms>`), because GLEIF allows about 60 requests a minute and one case can need several. A registry case that did not run is tried once more after 30 seconds. After three in a row, the rest of that intent is skipped and reported as not run.

`--intent` and `--id <text>` select cases. Results go to `out/results.json`. Exit code: 0 all passed, 1 some failed, 2 some did not run, or the command was wrong.

## Provenance

The texts were drafted by AI agents from public records, so every row says `source_kind: "llm"`, with the first proof link as `source_url`. Put the main proof first. The pool classes such rows as `unverified`, whatever link they carry. That is correct; do not change it to `human`.

## Uploading

Uploading changes the live pool and needs the owner's yes each time.

1. `node cases/check.ts`, then `node cases/export.ts`.
2. `node cases/upload.ts`, and read what it prints.
3. The owner runs `node cases/upload.ts --send` in a terminal. It asks for the private key without showing it, prints the address, and waits for the word `SEND`.

The key is never read from an argument, a file or the environment, and is not stored. Use a key that holds nothing of value. Each upload gets a new nonce, so the signed message differs from the one in the dry run in that line.

HTTP 200 means the file was read, not that the rows were admitted. Look them up afterwards at `/api/evalpool/submissions/mine?submitter=<address>&intent_id=<INTENT>`. An intent's questions are used only when at least three contributors have material in its pool.
