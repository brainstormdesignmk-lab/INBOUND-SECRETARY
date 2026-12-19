# V1 continuation class-table training set

Generated: 2026-12-19

File: `training/class-table-training-set.jsonl` — **1532 examples**.

This is the DATA for the future V2 local router (Phase 3.5); it is not the model.
Every row carries: `text`, `state`, `slot_signature`, `verified_label`, `source`.
Sources: class_table=1125, verified_routing_example=55, verified_case_alias=346, operator_correction=6.

V2 DB note: V2 DB not found (/home/metropolis3/Documents/real-estate-atoms/secretaries/inbound_final/data/v2.db); verified_routing_example/verified_case_alias counts are 0.
Fallback routing source: tests/fixtures/turn-eval-reviewed.jsonl (operator-reviewed routes; V2 DB absent).
Fallback case-alias source: canonical rows of data/training/*-training.jsonl (verified class phrasings; V2 DB absent).

## Counts per source
| key | examples |
| --- | ---: |
| class_table | 1125 |
| verified_case_alias | 346 |
| verified_routing_example | 55 |
| operator_correction | 6 |

## Counts per split
| key | examples |
| --- | ---: |
| train | 1324 |
| eval | 208 |

## Counts per class
| key | examples |
| --- | ---: |
| property-match | 347 |
| list-sort | 333 |
| today-visit | 162 |
| place-stock | 160 |
| day-memory | 129 |
| sort-filter | 65 |
| presentation-batch | 61 |
| reviewed_route | 55 |
| bedroom-release | 51 |
| transfer-tax | 46 |
| arithmetic | 39 |
| two-anchor-place | 36 |
| mall-nearby | 30 |
| rent-discovery-ask | 18 |

## Counts per script
| key | examples |
| --- | ---: |
| Latin | 965 |
| Cyrillic | 567 |

## Counts per language
| key | examples |
| --- | ---: |
| Macedonian | 1116 |
| English | 374 |
| unknown | 42 |

## Counts per class × split
| key | examples |
| --- | ---: |
| property-match | 347 |
| list-sort | 333 |
| today-visit | 162 |
| place-stock | 160 |
| day-memory | 129 |
| sort-filter | 65 |
| presentation-batch | 61 |
| reviewed_route | 55 |
| bedroom-release | 51 |
| transfer-tax | 46 |
| arithmetic | 39 |
| two-anchor-place | 36 |
| mall-nearby | 30 |
| rent-discovery-ask | 18 |

## Split rule
Deterministic FNV-1a hash of `semantic_group` (class × structural form × bucket × canonical base variant;
operator corrections by class/form/label). All typo/script variants of one question share a group and stay in
one split, so there is no paraphrase leakage between train and eval. No random split.
