# Class-table and verified-label local-router training set

Generated: 2027-01-01

File: `training/class-table-training-set.jsonl` — **37150 examples**.

Sources:
- `class_table` — generated class tables (structural form × lexicon variant × script × language × typo variant).
- `verified_routing_example` — `router_decisions` with `verification_status = 'verified'` joined to `routing_interactions`.
- `verified_case_alias` — verified case base aliases (`cases.status = 'verified'`, alias `alias_source`).
- `operator_correction` — `/curate` events and `training/operator-corrections.jsonl`.
- `enriched_exchange` — validated class-level examples from `LEARN_EXCHANGE` (same `route_to_class:<class>` namespace; candidates/non-active excluded).

Class tables: read 102 class-table typo files from data/.
Routing DB: read verified labels from /home/metropolis3/Documents/real-estate-atoms/secretaries/inbound_final/data/tui.db: verified=2, candidate=288, rejected=0.
Case base: DB /home/metropolis3/Documents/real-estate-atoms/secretaries/inbound_final/data/tui.db has no cases/case_aliases tables; verified case aliases=0.
Operator corrections: operator corrections: file=6, /curate DB=2, unique=8.
Enriched exchange: validated enriched examples=33 (candidate paraphrases excluded; non-active/rolled-back classes excluded).
Enriched rows marked for next classifier batch: 0.
Candidate backlog (not in training): 288. Rejected decisions (audit/negatives, not in training): 0.
New classes present: yes (find-the-house, rent-not-fee, discovery-vs-helpful, site-listing, the-last-one, price-per-m2-list, region-filter, platz-area, dbe-told-you, place-ring-house, which-neighborhood, neighborhood-search, more-expensive, terminal-echo, sold-or-withdrawn, named-entity, offered-follow-up, find-the-property-helpful, prices-not-set-by-agency, interrupted-serve, specific-property-info, fee-resistance, availability-followup, single-property-visit-ask, fee-per-property-question, list-by-square-meters, visit-protocol-for-the-set, one-more-to-serve, the-next-two-when-there-is-one, sale-rent-mismatch-correction, discovery-answer-understanding, property-type-filter, location-for-the-set, landmark-priority, multiple-questions-all-answered, fee-nag-deterministic, fee-surprise, fee-nag-not-caught, owner-price-change, owner-availability-not-caught, owner-term-confirmation, see-you-there-deterministic, discovered-facts-memory, served-set-property-query, served-set-availability, provision-ask-answer, two-properties-visit, visit-calendar-term, price-change-nag, visit-protocol-for-the-chosen-two, visit-for-the-chosen-set, owner-answer-understanding, owner-availability-and-time, owner-contact-source, owner-qa, agency-identity, time-not-available-client-chooses, booking-without-confirmation).

## Counts per source
| key | examples |
| --- | ---: |
| class_table | 37122 |
| enriched_exchange | 18 |
| operator_correction | 8 |
| verified_routing_example | 2 |

## Counts per split
| key | examples |
| --- | ---: |
| train | 29154 |
| eval | 7996 |

