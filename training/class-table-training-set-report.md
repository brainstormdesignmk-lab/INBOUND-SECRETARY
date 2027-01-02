# Class-table and verified-label local-router training set

Generated: 2027-01-01

File: `training/class-table-training-set.jsonl` — **48538 examples**.

Sources:
- `class_table` — generated class tables (structural form × lexicon variant × script × language × typo variant).
- `verified_routing_example` — `router_decisions` with `verification_status = 'verified'` joined to `routing_interactions`.
- `verified_case_alias` — verified case base aliases (`cases.status = 'verified'`, alias `alias_source`).
- `operator_correction` — `/curate` events and `training/operator-corrections.jsonl`.
- `enriched_exchange` — validated class-level examples from `LEARN_EXCHANGE` (same `route_to_class:<class>` namespace; candidates/non-active excluded).

Class tables: read 102 class-table typo files from data/.
Routing DB: read verified labels from /home/metropolis3/Documents/real-estate-atoms/secretaries/inbound_final/data/tui.db: verified=2, candidate=305, rejected=0.
Case base: DB /home/metropolis3/Documents/real-estate-atoms/secretaries/inbound_final/data/tui.db has no cases/case_aliases tables; verified case aliases=0.
Operator corrections: operator corrections: file=6, /curate DB=2, unique=8.
Enriched exchange: validated enriched examples=33 (candidate paraphrases excluded; non-active/rolled-back classes excluded).
Enriched rows marked for next classifier batch: 0.
Candidate backlog (not in training): 305. Rejected decisions (audit/negatives, not in training): 0.
New classes present: yes (find-the-house, rent-not-fee, discovery-vs-helpful, site-listing, the-last-one, price-per-m2-list, region-filter, platz-area, dbe-told-you, place-ring-house, which-neighborhood, neighborhood-search, more-expensive, terminal-echo, sold-or-withdrawn, named-entity, offered-follow-up, find-the-property-helpful, prices-not-set-by-agency, interrupted-serve, specific-property-info, fee-resistance, availability-followup, single-property-visit-ask, fee-per-property-question, list-by-square-meters, visit-protocol-for-the-set, one-more-to-serve, the-next-two-when-there-is-one, sale-rent-mismatch-correction, discovery-answer-understanding, property-type-filter, location-for-the-set, landmark-priority, multiple-questions-all-answered, fee-nag-deterministic, fee-surprise, fee-nag-not-caught, owner-price-change, owner-availability-not-caught, owner-term-confirmation, see-you-there-deterministic, discovered-facts-memory, served-set-property-query, served-set-availability, provision-ask-answer, two-properties-visit, visit-calendar-term, price-change-nag, visit-protocol-for-the-chosen-two, visit-for-the-chosen-set, owner-answer-understanding, owner-availability-and-time, owner-contact-source, owner-qa, agency-identity, time-not-available-client-chooses, booking-without-confirmation).

## Counts per source
| key | examples |
| --- | ---: |
| class_table | 48510 |
| enriched_exchange | 18 |
| operator_correction | 8 |
| verified_routing_example | 2 |

## Counts per split
| key | examples |
| --- | ---: |
| train | 38156 |
| eval | 10382 |

## Counts per class
| key | examples |
| --- | ---: |
| owner-availability-not-caught | 2055 |
| owner-price-change | 1819 |
| owner-contact-source | 1435 |
| fee-nag-not-caught | 1417 |
| owner-qa | 1404 |
| landmark-protocol | 1246 |
| fee-nag-deterministic | 1122 |
| owner-answer-understanding | 1073 |
| price-change-nag | 1011 |
| owner-term-confirmation | 912 |
| fee-scaling | 874 |
| fee-resistance | 852 |
| availability-followup | 833 |
| list-by-square-meters | 818 |
| sold-or-withdrawn | 798 |
| partial-description | 787 |
| discovered-facts-memory | 740 |
| answer-forms | 702 |
| interrupted-serve | 686 |
| served-set-availability | 664 |
| owner-availability-and-time | 663 |
| unavailable-followup | 656 |
| discovery-answer-understanding | 637 |
| find-the-house | 604 |
| sale-rent-mismatch-correction | 604 |
| find-the-property-helpful | 603 |
| time-not-available-client-chooses | 577 |
| provision-ask-answer | 563 |
| single-property-visit-ask | 559 |
| landmarks | 515 |
| comparison | 505 |
| property-match | 498 |
| booking-without-confirmation | 494 |
| named-entity | 493 |
| set-markers | 487 |
| two-properties-visit | 482 |
| partial-description search (second instance: studio in the same area, basement, cheap, the agency had it) | 476 |
| fee-surprise | 470 |
| property-type-filter | 457 |
| see-you-there-deterministic | 455 |
| specific-property-info | 440 |
| offered-follow-up | 439 |
| list-sort | 421 |
| visit-protocol-for-the-chosen-two | 421 |
| sort-filter | 407 |
| presentation-batch | 395 |
| served-set-property-query | 393 |
| price-per-m2-list | 383 |
| rent-not-fee | 382 |
| two-anchor-place | 368 |
| discovery-vs-helpful | 360 |
| more-expensive | 360 |
| distance | 333 |
| served-entity-deictic | 332 |
| which-neighborhood | 330 |
| landmark-name | 328 |
| bedroom-release | 325 |
| region-filter | 322 |
| fee-per-property-question | 314 |
| place-ring-house | 312 |
| site-listing | 310 |
| arithmetic-compound | 305 |
| discovery-change | 305 |
| visit-for-the-chosen-set | 303 |
| visit-calendar-term | 301 |
| fee lane state-based false positive (a non-fee message in a fee state must not get the fee pitch) | 289 |
| new-building-visit | 286 |
| set-reference-plus-place | 274 |
| transfer-tax | 273 |
| platz-area | 271 |
| dbe-told-you | 265 |
| place-stock | 255 |
| neighborhood-search | 253 |
| rent-discovery-ask | 250 |
| day-memory | 248 |
| location-for-the-set | 248 |
| agency-identity | 246 |
| one-more-to-serve | 246 |
| typo-resolution | 237 |
| the-last-one | 235 |
| the-next-two-when-there-is-one | 231 |
| today-visit | 225 |
| mall-nearby | 207 |
| visit-lifecycle-recipients | 205 |
| multiple-questions-all-answered | 204 |
| prices-not-set-by-agency | 204 |
| terminal-echo | 202 |
| anchor-selection | 200 |
| poi-wish-currency | 197 |
| area-criterion | 188 |
| route-lanes | 188 |
| landmark-priority | 186 |
| list-append | 185 |
| comparison-list | 183 |
| arithmetic | 170 |
| mixed-anchor | 165 |
| visit-protocol-for-the-set | 136 |
| gologanov | 120 |
| bare-numbers | 104 |
| slot-offer | 80 |
| fee-acceptance | 77 |
| visit-lifecycle | 52 |
| route_to_event | 4 |
| agency-concept-approval | 2 |
| conversation-close | 2 |
| fee-explanation | 2 |
| fee-hesitation | 2 |
| fee-practice-disapproval | 2 |
| property-interest | 2 |
| abstain_unresolved | 1 |
| commission-resistance | 1 |

