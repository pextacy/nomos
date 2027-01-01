# Reuse terms of the lists

Checked on 28 December 2026 on the publishers' own pages. This is a record of what those pages say, not legal advice.

| List | May we redistribute it? | Confirmed? |
|---|---|---|
| OFAC SDN | Yes under US copyright law, by our reading | In part: the statute is clear, but we found no reuse statement from OFAC |
| UN Security Council | **Not under the general UN website terms** | Terms read. Whether other terms cover the XML file could not be confirmed |
| EU financial sanctions | Yes, with the source named | Yes |

## Open point before anything is published
`lists/data/lists.json` holds a converted copy of the UN list. The UN website terms allow downloading and copying for "personal, non-commercial use, without any right to resell or redistribute them or to compile or create derivative works therefrom". Putting that file in a public repository, or in a build that others can download, goes beyond that wording. Showing UN entries in answers may do so too.

The owner should choose one:
- keep `lists/data/lists.json` out of the public repository and have each user run `node lists/build.ts`, which downloads from the publishers. This removes the public copy but does not settle the use of UN data in answers;
- ask the UN for permission or clarification;
- accept the risk knowingly.

## OFAC SDN (US Treasury)
- List: https://sanctionslist.ofac.treas.gov/Home/SdnList
- Copyright protection "is not available for any work of the United States Government": 17 U.S.C. § 105, https://www.law.cornell.edu/uscode/text/17/105 (Cornell's copy of the statute). The notes on that page say the rule is not intended to affect protection abroad.
- Not confirmed: we found no OFAC or Treasury page that states reuse terms for the list. The Treasury policies page we read has none: https://home.treasury.gov/subfooter/site-policies-and-notices
- OFAC says its web search tool "should not be utilized by automated systems that are configured to continually run searches through the tool" (FAQ 287, https://ofac.treasury.gov/faqs/topic/1636). We use the published file, not that tool.

## United Nations Security Council Consolidated List
- List: https://main.un.org/securitycouncil/en/content/un-sc-consolidated-list
- Terms of use: https://www.un.org/en/about-us/terms-of-use (quoted above). They add that "more specific restrictions" may apply to specific material, and that materials are provided "as is".
- Copyright page: https://www.un.org/en/about-us/copyright says "All rights reserved" and requires written permission except as the terms of use provide.
- Not confirmed: the list's own page on main.un.org returned an empty response to our request (HTTP 202), so we could not check it for separate terms. We found no open licence for the XML file.

## EU Consolidated Financial Sanctions List
- Dataset: https://data.europa.eu/data/datasets/consolidated-list-of-persons-groups-and-entities-subject-to-eu-financial-sanctions
- The dataset record gives the XML file we download ("Consolidated Financial Sanctions File 1.1") the licence "European Commission reuse notice" and the access right "public". Machine-readable record: https://data.europa.eu/api/hub/search/datasets/consolidated-list-of-persons-groups-and-entities-subject-to-eu-financial-sanctions
- That notice is Commission Decision 2011/833/EU: http://data.europa.eu/eli/dec/2011/833/oj . Article 4 allows reuse "for commercial or non-commercial purposes", without charge and without an individual application. Article 6 lets the Commission require that reusers name the source and do not distort the meaning, and lets it exclude its own liability.
- Article 4 also says the decision applies in full respect of the rules on personal data. The list names people, so data protection law still applies to anyone who reuses it.
- Attribution to use: "Source: European Commission, Consolidated Financial Sanctions List, <date>. Converted to another format by Nomos."

## What we change
`lists/build.ts` converts the files to one format. It keeps names, aliases, linked countries, birth years, programmes and listing dates, and leaves out addresses, document numbers and remarks. For the EU list it also chooses one main name, because the file marks none. The date and SHA-256 of each source file are in `lists/data/manifest.json`. Only the publishers' own lists are authoritative.