## Counts per class
| key | examples |
| --- | ---: |
| owner-availability-not-caught | 1952 |
| owner-price-change | 1670 |
| fee-nag-not-caught | 1298 |
| owner-contact-source | 1252 |
| owner-qa | 1222 |
| fee-nag-deterministic | 1005 |
| owner-answer-understanding | 951 |
| price-change-nag | 893 |
| owner-term-confirmation | 796 |
| partial-description | 787 |
| fee-scaling | 772 |
| fee-resistance | 741 |
| availability-followup | 718 |
| list-by-square-meters | 712 |
| sold-or-withdrawn | 671 |
| discovered-facts-memory | 629 |
| answer-forms | 604 |
| served-set-availability | 556 |
| owner-availability-and-time | 554 |
| unavailable-followup | 551 |
| interrupted-serve | 506 |
| sale-rent-mismatch-correction | 485 |
| discovery-answer-understanding | 482 |
| partial-description search (second instance: studio in the same area, basement, cheap, the agency had it) | 476 |
| find-the-house | 463 |
| find-the-property-helpful | 461 |
| time-not-available-client-chooses | 458 |
| single-property-visit-ask | 435 |
| provision-ask-answer | 423 |
| booking-without-confirmation | 387 |
| set-markers | 382 |
| landmarks | 381 |
| comparison | 366 |
| named-entity | 366 |
| two-properties-visit | 365 |
| see-you-there-deterministic | 357 |
| property-type-filter | 339 |
| served-set-property-query | 336 |
| property-match | 330 |
| offered-follow-up | 324 |
| visit-protocol-for-the-chosen-two | 307 |
| specific-property-info | 304 |
| list-sort | 295 |
| sort-filter | 294 |
| fee lane state-based false positive (a non-fee message in a fee state must not get the fee pitch) | 289 |
| presentation-batch | 287 |
| price-per-m2-list | 272 |
| served-entity-deictic | 270 |
| rent-not-fee | 260 |
| fee-surprise | 256 |
| more-expensive | 255 |
| visit-calendar-term | 249 |
| two-anchor-place | 220 |
| region-filter | 218 |
| discovery-vs-helpful | 216 |
| fee-per-property-question | 210 |
| visit-lifecycle-recipients | 205 |
| distance | 203 |
| visit-for-the-chosen-set | 200 |
| bedroom-release | 198 |
| set-reference-plus-place | 198 |
| agency-identity | 194 |
| landmark-name | 188 |
| which-neighborhood | 186 |
| day-memory | 184 |
| place-ring-house | 184 |
| arithmetic-compound | 182 |
| site-listing | 180 |
| platz-area | 178 |
| discovery-change | 176 |
| landmark-protocol | 168 |
| the-last-one | 167 |
| transfer-tax | 165 |
| dbe-told-you | 161 |
| new-building-visit | 160 |
| location-for-the-set | 158 |
| place-stock | 150 |
| today-visit | 147 |
| one-more-to-serve | 144 |
| the-next-two-when-there-is-one | 143 |
| neighborhood-search | 139 |
| area-criterion | 136 |
| multiple-questions-all-answered | 132 |
| anchor-selection | 130 |
| mixed-anchor | 126 |
| arithmetic | 115 |
| landmark-priority | 112 |
| typo-resolution | 112 |
| poi-wish-currency | 111 |
| list-append | 108 |
| prices-not-set-by-agency | 106 |
| bare-numbers | 104 |
| rent-discovery-ask | 104 |
| mall-nearby | 99 |
| comparison-list | 93 |
| gologanov | 87 |
| visit-protocol-for-the-set | 84 |
| slot-offer | 80 |
| fee-acceptance | 77 |
| route-lanes | 76 |
| terminal-echo | 72 |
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
| Latin | 22334 |
| Cyrillic | 14810 |
| unknown | 6 |

## Counts per language
| key | examples |
| --- | ---: |
| Macedonian | 28444 |
| English | 8700 |
| unknown | 6 |