## Counts per script
| key | examples |
| --- | ---: |
| Latin | 28901 |
| Cyrillic | 19631 |
| unknown | 6 |

## Counts per language
| key | examples |
| --- | ---: |
| Macedonian | 37616 |
| English | 10916 |
| unknown | 6 |

## Counts per label
| key | examples |
| --- | ---: |
| route_to_class:owner-availability-not-caught | 2055 |
| route_to_class:owner-price-change | 1819 |
| route_to_class:owner-contact-source | 1435 |
| route_to_class:fee-nag-not-caught | 1417 |
| route_to_class:owner-qa | 1404 |
| route_to_class:landmark-protocol | 1246 |
| route_to_class:fee-nag-deterministic | 1122 |
| route_to_class:owner-answer-understanding | 1073 |
| route_to_class:price-change-nag | 1011 |
| route_to_class:owner-term-confirmation | 912 |
| route_to_class:fee-scaling | 874 |
| route_to_class:fee-resistance | 852 |
| route_to_class:availability-followup | 833 |
| route_to_class:list-by-square-meters | 818 |
| route_to_class:sold-or-withdrawn | 798 |
| route_to_class:partial-description | 787 |
| route_to_class:discovered-facts-memory | 740 |
| route_to_class:answer-forms | 702 |
| route_to_class:interrupted-serve | 686 |
| route_to_class:served-set-availability | 664 |
| route_to_class:owner-availability-and-time | 663 |
| route_to_class:unavailable-followup | 656 |
| route_to_class:discovery-answer-understanding | 637 |
| route_to_class:find-the-house | 604 |
| route_to_class:sale-rent-mismatch-correction | 604 |
| route_to_class:find-the-property-helpful | 603 |
| route_to_class:time-not-available-client-chooses | 577 |
| route_to_class:provision-ask-answer | 563 |
| route_to_class:single-property-visit-ask | 559 |
| route_to_class:landmarks | 515 |
| route_to_class:comparison | 505 |
| route_to_class:property-match | 496 |
| route_to_class:booking-without-confirmation | 494 |
| route_to_class:named-entity | 493 |
| route_to_class:set-markers | 487 |
| route_to_class:two-properties-visit | 482 |
| route_to_class:partial-description search (second instance: studio in the same area, basement, cheap, the agency had it) | 476 |
| route_to_class:fee-surprise | 470 |
| route_to_class:property-type-filter | 457 |
| route_to_class:see-you-there-deterministic | 455 |
| route_to_class:specific-property-info | 440 |
| route_to_class:offered-follow-up | 439 |
| route_to_class:visit-protocol-for-the-chosen-two | 421 |
| route_to_class:list-sort | 420 |
| route_to_class:sort-filter | 407 |
| route_to_class:presentation-batch | 395 |
| route_to_class:served-set-property-query | 393 |
| route_to_class:price-per-m2-list | 383 |
| route_to_class:rent-not-fee | 382 |
| route_to_class:two-anchor-place | 368 |
| route_to_class:discovery-vs-helpful | 360 |
| route_to_class:more-expensive | 360 |
| route_to_class:distance | 333 |
| route_to_class:served-entity-deictic | 332 |
| route_to_class:which-neighborhood | 330 |
| route_to_class:landmark-name | 328 |
| route_to_class:bedroom-release | 325 |
| route_to_class:region-filter | 322 |
| route_to_class:fee-per-property-question | 314 |
| route_to_class:place-ring-house | 312 |
| route_to_class:site-listing | 310 |
| route_to_class:arithmetic-compound | 305 |
| route_to_class:discovery-change | 305 |
| route_to_class:visit-for-the-chosen-set | 303 |
| route_to_class:visit-calendar-term | 301 |
| route_to_class:fee lane state-based false positive (a non-fee message in a fee state must not get the fee pitch) | 289 |
| route_to_class:new-building-visit | 286 |
| route_to_class:set-reference-plus-place | 274 |
| route_to_class:transfer-tax | 273 |
| route_to_class:platz-area | 271 |
| route_to_class:dbe-told-you | 265 |
| route_to_class:place-stock | 254 |
| route_to_class:neighborhood-search | 253 |
| route_to_class:rent-discovery-ask | 250 |
| route_to_class:location-for-the-set | 248 |
| route_to_class:day-memory | 247 |
| route_to_class:agency-identity | 246 |
| route_to_class:one-more-to-serve | 246 |
| route_to_class:typo-resolution | 237 |
| route_to_class:the-last-one | 235 |
| route_to_class:the-next-two-when-there-is-one | 231 |
| route_to_class:today-visit | 224 |
| route_to_class:mall-nearby | 207 |
| route_to_class:visit-lifecycle-recipients | 205 |
| route_to_class:multiple-questions-all-answered | 204 |
| route_to_class:prices-not-set-by-agency | 204 |
| route_to_class:terminal-echo | 202 |
| route_to_class:anchor-selection | 200 |
| route_to_class:poi-wish-currency | 197 |
| route_to_class:area-criterion | 188 |
| route_to_class:route-lanes | 188 |
| route_to_class:landmark-priority | 186 |
| route_to_class:list-append | 185 |
| route_to_class:comparison-list | 183 |
| route_to_class:arithmetic | 170 |
| route_to_class:mixed-anchor | 165 |
| route_to_class:visit-protocol-for-the-set | 136 |
| route_to_class:gologanov | 120 |
| route_to_class:bare-numbers | 104 |
| route_to_class:slot-offer | 80 |
| route_to_class:fee-acceptance | 77 |
| route_to_class:visit-lifecycle | 52 |
| route_to_event:STAY | 4 |
| route_to_class:agency-concept-approval | 2 |
| route_to_class:conversation-close | 2 |
| route_to_class:fee-explanation | 2 |
| route_to_class:fee-hesitation | 2 |
| route_to_class:fee-practice-disapproval | 2 |
| route_to_class:property-interest | 2 |
| abstain_unresolved | 1 |
| route_to_case:day-memory:day_statement | 1 |
| route_to_case:list-sort:price_desc | 1 |
| route_to_case:place-stock:availability | 1 |
| route_to_case:property-match:info | 1 |
| route_to_case:property-match:previous_ref | 1 |
| route_to_case:today-visit:today_at_time | 1 |
| route_to_class:commission-resistance | 1 |

