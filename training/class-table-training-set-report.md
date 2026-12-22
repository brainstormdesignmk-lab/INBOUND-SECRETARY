# Class-table and verified-label local-router training set

Generated: 2026-12-22

File: `training/class-table-training-set.jsonl` — **11018 examples**.

Sources:
- `class_table` — generated class tables (structural form × lexicon variant × script × language × typo variant).
- `verified_routing_example` — `router_decisions` with `verification_status = 'verified'` joined to `routing_interactions`.
- `verified_case_alias` — verified case base aliases (`cases.status = 'verified'`, alias `alias_source`).
- `operator_correction` — `/curate` events and `training/operator-corrections.jsonl`.

Class tables: read 50 class-table typo files from data/.
Routing DB: read verified labels from /home/metropolis3/Documents/real-estate-atoms/secretaries/inbound_final/data/tui.db: verified=2, candidate=34, rejected=0.
Case base: DB /home/metropolis3/Documents/real-estate-atoms/secretaries/inbound_final/data/tui.db has no cases/case_aliases tables; verified case aliases=0.
Operator corrections: operator corrections: file=6, /curate DB=2, unique=8.
Candidate backlog (not in training): 34. Rejected decisions (audit/negatives, not in training): 0.
New classes present: yes (find-the-house, rent-not-fee, discovery-vs-helpful, site-listing, the-last-one, price-per-m2-list, region-filter).

## Counts per source
| key | examples |
| --- | ---: |
| class_table | 11008 |
| operator_correction | 8 |
| verified_routing_example | 2 |

## Counts per split
| key | examples |
| --- | ---: |
| train | 8717 |
| eval | 2301 |

## Counts per class
| key | examples |
| --- | ---: |
| fee-scaling | 770 |
| partial-description | 647 |
| answer-forms | 578 |
| partial-description search (second instance: studio in the same area, basement, cheap, the agency had it) | 476 |
| find-the-house | 443 |
| landmarks | 381 |
| set-markers | 380 |
| comparison | 357 |
| property-match | 326 |
| list-sort | 295 |
| sort-filter | 294 |
| fee lane state-based false positive (a non-fee message in a fee state must not get the fee pitch) | 289 |
| presentation-batch | 279 |
| price-per-m2-list | 272 |
| served-entity-deictic | 266 |
| rent-not-fee | 260 |
| region-filter | 218 |
| visit-lifecycle-recipients | 205 |
| discovery-vs-helpful | 203 |
| distance | 199 |
| set-reference-plus-place | 198 |
| two-anchor-place | 196 |
| bedroom-release | 192 |
| landmark-name | 188 |
| arithmetic-compound | 182 |
| site-listing | 170 |
| the-last-one | 167 |
| transfer-tax | 165 |
| landmark-protocol | 164 |
| discovery-change | 154 |
| new-building-visit | 152 |
| place-stock | 149 |
| today-visit | 135 |
| anchor-selection | 128 |
| area-criterion | 126 |
| mixed-anchor | 124 |
| arithmetic | 115 |
| typo-resolution | 112 |
| poi-wish-currency | 111 |
| day-memory | 110 |
| list-append | 107 |
| rent-discovery-ask | 94 |
| mall-nearby | 93 |
| comparison-list | 91 |
| gologanov | 87 |
| bare-numbers | 85 |
| slot-offer | 80 |
| fee-acceptance | 75 |
| route-lanes | 74 |
| visit-lifecycle | 52 |
| route_to_event | 4 |

## Counts per script
| key | examples |
| --- | ---: |
| Latin | 6589 |
| Cyrillic | 4429 |

## Counts per language
| key | examples |
| --- | ---: |
| Macedonian | 8538 |
| English | 2480 |

## Counts per label
| key | examples |
| --- | ---: |
| route_to_class:fee-scaling | 770 |
| route_to_class:partial-description | 647 |
| route_to_class:answer-forms | 578 |
| route_to_class:partial-description search (second instance: studio in the same area, basement, cheap, the agency had it) | 476 |
| route_to_class:find-the-house | 443 |
| route_to_class:landmarks | 381 |
| route_to_class:set-markers | 380 |
| route_to_class:comparison | 357 |
| route_to_class:property-match | 324 |
| route_to_class:list-sort | 294 |
| route_to_class:sort-filter | 294 |
| route_to_class:fee lane state-based false positive (a non-fee message in a fee state must not get the fee pitch) | 289 |
| route_to_class:presentation-batch | 279 |
| route_to_class:price-per-m2-list | 272 |
| route_to_class:served-entity-deictic | 266 |
| route_to_class:rent-not-fee | 260 |
| route_to_class:region-filter | 218 |
| route_to_class:visit-lifecycle-recipients | 205 |
| route_to_class:discovery-vs-helpful | 203 |
| route_to_class:distance | 199 |
| route_to_class:set-reference-plus-place | 198 |
| route_to_class:two-anchor-place | 196 |
| route_to_class:bedroom-release | 192 |
| route_to_class:landmark-name | 188 |
| route_to_class:arithmetic-compound | 182 |
| route_to_class:site-listing | 170 |
| route_to_class:the-last-one | 167 |
| route_to_class:transfer-tax | 165 |
| route_to_class:landmark-protocol | 164 |
| route_to_class:discovery-change | 154 |
| route_to_class:new-building-visit | 152 |
| route_to_class:place-stock | 148 |
| route_to_class:today-visit | 134 |
| route_to_class:anchor-selection | 128 |
| route_to_class:area-criterion | 126 |
| route_to_class:mixed-anchor | 124 |
| route_to_class:arithmetic | 115 |
| route_to_class:typo-resolution | 112 |
| route_to_class:poi-wish-currency | 111 |
| route_to_class:day-memory | 109 |
| route_to_class:list-append | 107 |
| route_to_class:rent-discovery-ask | 94 |
| route_to_class:mall-nearby | 93 |
| route_to_class:comparison-list | 91 |
| route_to_class:gologanov | 87 |
| route_to_class:bare-numbers | 85 |
| route_to_class:slot-offer | 80 |
| route_to_class:fee-acceptance | 75 |
| route_to_class:route-lanes | 74 |
| route_to_class:visit-lifecycle | 52 |
| route_to_event:STAY | 4 |
| route_to_case:day-memory:day_statement | 1 |
| route_to_case:list-sort:price_desc | 1 |
| route_to_case:place-stock:availability | 1 |
| route_to_case:property-match:info | 1 |
| route_to_case:property-match:previous_ref | 1 |
| route_to_case:today-visit:today_at_time | 1 |

## Split rule
Deterministic semantic-group split: distinct `semantic_group` values are scoped per class/source, sorted by FNV-1a hash, and about 15% (at least one when a class has two or more groups) go to eval. All script, language and typo variants of the same question — and all aliases of the same case — share one semantic group and stay in one split. No random row split.

Classes with only one semantic question group (rent-not-fee and site-listing in this build) stay train-only: splitting variants of the same question would leak that question across train/eval.