## Counts per label
| key | examples |
| --- | ---: |
| route_to_class:owner-availability-not-caught | 1952 |
| route_to_class:owner-price-change | 1670 |
| route_to_class:fee-nag-not-caught | 1298 |
| route_to_class:owner-contact-source | 1252 |
| route_to_class:owner-qa | 1222 |
| route_to_class:fee-nag-deterministic | 1005 |
| route_to_class:owner-answer-understanding | 951 |
| route_to_class:price-change-nag | 893 |
| route_to_class:owner-term-confirmation | 796 |
| route_to_class:partial-description | 787 |
| route_to_class:fee-scaling | 772 |
| route_to_class:fee-resistance | 741 |
| route_to_class:availability-followup | 718 |
| route_to_class:list-by-square-meters | 712 |
| route_to_class:sold-or-withdrawn | 671 |
| route_to_class:discovered-facts-memory | 629 |
| route_to_class:answer-forms | 604 |
| route_to_class:served-set-availability | 556 |
| route_to_class:owner-availability-and-time | 554 |
| route_to_class:unavailable-followup | 551 |
| route_to_class:interrupted-serve | 506 |
| route_to_class:sale-rent-mismatch-correction | 485 |
| route_to_class:discovery-answer-understanding | 482 |
| route_to_class:partial-description search (second instance: studio in the same area, basement, cheap, the agency had it) | 476 |
| route_to_class:find-the-house | 463 |
| route_to_class:find-the-property-helpful | 461 |
| route_to_class:time-not-available-client-chooses | 458 |
| route_to_class:single-property-visit-ask | 435 |
| route_to_class:provision-ask-answer | 423 |
| route_to_class:booking-without-confirmation | 387 |
| route_to_class:set-markers | 382 |
| route_to_class:landmarks | 381 |
| route_to_class:comparison | 366 |
| route_to_class:named-entity | 366 |
| route_to_class:two-properties-visit | 365 |
| route_to_class:see-you-there-deterministic | 357 |
| route_to_class:property-type-filter | 339 |
| route_to_class:served-set-property-query | 336 |
| route_to_class:property-match | 328 |
| route_to_class:offered-follow-up | 324 |
| route_to_class:visit-protocol-for-the-chosen-two | 307 |
| route_to_class:specific-property-info | 304 |
| route_to_class:list-sort | 294 |
| route_to_class:sort-filter | 294 |
| route_to_class:fee lane state-based false positive (a non-fee message in a fee state must not get the fee pitch) | 289 |
| route_to_class:presentation-batch | 287 |
| route_to_class:price-per-m2-list | 272 |
| route_to_class:served-entity-deictic | 270 |
| route_to_class:rent-not-fee | 260 |
| route_to_class:fee-surprise | 256 |
| route_to_class:more-expensive | 255 |
| route_to_class:visit-calendar-term | 249 |
| route_to_class:two-anchor-place | 220 |
| route_to_class:region-filter | 218 |
| route_to_class:discovery-vs-helpful | 216 |
| route_to_class:fee-per-property-question | 210 |
| route_to_class:visit-lifecycle-recipients | 205 |
| route_to_class:distance | 203 |
| route_to_class:visit-for-the-chosen-set | 200 |
| route_to_class:bedroom-release | 198 |
| route_to_class:set-reference-plus-place | 198 |
| route_to_class:agency-identity | 194 |
| route_to_class:landmark-name | 188 |
| route_to_class:which-neighborhood | 186 |
| route_to_class:place-ring-house | 184 |
| route_to_class:day-memory | 183 |
| route_to_class:arithmetic-compound | 182 |
| route_to_class:site-listing | 180 |
| route_to_class:platz-area | 178 |
| route_to_class:discovery-change | 176 |
| route_to_class:landmark-protocol | 168 |
| route_to_class:the-last-one | 167 |
| route_to_class:transfer-tax | 165 |
| route_to_class:dbe-told-you | 161 |
| route_to_class:new-building-visit | 160 |
| route_to_class:location-for-the-set | 158 |
| route_to_class:place-stock | 149 |
| route_to_class:today-visit | 146 |
| route_to_class:one-more-to-serve | 144 |
| route_to_class:the-next-two-when-there-is-one | 143 |
| route_to_class:neighborhood-search | 139 |
| route_to_class:area-criterion | 136 |
| route_to_class:multiple-questions-all-answered | 132 |
| route_to_class:anchor-selection | 130 |
| route_to_class:mixed-anchor | 126 |
| route_to_class:arithmetic | 115 |
| route_to_class:landmark-priority | 112 |
| route_to_class:typo-resolution | 112 |
| route_to_class:poi-wish-currency | 111 |
| route_to_class:list-append | 108 |
| route_to_class:prices-not-set-by-agency | 106 |
| route_to_class:bare-numbers | 104 |
| route_to_class:rent-discovery-ask | 104 |
| route_to_class:mall-nearby | 99 |
| route_to_class:comparison-list | 93 |
| route_to_class:gologanov | 87 |
| route_to_class:visit-protocol-for-the-set | 84 |
| route_to_class:slot-offer | 80 |
| route_to_class:fee-acceptance | 77 |
| route_to_class:route-lanes | 76 |
| route_to_class:terminal-echo | 72 |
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
| agency-identity | agency-identity:identity-ask | train | 194 |
| anchor-selection | anchor-selection:client_street_anchor | train | 40 |
| anchor-selection | anchor-selection:house_number_point | train | 40 |
| anchor-selection | anchor-selection:primary_distance | train | 27 |
| anchor-selection | anchor-selection:secondary_reference | eval | 23 |
| answer-forms | answer-forms:addition | eval | 79 |
| answer-forms | answer-forms:affirmative | train | 127 |
| answer-forms | answer-forms:contact_owner_ask | train | 92 |
| answer-forms | answer-forms:correction | train | 64 |
| answer-forms | answer-forms:negative | train | 74 |
| answer-forms | answer-forms:promised_answer | train | 113 |
| answer-forms | answer-forms:unrelated | train | 55 |
| area-criterion | area-criterion:area_criterion | eval | 82 |
| area-criterion | area-criterion:landmark_anchor | train | 54 |
| arithmetic | arithmetic:divide | eval | 15 |
| arithmetic | arithmetic:half_of | train | 25 |
| arithmetic | arithmetic:multiply | train | 17 |
| arithmetic | arithmetic:percent_add | train | 11 |
| arithmetic | arithmetic:percent_of | train | 36 |
| arithmetic | arithmetic:percent_sub | train | 11 |
| arithmetic-compound | arithmetic-compound:sum_and_divide | eval | 18 |
| arithmetic-compound | arithmetic-compound:sum_and_multiply | train | 36 |
| arithmetic-compound | arithmetic-compound:sum_and_percent | train | 73 |
| arithmetic-compound | arithmetic-compound:sum_and_root | train | 22 |
| arithmetic-compound | arithmetic-compound:sum_and_subtract | train | 33 |
| availability-followup | availability-followup:availability-consent | train | 718 |
| bare-numbers | bare-numbers:bare_other | train | 38 |
| bare-numbers | bare-numbers:visit_time_bare | eval | 66 |
| bedroom-release | bedroom-release:flat_bedrooms_ask | train | 34 |
| bedroom-release | bedroom-release:house_bedrooms_ask | eval | 36 |
| bedroom-release | bedroom-release:release_clear | train | 82 |
| bedroom-release | bedroom-release:release_uncertain | train | 46 |
| booking-without-confirmation | booking-without-confirmation:client-route-confirmation | eval | 125 |
| booking-without-confirmation | booking-without-confirmation:off-hour-owner-counter | train | 262 |
| commission-resistance | enriched:agency-concept-approval:confusion:не сакам провизија | train | 1 |
| comparison | comparison:comparison_command | train | 95 |
| comparison | comparison:list_ask | train | 67 |
| comparison | comparison:set_2 | eval | 66 |
| comparison | comparison:set_3 | train | 88 |
| comparison | comparison:set_4 | train | 50 |
| comparison-list | comparison-list:list_reference | train | 33 |
| comparison-list | comparison-list:list_request | eval | 60 |
| conversation-close | enriched:agency-concept-approval:confusion:не фала, цао | eval | 1 |
| conversation-close | enriched:agency-concept-approval:confusion:не фала, чао | train | 1 |
| day-memory | day-memory:clock_followup | eval | 68 |
| day-memory | day-memory:day_statement | train | 33 |
| day-memory | day-memory:owner_day_only | train | 18 |
| day-memory | day-memory:route_clock_followup | train | 64 |
| day-memory | operator:day-memory:day_statement:денес | train | 1 |
| dbe-told-you | dbe-told-you:two-bedrooms-told-you | train | 161 |
| discovered-facts-memory | discovered-facts-memory:bedrooms-rent-memory | train | 324 |
| discovered-facts-memory | discovered-facts-memory:region-type-wish | eval | 305 |
| discovery-answer-understanding | discovery-answer-understanding:bedrooms-answer | train | 179 |
| discovery-answer-understanding | discovery-answer-understanding:combined-bedrooms-rent | eval | 221 |
| discovery-answer-understanding | discovery-answer-understanding:rent-answer | train | 82 |
| discovery-change | discovery-change:offer_type_location | eval | 20 |
| discovery-change | discovery-change:ponudi_type_location | train | 70 |
| discovery-change | discovery-change:sakam_type_location | train | 70 |
| discovery-change | discovery-change:want_type_location | train | 16 |
| discovery-vs-helpful | discovery-vs-helpful:general-search | eval | 96 |
| discovery-vs-helpful | discovery-vs-helpful:specific-property-ref | train | 120 |
| distance | distance:anchor_distance | train | 48 |
| distance | distance:deictic_distance | train | 47 |
| distance | distance:distance_question | eval | 48 |
| distance | distance:which_distance | train | 60 |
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
| fee-nag-deterministic | fee-nag-deterministic:fee-nag | train | 1005 |
| fee-nag-not-caught | fee-nag-not-caught:fee-complaint | train | 917 |
| fee-nag-not-caught | fee-nag-not-caught:hedged-yes-nag | eval | 381 |
| fee-per-property-question | fee-per-property-question:per-property-arithmetic | train | 210 |
| fee-practice-disapproval | enriched:agency-concept-approval:confusion:не ми се допаѓа ваков принцип на работа | train | 1 |
| fee-practice-disapproval | enriched:agency-concept-approval:confusion:не ми се допаѓа вашиот пристап | eval | 1 |
| fee-resistance | enriched:agency-concept-approval:confusion:не сакам да плаќам за посета | eval | 1 |
| fee-resistance | enriched:fee-resistance:original:ма немој молим те | train | 1 |
| fee-resistance | fee-resistance:viewing-fee-objection | train | 739 |
| fee-scaling | fee-scaling:each_flat | train | 93 |
| fee-scaling | fee-scaling:for_n_flats_how_much | train | 77 |
| fee-scaling | fee-scaling:for_the_visit | eval | 54 |
| fee-scaling | fee-scaling:how_much_for_n_flats | eval | 87 |
| fee-scaling | fee-scaling:if_i_look_at_n_flats | train | 92 |
| fee-scaling | fee-scaling:n_flats_total | train | 90 |
| fee-scaling | fee-scaling:n_times_fee | train | 56 |
| fee-scaling | fee-scaling:n_visits | train | 82 |
| fee-scaling | fee-scaling:per_flat | train | 80 |
| fee-scaling | fee-scaling:per_visit | train | 61 |
| fee-surprise | fee-surprise:fee-why-surprise | train | 256 |
| find-the-house | find-the-house:cheap-house-center | eval | 87 |
| find-the-house | find-the-house:house-near-universal-hall | train | 196 |
| find-the-house | find-the-house:site-listing-referent | train | 180 |
| find-the-property-helpful | find-the-property-helpful:specific-property-recall | train | 461 |
| gologanov | gologanov:street_full | train | 11 |
| gologanov | gologanov:street_pair | train | 30 |
| gologanov | gologanov:street_short | eval | 17 |
| gologanov | gologanov:street_single | train | 29 |
| interrupted-serve | interrupted-serve:interrupted-serve | train | 506 |
| landmark-name | landmark-name:kade_e | train | 58 |
| landmark-name | landmark-name:kade_se_naogja | train | 53 |
| landmark-name | landmark-name:kaj_e | eval | 57 |
| landmark-name | landmark-name:where_is | train | 20 |
| landmark-priority | landmark-priority:well-known-over-small-shop | train | 112 |
| landmark-protocol | landmark-protocol:address_ask | eval | 40 |
| landmark-protocol | landmark-protocol:area_confirm_location_ask | train | 36 |
| landmark-protocol | landmark-protocol:far_landmark_distance | train | 48 |
| landmark-protocol | landmark-protocol:where_is_ask | train | 44 |
| landmarks | landmarks:blizu+landmark | train | 64 |
| landmarks | landmarks:close_to+landmark | train | 16 |
| landmarks | landmarks:do+landmark | train | 92 |
| landmarks | landmarks:kaj+landmark | train | 115 |
| landmarks | landmarks:near+landmark | eval | 24 |
| landmarks | landmarks:pokraj+landmark | train | 70 |
| list-append | list-append:additive_lead | eval | 38 |
| list-append | list-append:append_action | train | 70 |
| list-by-square-meters | list-by-square-meters:sort-by-area | train | 712 |
| list-sort | list-sort:price_asc | train | 69 |
| list-sort | list-sort:price_desc | train | 69 |
| list-sort | list-sort:rate_asc | train | 27 |
| list-sort | list-sort:rate_desc | train | 29 |
| list-sort | list-sort:sqm_asc | train | 49 |
| list-sort | list-sort:sqm_desc | eval | 51 |
| list-sort | operator:list-sort:price_desc:направи ми листа од најскапо до најефтино | train | 1 |
| location-for-the-set | location-for-the-set:all-served-locations | train | 158 |
| mall-nearby | mall-nearby:blizu_center_mall | eval | 32 |
| mall-nearby | mall-nearby:blizu_mall | train | 26 |
| mall-nearby | mall-nearby:kaj_mall | train | 26 |
| mall-nearby | mall-nearby:near_mall | train | 15 |
| mixed-anchor | mixed-anchor:house_number_point | train | 40 |
| mixed-anchor | mixed-anchor:reply_template | train | 14 |
| mixed-anchor | mixed-anchor:secondary_reference | train | 23 |
| mixed-anchor | mixed-anchor:street_anchor | train | 25 |
| mixed-anchor | mixed-anchor:uncertain_marker | eval | 24 |
| more-expensive | more-expensive:price-extension | train | 255 |
| multiple-questions-all-answered | multiple-questions-all-answered:all-asked-attributes-in-order | train | 132 |
| named-entity | named-entity:bare_eb | train | 2 |
| named-entity | named-entity:correction_reminder | eval | 64 |
| named-entity | named-entity:definite_eb | train | 49 |
| named-entity | named-entity:deictic_seen | train | 86 |
| named-entity | named-entity:eb_marker | train | 83 |
| named-entity | named-entity:pair_eb | train | 42 |
| named-entity | named-entity:pronoun_plus_eb | train | 40 |
| neighborhood-search | neighborhood-search:named-area-stock | train | 139 |
| new-building-visit | new-building-visit:area_stock_with_building_and_visit | train | 34 |
| new-building-visit | new-building-visit:new_building_criterion | eval | 70 |
| new-building-visit | new-building-visit:visit_conditions_ask | train | 56 |
| offered-follow-up | offered-follow-up:offered-follow-up | train | 324 |
| one-more-to-serve | one-more-to-serve:third-one | train | 144 |
| owner-answer-understanding | owner-answer-understanding:term-agreed | eval | 319 |
| owner-answer-understanding | owner-answer-understanding:term-refused-or-counter | train | 632 |
| owner-availability-and-time | owner-availability-and-time:availability-only | train | 136 |
| owner-availability-and-time | owner-availability-and-time:availability-with-time | eval | 418 |
| owner-availability-not-caught | owner-availability-not-caught:not-available-or-sold | train | 586 |
| owner-availability-not-caught | owner-availability-not-caught:still-available | eval | 1366 |
| owner-contact-source | owner-contact-source:communication-date | train | 449 |
| owner-contact-source | owner-contact-source:contact-source | eval | 587 |
| owner-contact-source | owner-contact-source:system-entry | train | 216 |
| owner-price-change | owner-price-change:availability-price-changed | eval | 85 |
| owner-price-change | owner-price-change:availability-price-same | train | 74 |
| owner-price-change | owner-price-change:availability-term-price-counter | train | 80 |
| owner-price-change | owner-price-change:availability-term-price-no | train | 72 |
| owner-price-change | owner-price-change:availability-term-price-yes | train | 68 |
| owner-price-change | owner-price-change:clean-price-followup-answer | train | 137 |
| owner-price-change | owner-price-change:combined-term-and-price | train | 66 |
| owner-price-change | owner-price-change:new-price-stated | train | 685 |
| owner-price-change | owner-price-change:price-change-with-term-confirmed | train | 63 |
| owner-price-change | owner-price-change:price-change-with-term-negated | eval | 71 |
| owner-price-change | owner-price-change:price-changed-generic | train | 269 |
| owner-qa | owner-qa:agent_visit | train | 53 |
| owner-qa | owner-qa:agreed_price | train | 191 |
| owner-qa | owner-qa:client_quality | train | 112 |
| owner-qa | owner-qa:client_type | train | 36 |
| owner-qa | owner-qa:commission | train | 84 |
| owner-qa | owner-qa:contract_terms | eval | 57 |
| owner-qa | owner-qa:discount | train | 78 |
| owner-qa | owner-qa:documents | train | 44 |
| owner-qa | owner-qa:exclusivity | train | 68 |
| owner-qa | owner-qa:legal_costs | train | 41 |
| owner-qa | owner-qa:marketing | eval | 73 |
| owner-qa | owner-qa:next_step | train | 81 |
| owner-qa | owner-qa:office_visit | train | 53 |
| owner-qa | owner-qa:payment_timing | train | 44 |
| owner-qa | owner-qa:timeline | eval | 43 |
| owner-qa | owner-qa:valuation | train | 42 |
| owner-qa | owner-qa:what_if_not_sold | train | 77 |
| owner-qa | owner-qa:who_handles | train | 45 |
| owner-term-confirmation | owner-term-confirmation:owner-term-confirmed | train | 796 |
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
| place-ring-house | place-ring-house:house-near-place | train | 184 |
| place-stock | operator:place-stock:availability:имаше една куќа кај католичка реонот . дали е слободна | train | 1 |
| place-stock | place-stock:availability | eval | 70 |
| place-stock | place-stock:info | train | 79 |
| platz-area | platz-area:plot-criteria | train | 178 |
| poi-wish-currency | poi-wish-currency:around_n_evra | train | 24 |
| poi-wish-currency | poi-wish-currency:do_n_denari | train | 24 |
| poi-wish-currency | poi-wish-currency:do_n_evra | eval | 23 |
| poi-wish-currency | poi-wish-currency:do_n_evra_q | train | 16 |
| poi-wish-currency | poi-wish-currency:do_n_square | train | 24 |
| presentation-batch | presentation-batch:show_next_pair_answer | train | 92 |
| presentation-batch | presentation-batch:show_pair_answer | train | 131 |
| presentation-batch | presentation-batch:unrelated_answer | eval | 64 |
| price-change-nag | price-change-nag:price-change-complaint | train | 893 |
| price-per-m2-list | price-per-m2-list:all-served-rates | train | 272 |
| prices-not-set-by-agency | prices-not-set-by-agency:owner-set-price | train | 106 |
| property-interest | enriched:agency-concept-approval:confusion:интересен ми е станот | eval | 1 |
| property-interest | enriched:agency-concept-approval:confusion:ми се допаѓа станот | train | 1 |
| property-match | operator:property-match:info:информации за куќиве може | train | 1 |
| property-match | operator:property-match:previous_ref:имавте една куќа кај католичка реонот. дали уште се издава? | eval | 1 |
| property-match | property-match:availability | train | 70 |
| property-match | property-match:info | train | 79 |
| property-match | property-match:previous_ref | eval | 77 |
| property-match | property-match:type | train | 56 |
| property-match | property-match:type_region | train | 46 |
| property-type-filter | property-type-filter:business-only | eval | 79 |
| property-type-filter | property-type-filter:house-only | train | 260 |
| provision-ask-answer | provision-ask-answer:commission-ask | train | 423 |
| region-filter | region-filter:region-as-filter | train | 218 |
| rent-discovery-ask | rent-discovery-ask:business_rent | train | 34 |
| rent-discovery-ask | rent-discovery-ask:flat_rent | train | 34 |
| rent-discovery-ask | rent-discovery-ask:house_rent | eval | 36 |
| rent-not-fee | rent-not-fee:rent-is-300-eur | train | 260 |
| route_to_event | routing:route_to_event:STAY:здраво | eval | 2 |
| route_to_event | routing:route_to_event:STAY:кој е тој на 490м од ленинова | train | 2 |
| route-lanes | route-lanes:arithmetic | train | 18 |
| route-lanes | route-lanes:property_match_class | eval | 34 |
| route-lanes | route-lanes:sort_filter | train | 24 |
| sale-rent-mismatch-correction | sale-rent-mismatch-correction:rent-property | eval | 245 |
| sale-rent-mismatch-correction | sale-rent-mismatch-correction:sale-property | train | 240 |
| see-you-there-deterministic | see-you-there-deterministic:see-you-closing | train | 357 |
| served-entity-deictic | served-entity-deictic:deictic_alone | train | 80 |
| served-entity-deictic | served-entity-deictic:deictic_landmark | train | 67 |
| served-entity-deictic | served-entity-deictic:deictic_location | eval | 123 |
| served-set-availability | served-set-availability:all-served-availability | train | 556 |
| served-set-property-query | served-set-property-query:which-of-served | train | 336 |
| set-markers | set-markers:combination | train | 75 |
| set-markers | set-markers:definite | train | 48 |
| set-markers | set-markers:demonstrative | train | 52 |
| set-markers | set-markers:demonstrative+noun | train | 45 |
| set-markers | set-markers:numeral | eval | 83 |
| set-markers | set-markers:quantifier | train | 51 |
| set-markers | set-markers:quantifier+noun | train | 28 |
| set-reference-plus-place | set-reference-plus-place:place_criterion | train | 92 |
| set-reference-plus-place | set-reference-plus-place:set_marker | train | 33 |
| set-reference-plus-place | set-reference-plus-place:set_place_reference | eval | 73 |
| single-property-visit-ask | single-property-visit-ask:deictic | train | 137 |
| single-property-visit-ask | single-property-visit-ask:explicit-pair | train | 54 |
| single-property-visit-ask | single-property-visit-ask:named-eb | train | 180 |
| single-property-visit-ask | single-property-visit-ask:the-one-i-saw | eval | 64 |
| site-listing | site-listing:site-listing-referent | train | 180 |
| slot-offer | slot-offer:client_mismatch | train | 9 |
| slot-offer | slot-offer:client_yes | eval | 19 |
| slot-offer | slot-offer:owner_all_day | train | 27 |
| slot-offer | slot-offer:owner_window | train | 25 |
| sold-or-withdrawn | sold-or-withdrawn:release_date_question | train | 180 |
| sold-or-withdrawn | sold-or-withdrawn:status_question | eval | 491 |
| sort-filter | sort-filter:filter_bedrooms | train | 42 |
| sort-filter | sort-filter:filter_feature | train | 38 |
| sort-filter | sort-filter:filter_price_max | train | 39 |
| sort-filter | sort-filter:sort_price_asc | train | 48 |
| sort-filter | sort-filter:sort_price_desc | train | 42 |
| sort-filter | sort-filter:sort_sqm_asc | train | 41 |
| sort-filter | sort-filter:sort_sqm_desc | eval | 44 |
| specific-property-info | specific-property-info:named-property-info | train | 304 |
| terminal-echo | terminal-echo:screen-echo-recovery | train | 72 |
| the-last-one | the-last-one:last-one-and-full-list | train | 167 |
| the-next-two-when-there-is-one | the-next-two-when-there-is-one:clarify-one-remainder | train | 110 |
| the-next-two-when-there-is-one | the-next-two-when-there-is-one:decline-one | eval | 33 |
| time-not-available-client-chooses | time-not-available-client-chooses:availability-statement | eval | 116 |
| time-not-available-client-chooses | time-not-available-client-chooses:new-day-and-time | train | 246 |
| time-not-available-client-chooses | time-not-available-client-chooses:new-day-only | train | 96 |
| today-visit | operator:today-visit:today_at_time:денеска во 5 и пол | train | 1 |
| today-visit | today-visit:today | train | 27 |
| today-visit | today-visit:today_at_time | train | 72 |
| today-visit | today-visit:today_period | eval | 47 |
| transfer-tax | transfer-tax:tax_inflection | eval | 50 |
| transfer-tax | transfer-tax:tax_phrase | train | 38 |
| transfer-tax | transfer-tax:tax_typo | train | 35 |
| transfer-tax | transfer-tax:who_pays_tax | train | 42 |
| two-anchor-place | two-anchor-place:area_and_landmark | eval | 55 |
| two-anchor-place | two-anchor-place:area_or_landmark | train | 55 |
| two-anchor-place | two-anchor-place:landmark_and_area | train | 55 |
| two-anchor-place | two-anchor-place:landmark_or_area | train | 55 |
| two-properties-visit | two-properties-visit:arrange-both | train | 161 |
| two-properties-visit | two-properties-visit:pair-reference | eval | 204 |
| typo-resolution | typo-resolution:availability_question | eval | 60 |
| typo-resolution | typo-resolution:location_question | train | 52 |
| unavailable-followup | unavailable-followup:missing_status_question | train | 343 |
| unavailable-followup | unavailable-followup:release_date_question | eval | 208 |
| visit-calendar-term | visit-calendar-term:month-name-visit-date | train | 249 |
| visit-for-the-chosen-set | visit-for-the-chosen-set:set-visit-wish | train | 200 |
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
| visit-protocol-for-the-chosen-two | visit-protocol-for-the-chosen-two:pair-live-visit | train | 307 |
| visit-protocol-for-the-set | visit-protocol-for-the-set:plural-visit-time | train | 84 |
| which-neighborhood | which-neighborhood:inventory-list | train | 186 |