## Split rule
Deterministic semantic-group split: distinct `semantic_group` values are scoped per class/source, sorted by FNV-1a hash, and about 15% (at least one when a class has two or more groups) go to eval. All script, language and typo variants of the same question — and all aliases of the same case — share one semantic group and stay in one split. No random row split.

Semantic groups: 356. Groups in both splits: 0.

Classes with no eval rows (only one semantic question group in this build): abstain_unresolved, agency-identity, availability-followup, commission-resistance, dbe-told-you, fee-nag-deterministic, fee-per-property-question, fee-surprise, find-the-property-helpful, interrupted-serve, landmark-priority, list-by-square-meters, location-for-the-set, more-expensive, multiple-questions-all-answered, neighborhood-search, offered-follow-up, one-more-to-serve, owner-term-confirmation, place-ring-house, platz-area, price-change-nag, price-per-m2-list, prices-not-set-by-agency, provision-ask-answer, region-filter, rent-not-fee, see-you-there-deterministic, served-set-availability, served-set-property-query, site-listing, specific-property-info, terminal-echo, the-last-one, visit-calendar-term, visit-for-the-chosen-set, visit-protocol-for-the-chosen-two, visit-protocol-for-the-set, which-neighborhood. They stay train-only: splitting variants of the same question would leak that question across train/eval.

## Train/eval split by semantic question group

| class | semantic_group | split | rows |
| --- | --- | --- | ---: |
| abstain_unresolved | enriched:fee-resistance:context_negative:ма немој молим те | train | 1 |
| agency-concept-approval | enriched:agency-concept-approval:original:интересен ви е концептов за работа | eval | 1 |
| agency-concept-approval | enriched:fee-resistance:confusion:вашиот пристап за работа е одличен | train | 1 |
| agency-identity | agency-identity:identity-ask | train | 246 |
| anchor-selection | anchor-selection:client_street_anchor | train | 40 |
| anchor-selection | anchor-selection:house_number_point | train | 40 |
| anchor-selection | anchor-selection:primary_distance | train | 69 |
| anchor-selection | anchor-selection:secondary_reference | eval | 51 |
| answer-forms | answer-forms:addition | eval | 95 |
| answer-forms | answer-forms:affirmative | train | 145 |
| answer-forms | answer-forms:contact_owner_ask | train | 114 |
| answer-forms | answer-forms:correction | train | 64 |
| answer-forms | answer-forms:negative | train | 92 |
| answer-forms | answer-forms:promised_answer | train | 113 |
| answer-forms | answer-forms:unrelated | train | 79 |
| area-criterion | area-criterion:area_criterion | eval | 134 |
| area-criterion | area-criterion:landmark_anchor | train | 54 |
| arithmetic | arithmetic:divide | eval | 15 |
| arithmetic | arithmetic:half_of | train | 52 |
| arithmetic | arithmetic:multiply | train | 17 |
| arithmetic | arithmetic:percent_add | train | 11 |
| arithmetic | arithmetic:percent_of | train | 64 |
| arithmetic | arithmetic:percent_sub | train | 11 |
| arithmetic-compound | arithmetic-compound:sum_and_divide | eval | 44 |
| arithmetic-compound | arithmetic-compound:sum_and_multiply | train | 64 |
| arithmetic-compound | arithmetic-compound:sum_and_percent | train | 95 |
| arithmetic-compound | arithmetic-compound:sum_and_root | train | 43 |
| arithmetic-compound | arithmetic-compound:sum_and_subtract | train | 59 |
| availability-followup | availability-followup:availability-consent | train | 833 |
| bare-numbers | bare-numbers:bare_other | train | 38 |
| bare-numbers | bare-numbers:visit_time_bare | eval | 66 |
| bedroom-release | bedroom-release:flat_bedrooms_ask | train | 73 |
| bedroom-release | bedroom-release:house_bedrooms_ask | eval | 80 |
| bedroom-release | bedroom-release:release_clear | train | 107 |
| bedroom-release | bedroom-release:release_uncertain | train | 65 |
| booking-without-confirmation | booking-without-confirmation:client-route-confirmation | eval | 150 |
| booking-without-confirmation | booking-without-confirmation:off-hour-owner-counter | train | 344 |
| commission-resistance | enriched:agency-concept-approval:confusion:не сакам провизија | train | 1 |
| comparison | comparison:comparison_command | train | 117 |
| comparison | comparison:list_ask | train | 93 |
| comparison | comparison:set_2 | eval | 98 |
| comparison | comparison:set_3 | train | 120 |
| comparison | comparison:set_4 | train | 77 |
| comparison-list | comparison-list:list_reference | train | 71 |
| comparison-list | comparison-list:list_request | eval | 112 |
| conversation-close | enriched:agency-concept-approval:confusion:не фала, цао | eval | 1 |
| conversation-close | enriched:agency-concept-approval:confusion:не фала, чао | train | 1 |
| day-memory | day-memory:clock_followup | eval | 68 |
| day-memory | day-memory:day_statement | train | 45 |
| day-memory | day-memory:owner_day_only | train | 18 |
| day-memory | day-memory:route_clock_followup | train | 116 |
| day-memory | operator:day-memory:day_statement:денес | train | 1 |
| dbe-told-you | dbe-told-you:two-bedrooms-told-you | train | 265 |
| discovered-facts-memory | discovered-facts-memory:bedrooms-rent-memory | train | 380 |
| discovered-facts-memory | discovered-facts-memory:region-type-wish | eval | 360 |
| discovery-answer-understanding | discovery-answer-understanding:bedrooms-answer | train | 245 |
| discovery-answer-understanding | discovery-answer-understanding:combined-bedrooms-rent | eval | 289 |
| discovery-answer-understanding | discovery-answer-understanding:rent-answer | train | 103 |
| discovery-change | discovery-change:offer_type_location | eval | 36 |
| discovery-change | discovery-change:ponudi_type_location | train | 118 |
| discovery-change | discovery-change:sakam_type_location | train | 119 |
| discovery-change | discovery-change:want_type_location | train | 32 |
| discovery-vs-helpful | discovery-vs-helpful:general-search | eval | 168 |
| discovery-vs-helpful | discovery-vs-helpful:specific-property-ref | train | 192 |
| distance | distance:anchor_distance | train | 87 |
| distance | distance:deictic_distance | train | 86 |
| distance | distance:distance_question | eval | 56 |
| distance | distance:which_distance | train | 104 |
| fee lane state-based false positive (a non-fee message in a fee state must not get the fee pitch) | fee lane state-based false positive (a non-fee message in a fee state must not get the fee pitch):condition | train | 28 |
| fee lane state-based false positive (a non-fee message in a fee state must not get the fee pitch) | fee lane state-based false positive (a non-fee message in a fee state must not get the fee pitch):details | train | 42 |
| fee lane state-based false positive (a non-fee message in a fee state must not get the fee pitch) | fee lane state-based false positive (a non-fee message in a fee state must not get the fee pitch):english_more | train | 8 |
| fee lane state-based false positive (a non-fee message in a fee state must not get the fee pitch) | fee lane state-based false positive (a non-fee message in a fee state must not get the fee pitch):floor | train | 28 |
| fee lane state-based false positive (a non-fee message in a fee state must not get the fee pitch) | fee lane state-based false positive (a non-fee message in a fee state must not get the fee pitch):give_more | train | 14 |
| fee lane state-based false positive (a non-fee message in a fee state must not get the fee pitch) | fee lane state-based false positive (a non-fee message in a fee state must not get the fee pitch):location | train | 28 |
| fee lane state-based false positive (a non-fee message in a fee state must not get the fee pitch) | fee lane state-based false positive (a non-fee message in a fee state must not get the fee pitch):more_info | train | 63 |
| fee lane state-based false positive (a non-fee message in a fee state must not get the fee pitch) | fee lane state-based false positive (a non-fee message in a fee state must not get the fee pitch):photos | eval | 28 |
| fee lane state-based false positive (a non-fee message in a fee state must not get the fee pitch) | fee lane state-based false positive (a non-fee message in a fee state must not get the fee pitch):show_more | eval | 22 |
| fee lane state-based false positive (a non-fee message in a fee state must not get the fee pitch) | fee lane state-based false positive (a non-fee message in a fee state must not get the fee pitch):what_else | train | 28 |
| fee-acceptance | enriched:agency-concept-approval:confusion:да, се согласувам со условите | eval | 1 |
| fee-acceptance | enriched:agency-concept-approval:confusion:добро, се согласувам со условите | train | 1 |
| fee-acceptance | fee-acceptance:acceptance_bare | train | 11 |
| fee-acceptance | fee-acceptance:acceptance_plus_booking | eval | 23 |
| fee-acceptance | fee-acceptance:booking_requests | train | 31 |
| fee-acceptance | fee-acceptance:eb_sets | train | 10 |
| fee-explanation | enriched:agency-concept-approval:confusion:500 за што | eval | 1 |
| fee-explanation | enriched:agency-concept-approval:confusion:колку е за посета? | train | 1 |
| fee-hesitation | enriched:agency-concept-approval:confusion:незнам | train | 1 |
| fee-hesitation | enriched:agency-concept-approval:confusion:се мислам | eval | 1 |
| fee-nag-deterministic | fee-nag-deterministic:fee-nag | train | 1122 |
| fee-nag-not-caught | fee-nag-not-caught:fee-complaint | train | 1022 |
| fee-nag-not-caught | fee-nag-not-caught:hedged-yes-nag | eval | 395 |
| fee-per-property-question | fee-per-property-question:per-property-arithmetic | train | 314 |
| fee-practice-disapproval | enriched:agency-concept-approval:confusion:не ми се допаѓа ваков принцип на работа | train | 1 |
| fee-practice-disapproval | enriched:agency-concept-approval:confusion:не ми се допаѓа вашиот пристап | eval | 1 |
| fee-resistance | enriched:agency-concept-approval:confusion:не сакам да плаќам за посета | eval | 1 |
| fee-resistance | enriched:fee-resistance:original:ма немој молим те | train | 1 |
| fee-resistance | fee-resistance:viewing-fee-objection | train | 850 |
| fee-scaling | fee-scaling:each_flat | train | 106 |
| fee-scaling | fee-scaling:for_n_flats_how_much | train | 89 |
| fee-scaling | fee-scaling:for_the_visit | eval | 62 |
| fee-scaling | fee-scaling:how_much_for_n_flats | eval | 103 |
| fee-scaling | fee-scaling:if_i_look_at_n_flats | train | 105 |
| fee-scaling | fee-scaling:n_flats_total | train | 102 |
| fee-scaling | fee-scaling:n_times_fee | train | 56 |
| fee-scaling | fee-scaling:n_visits | train | 90 |
| fee-scaling | fee-scaling:per_flat | train | 92 |
| fee-scaling | fee-scaling:per_visit | train | 69 |
| fee-surprise | fee-surprise:fee-why-surprise | train | 470 |
| find-the-house | find-the-house:cheap-house-center | eval | 115 |
| find-the-house | find-the-house:house-near-universal-hall | train | 256 |
| find-the-house | find-the-house:site-listing-referent | train | 233 |
| find-the-property-helpful | find-the-property-helpful:specific-property-recall | train | 603 |
| gologanov | gologanov:street_full | train | 44 |
| gologanov | gologanov:street_pair | train | 30 |
| gologanov | gologanov:street_short | eval | 17 |
| gologanov | gologanov:street_single | train | 29 |
| interrupted-serve | interrupted-serve:interrupted-serve | train | 686 |
| landmark-name | landmark-name:kade_e | train | 102 |
| landmark-name | landmark-name:kade_se_naogja | train | 105 |
| landmark-name | landmark-name:kaj_e | eval | 101 |
| landmark-name | landmark-name:where_is | train | 20 |
| landmark-priority | landmark-priority:well-known-over-small-shop | train | 186 |
| landmark-protocol | landmark-protocol:address_ask | eval | 533 |
| landmark-protocol | landmark-protocol:area_confirm_location_ask | train | 172 |
| landmark-protocol | landmark-protocol:far_landmark_distance | train | 170 |
| landmark-protocol | landmark-protocol:where_is_ask | train | 371 |
| landmarks | landmarks:blizu+landmark | train | 92 |
| landmarks | landmarks:close_to+landmark | train | 24 |
| landmarks | landmarks:do+landmark | train | 120 |
| landmarks | landmarks:kaj+landmark | train | 146 |
| landmarks | landmarks:near+landmark | eval | 32 |
| landmarks | landmarks:pokraj+landmark | train | 101 |
| list-append | list-append:additive_lead | eval | 77 |
| list-append | list-append:append_action | train | 108 |
| list-by-square-meters | list-by-square-meters:sort-by-area | train | 818 |
| list-sort | list-sort:price_asc | train | 88 |
| list-sort | list-sort:price_desc | train | 90 |
| list-sort | list-sort:rate_asc | train | 47 |
| list-sort | list-sort:rate_desc | train | 52 |
| list-sort | list-sort:sqm_asc | train | 69 |
| list-sort | list-sort:sqm_desc | eval | 74 |
| list-sort | operator:list-sort:price_desc:направи ми листа од најскапо до најефтино | train | 1 |
| location-for-the-set | location-for-the-set:all-served-locations | train | 248 |
| mall-nearby | mall-nearby:blizu_center_mall | eval | 76 |
| mall-nearby | mall-nearby:blizu_mall | train | 62 |
| mall-nearby | mall-nearby:kaj_mall | train | 54 |
| mall-nearby | mall-nearby:near_mall | train | 15 |
| mixed-anchor | mixed-anchor:house_number_point | train | 40 |
| mixed-anchor | mixed-anchor:reply_template | train | 53 |
| mixed-anchor | mixed-anchor:secondary_reference | train | 23 |
| mixed-anchor | mixed-anchor:street_anchor | train | 25 |
| mixed-anchor | mixed-anchor:uncertain_marker | eval | 24 |
| more-expensive | more-expensive:price-extension | train | 360 |
| multiple-questions-all-answered | multiple-questions-all-answered:all-asked-attributes-in-order | train | 204 |
| named-entity | named-entity:bare_eb | train | 2 |
| named-entity | named-entity:correction_reminder | eval | 64 |
| named-entity | named-entity:definite_eb | train | 49 |
| named-entity | named-entity:deictic_seen | train | 171 |
| named-entity | named-entity:eb_marker | train | 95 |
| named-entity | named-entity:pair_eb | train | 42 |
| named-entity | named-entity:pronoun_plus_eb | train | 70 |
| neighborhood-search | neighborhood-search:named-area-stock | train | 253 |
| new-building-visit | new-building-visit:area_stock_with_building_and_visit | train | 81 |
| new-building-visit | new-building-visit:new_building_criterion | eval | 108 |
| new-building-visit | new-building-visit:visit_conditions_ask | train | 97 |
| offered-follow-up | offered-follow-up:offered-follow-up | train | 439 |
| one-more-to-serve | one-more-to-serve:third-one | train | 246 |
| owner-answer-understanding | owner-answer-understanding:term-agreed | eval | 353 |
| owner-answer-understanding | owner-answer-understanding:term-refused-or-counter | train | 720 |
| owner-availability-and-time | owner-availability-and-time:availability-only | train | 169 |
| owner-availability-and-time | owner-availability-and-time:availability-with-time | eval | 494 |
| owner-availability-not-caught | owner-availability-not-caught:not-available-or-sold | train | 632 |
| owner-availability-not-caught | owner-availability-not-caught:still-available | eval | 1423 |
| owner-contact-source | owner-contact-source:communication-date | train | 579 |
| owner-contact-source | owner-contact-source:contact-source | eval | 640 |
| owner-contact-source | owner-contact-source:system-entry | train | 216 |
| owner-price-change | owner-price-change:availability-price-changed | eval | 93 |
| owner-price-change | owner-price-change:availability-price-same | train | 82 |
| owner-price-change | owner-price-change:availability-term-price-counter | train | 87 |
| owner-price-change | owner-price-change:availability-term-price-no | train | 79 |
| owner-price-change | owner-price-change:availability-term-price-yes | train | 74 |
| owner-price-change | owner-price-change:clean-price-followup-answer | train | 145 |
| owner-price-change | owner-price-change:combined-term-and-price | train | 79 |
| owner-price-change | owner-price-change:new-price-stated | train | 749 |
| owner-price-change | owner-price-change:price-change-with-term-confirmed | train | 73 |
| owner-price-change | owner-price-change:price-change-with-term-negated | eval | 81 |
| owner-price-change | owner-price-change:price-changed-generic | train | 277 |
| owner-qa | owner-qa:agent_visit | train | 60 |
| owner-qa | owner-qa:agreed_price | train | 206 |
| owner-qa | owner-qa:client_quality | train | 117 |
| owner-qa | owner-qa:client_type | train | 41 |
| owner-qa | owner-qa:commission | train | 96 |
| owner-qa | owner-qa:contract_terms | eval | 73 |
| owner-qa | owner-qa:discount | train | 100 |
| owner-qa | owner-qa:documents | train | 49 |
| owner-qa | owner-qa:exclusivity | train | 86 |
| owner-qa | owner-qa:legal_costs | train | 50 |
| owner-qa | owner-qa:marketing | eval | 79 |
| owner-qa | owner-qa:next_step | train | 81 |
| owner-qa | owner-qa:office_visit | train | 65 |
| owner-qa | owner-qa:payment_timing | train | 55 |
| owner-qa | owner-qa:timeline | eval | 50 |
| owner-qa | owner-qa:valuation | train | 48 |
| owner-qa | owner-qa:what_if_not_sold | train | 96 |
| owner-qa | owner-qa:who_handles | train | 52 |
| owner-term-confirmation | owner-term-confirmation:owner-term-confirmed | train | 912 |
| partial-description | partial-description:building | train | 32 |
| partial-description | partial-description:disclaimer | train | 103 |
| partial-description | partial-description:floor | train | 46 |
| partial-description | partial-description:full_description | train | 69 |
| partial-description | partial-description:landmark | train | 58 |
| partial-description | partial-description:price_band | train | 56 |
| partial-description | partial-description:show_me_search | train | 45 |
| partial-description | partial-description:stock_question | train | 95 |
| partial-description | partial-description:street | eval | 71 |
| partial-description | partial-description:transaction_buy | train | 41 |
| partial-description | partial-description:transaction_rent | train | 51 |
| partial-description | partial-description:type_one_bedroom | train | 21 |
| partial-description | partial-description:type_studio | train | 48 |
| partial-description | partial-description:type_three_bedroom | eval | 28 |
| partial-description | partial-description:type_two_bedroom | train | 23 |
| partial-description search (second instance: studio in the same area, basement, cheap, the agency had it) | partial-description search (second instance: studio in the same area, basement, cheap, the agency had it):area_direct | train | 31 |
| partial-description search (second instance: studio in the same area, basement, cheap, the agency had it) | partial-description search (second instance: studio in the same area, basement, cheap, the agency had it):area_same | train | 37 |
| partial-description search (second instance: studio in the same area, basement, cheap, the agency had it) | partial-description search (second instance: studio in the same area, basement, cheap, the agency had it):disclaimer_no_eb | train | 27 |
| partial-description search (second instance: studio in the same area, basement, cheap, the agency had it) | partial-description search (second instance: studio in the same area, basement, cheap, the agency had it):disclaimer_no_memory | eval | 20 |
| partial-description search (second instance: studio in the same area, basement, cheap, the agency had it) | partial-description search (second instance: studio in the same area, basement, cheap, the agency had it):disclaimer_no_sqm | train | 25 |
| partial-description search (second instance: studio in the same area, basement, cheap, the agency had it) | partial-description search (second instance: studio in the same area, basement, cheap, the agency had it):floor_basement | train | 17 |
| partial-description search (second instance: studio in the same area, basement, cheap, the agency had it) | partial-description search (second instance: studio in the same area, basement, cheap, the agency had it):floor_ground | train | 20 |
| partial-description search (second instance: studio in the same area, basement, cheap, the agency had it) | partial-description search (second instance: studio in the same area, basement, cheap, the agency had it):floor_number | eval | 18 |
| partial-description search (second instance: studio in the same area, basement, cheap, the agency had it) | partial-description search (second instance: studio in the same area, basement, cheap, the agency had it):full_description_first | train | 16 |
| partial-description search (second instance: studio in the same area, basement, cheap, the agency had it) | partial-description search (second instance: studio in the same area, basement, cheap, the agency had it):full_description_second | train | 27 |
| partial-description search (second instance: studio in the same area, basement, cheap, the agency had it) | partial-description search (second instance: studio in the same area, basement, cheap, the agency had it):had_it | train | 59 |
| partial-description search (second instance: studio in the same area, basement, cheap, the agency had it) | partial-description search (second instance: studio in the same area, basement, cheap, the agency had it):help_request | eval | 54 |
| partial-description search (second instance: studio in the same area, basement, cheap, the agency had it) | partial-description search (second instance: studio in the same area, basement, cheap, the agency had it):price_cheap | train | 24 |
| partial-description search (second instance: studio in the same area, basement, cheap, the agency had it) | partial-description search (second instance: studio in the same area, basement, cheap, the agency had it):price_max | train | 29 |
| partial-description search (second instance: studio in the same area, basement, cheap, the agency had it) | partial-description search (second instance: studio in the same area, basement, cheap, the agency had it):type_house | train | 12 |
| partial-description search (second instance: studio in the same area, basement, cheap, the agency had it) | partial-description search (second instance: studio in the same area, basement, cheap, the agency had it):type_one_bedroom | train | 10 |
| partial-description search (second instance: studio in the same area, basement, cheap, the agency had it) | partial-description search (second instance: studio in the same area, basement, cheap, the agency had it):type_studio | train | 16 |
| partial-description search (second instance: studio in the same area, basement, cheap, the agency had it) | partial-description search (second instance: studio in the same area, basement, cheap, the agency had it):type_three_bedroom | train | 19 |
| partial-description search (second instance: studio in the same area, basement, cheap, the agency had it) | partial-description search (second instance: studio in the same area, basement, cheap, the agency had it):type_two_bedroom | train | 15 |
| place-ring-house | place-ring-house:house-near-place | train | 312 |
| place-stock | operator:place-stock:availability:имаше една куќа кај католичка реонот . дали е слободна | train | 1 |
| place-stock | place-stock:availability | eval | 119 |
| place-stock | place-stock:info | train | 135 |
| platz-area | platz-area:plot-criteria | train | 271 |
| poi-wish-currency | poi-wish-currency:around_n_evra | train | 44 |
| poi-wish-currency | poi-wish-currency:do_n_denari | train | 44 |
| poi-wish-currency | poi-wish-currency:do_n_evra | eval | 41 |
| poi-wish-currency | poi-wish-currency:do_n_evra_q | train | 28 |
| poi-wish-currency | poi-wish-currency:do_n_square | train | 40 |
| presentation-batch | presentation-batch:show_next_pair_answer | train | 107 |
| presentation-batch | presentation-batch:show_pair_answer | train | 171 |
| presentation-batch | presentation-batch:unrelated_answer | eval | 117 |
| price-change-nag | price-change-nag:price-change-complaint | train | 1011 |
| price-per-m2-list | price-per-m2-list:all-served-rates | train | 383 |
| prices-not-set-by-agency | prices-not-set-by-agency:owner-set-price | train | 204 |
| property-interest | enriched:agency-concept-approval:confusion:интересен ми е станот | eval | 1 |
| property-interest | enriched:agency-concept-approval:confusion:ми се допаѓа станот | train | 1 |
| property-match | operator:property-match:info:информации за куќиве може | train | 1 |
| property-match | operator:property-match:previous_ref:имавте една куќа кај католичка реонот. дали уште се издава? | eval | 1 |
| property-match | property-match:availability | train | 70 |
| property-match | property-match:info | train | 79 |
| property-match | property-match:previous_ref | eval | 77 |
| property-match | property-match:type | train | 224 |
| property-match | property-match:type_region | train | 46 |
| property-type-filter | property-type-filter:business-only | eval | 107 |
| property-type-filter | property-type-filter:house-only | train | 350 |
| provision-ask-answer | provision-ask-answer:commission-ask | train | 563 |
| region-filter | region-filter:region-as-filter | train | 322 |
| rent-discovery-ask | rent-discovery-ask:business_rent | train | 82 |
| rent-discovery-ask | rent-discovery-ask:flat_rent | train | 82 |
| rent-discovery-ask | rent-discovery-ask:house_rent | eval | 86 |
| rent-not-fee | rent-not-fee:rent-is-300-eur | train | 382 |
| route_to_event | routing:route_to_event:STAY:здраво | eval | 2 |
| route_to_event | routing:route_to_event:STAY:кој е тој на 490м од ленинова | train | 2 |
| route-lanes | route-lanes:arithmetic | train | 18 |
| route-lanes | route-lanes:property_match_class | eval | 98 |
| route-lanes | route-lanes:sort_filter | train | 72 |
| sale-rent-mismatch-correction | sale-rent-mismatch-correction:rent-property | eval | 303 |
| sale-rent-mismatch-correction | sale-rent-mismatch-correction:sale-property | train | 301 |
| see-you-there-deterministic | see-you-there-deterministic:see-you-closing | train | 455 |
| served-entity-deictic | served-entity-deictic:deictic_alone | train | 80 |
| served-entity-deictic | served-entity-deictic:deictic_landmark | train | 79 |
| served-entity-deictic | served-entity-deictic:deictic_location | eval | 173 |
| served-set-availability | served-set-availability:all-served-availability | train | 664 |
| served-set-property-query | served-set-property-query:which-of-served | train | 393 |
| set-markers | set-markers:combination | train | 99 |
| set-markers | set-markers:definite | train | 62 |
| set-markers | set-markers:demonstrative | train | 65 |
| set-markers | set-markers:demonstrative+noun | train | 64 |
| set-markers | set-markers:numeral | eval | 83 |
| set-markers | set-markers:quantifier | train | 69 |
| set-markers | set-markers:quantifier+noun | train | 45 |
| set-reference-plus-place | set-reference-plus-place:place_criterion | train | 92 |
| set-reference-plus-place | set-reference-plus-place:set_marker | train | 46 |
| set-reference-plus-place | set-reference-plus-place:set_place_reference | eval | 136 |
| single-property-visit-ask | single-property-visit-ask:deictic | train | 177 |
| single-property-visit-ask | single-property-visit-ask:explicit-pair | train | 63 |
| single-property-visit-ask | single-property-visit-ask:named-eb | train | 232 |
| single-property-visit-ask | single-property-visit-ask:the-one-i-saw | eval | 87 |
| site-listing | site-listing:site-listing-referent | train | 310 |
| slot-offer | slot-offer:client_mismatch | train | 9 |
| slot-offer | slot-offer:client_yes | eval | 19 |
| slot-offer | slot-offer:owner_all_day | train | 27 |
| slot-offer | slot-offer:owner_window | train | 25 |
| sold-or-withdrawn | sold-or-withdrawn:release_date_question | train | 243 |
| sold-or-withdrawn | sold-or-withdrawn:status_question | eval | 555 |
| sort-filter | sort-filter:filter_bedrooms | train | 47 |
| sort-filter | sort-filter:filter_feature | train | 55 |
| sort-filter | sort-filter:filter_price_max | train | 39 |
| sort-filter | sort-filter:sort_price_asc | train | 68 |
| sort-filter | sort-filter:sort_price_desc | train | 70 |
| sort-filter | sort-filter:sort_sqm_asc | train | 61 |
| sort-filter | sort-filter:sort_sqm_desc | eval | 67 |
| specific-property-info | specific-property-info:named-property-info | train | 440 |
| terminal-echo | terminal-echo:screen-echo-recovery | train | 202 |
| the-last-one | the-last-one:last-one-and-full-list | train | 235 |
| the-next-two-when-there-is-one | the-next-two-when-there-is-one:clarify-one-remainder | train | 162 |
| the-next-two-when-there-is-one | the-next-two-when-there-is-one:decline-one | eval | 69 |
| time-not-available-client-chooses | time-not-available-client-chooses:availability-statement | eval | 145 |
| time-not-available-client-chooses | time-not-available-client-chooses:new-day-and-time | train | 312 |
| time-not-available-client-chooses | time-not-available-client-chooses:new-day-only | train | 120 |
| today-visit | operator:today-visit:today_at_time:денеска во 5 и пол | train | 1 |
| today-visit | today-visit:today | train | 27 |
| today-visit | today-visit:today_at_time | train | 112 |
| today-visit | today-visit:today_period | eval | 85 |
| transfer-tax | transfer-tax:tax_inflection | eval | 50 |
| transfer-tax | transfer-tax:tax_phrase | train | 91 |
| transfer-tax | transfer-tax:tax_typo | train | 35 |
| transfer-tax | transfer-tax:who_pays_tax | train | 97 |
| two-anchor-place | two-anchor-place:area_and_landmark | eval | 92 |
| two-anchor-place | two-anchor-place:area_or_landmark | train | 92 |
| two-anchor-place | two-anchor-place:landmark_and_area | train | 92 |
| two-anchor-place | two-anchor-place:landmark_or_area | train | 92 |
| two-properties-visit | two-properties-visit:arrange-both | train | 213 |
| two-properties-visit | two-properties-visit:pair-reference | eval | 269 |
| typo-resolution | typo-resolution:availability_question | eval | 125 |
| typo-resolution | typo-resolution:location_question | train | 112 |
| unavailable-followup | unavailable-followup:missing_status_question | train | 391 |
| unavailable-followup | unavailable-followup:release_date_question | eval | 265 |
| visit-calendar-term | visit-calendar-term:month-name-visit-date | train | 301 |
| visit-for-the-chosen-set | visit-for-the-chosen-set:set-visit-wish | train | 303 |
| visit-lifecycle | visit-lifecycle:operator | train | 16 |
| visit-lifecycle | visit-lifecycle:timing | train | 10 |
| visit-lifecycle | visit-lifecycle:turn1 | eval | 8 |
| visit-lifecycle | visit-lifecycle:turn2 | train | 7 |
| visit-lifecycle | visit-lifecycle:turn3 | train | 11 |
| visit-lifecycle-recipients | visit-lifecycle-recipients:leak_phrase | train | 54 |
| visit-lifecycle-recipients | visit-lifecycle-recipients:operator_copy | eval | 42 |
| visit-lifecycle-recipients | visit-lifecycle-recipients:recipient_rule | train | 22 |
| visit-lifecycle-recipients | visit-lifecycle-recipients:turn1_message | train | 30 |
| visit-lifecycle-recipients | visit-lifecycle-recipients:turn2_message | train | 27 |
| visit-lifecycle-recipients | visit-lifecycle-recipients:turn3_message | train | 30 |
| visit-protocol-for-the-chosen-two | visit-protocol-for-the-chosen-two:pair-live-visit | train | 421 |
| visit-protocol-for-the-set | visit-protocol-for-the-set:plural-visit-time | train | 136 |
| which-neighborhood | which-neighborhood:inventory-list | train | 330 |
