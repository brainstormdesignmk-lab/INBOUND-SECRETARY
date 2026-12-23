import { test } from 'node:test';
import assert from 'node:assert';
import {
  detectService, detectBedrooms, detectBudget, detectRejection,
  detectLocation, buildEvent, extractSlots, detectAgreement, detectWidenIntent,
  detectContact, detectBusiness, detectHouse, detectSqm, detectVisitInterest,
  detectVisitTime, detectTimeRejection, detectWhereIs, detectOwnerVerdict,
  detectApartmentNeed, detectSeenProperty, detectLocatePick, detectSeeOffers,
  detectAvailabilityAsk, detectFeeWhy, detectExactAddressAsk, detectAnywhere,
  detectSuggestAlternatives, detectPropertyInterest, detectOwnerContact,
  isPlausibleName, isValidPhone, isValidVisitTime, detectSizeWaived,
  detectNearCenter, detectRingElimination, CENTER_RING, detectGarsonjera,
  detectFeeSurprise, detectProvisionWho, detectLocationConfirm, fsmRequired,
  detectResultSetQuestion, detectBedroomsRange, detectExplicitWiden,
  isWhereLandmarkQuestion, extractWhereLandmarkPlace,
  detectDocumentsAsk, detectOwnerContactHold, extractPoiWish, extractPoiWishCandidates,
  detectNearestOfShown, detectCloseRemarkToBatch, detectLocationNag,
  detectAgentAttendanceAsk, detectBusinessBudgetAsk,
  BUSINESS_BUDGET_ASK_KEY, BUSINESS_BUDGET_ASK_FALLBACK,
  detectEbPriceAssertion, extractEbPriceAssertion, detectBudgetUpAsk,
  detectPriceAsk,
} from '../src/llm/deterministic';

test('[#195] agent attendance question is distinct from visit-interest/fee consent', () => {
  const exact = 'TI KE DOJDES SO MENE NA POSETA AKO ODBERAM STAN?';
  assert.equal(detectAgentAttendanceAsk(exact), true);
  assert.equal(detectAgentAttendanceAsk('ТИ ЌЕ ДОЈДЕШ СО МЕНЕ НА ПОСЕТА АКО ОДБЕРАМ СТАН?'), true);
  assert.equal(detectAgentAttendanceAsk('Dali vie ke dojdete so mene na razgleduvanje?'), true);
  assert.equal(detectAgentAttendanceAsk('Sakam da ja vidam garsonjerata'), false, 'ordinary visit interest');
  assert.equal(detectAgentAttendanceAsk('Koga moze da se poseti stanot?'), false, 'visit timing');
  assert.equal(detectAgentAttendanceAsk('Ke dojdes utre?'), false, 'no viewing context');
});

const FEED_LOCS = ['Аеродром', 'Центар', 'Центар (населба)', 'Карпош', 'Кисела Вода', 'Капиштец', 'Дебар Маало'];

test('[12:45] detectExplicitWiden: the dropped-a neighborhood typo widens like the correct form', () => {
  assert.equal(detectExplicitWiden('MOZE I VO DRUGI NSELBI'), true);
  assert.equal(detectExplicitWiden('MOZE I VO DRUGI NASELBI'), true);
  assert.equal(detectExplicitWiden('vo drugi nselbi nesto?'), true);
  assert.equal(detectExplicitWiden('drugi nselbi?'), true);
  assert.equal(detectExplicitWiden('druga nselba'), true);
  assert.equal(detectExplicitWiden('drugi naselva'), true);
  assert.equal(detectExplicitWiden('во други нселби'), true);
  // correct forms unaffected; non-widen messages stay non-widen
  assert.equal(detectExplicitWiden('druga naselba'), true);
  assert.equal(detectExplicitWiden('DA'), false);
  assert.equal(detectExplicitWiden('PONEDELIK 6'), false);
});

test('[12:48] where-landmark: a landmark echo is a place question, never an EB probe', () => {
  // the exact transcript message — "26" is part of the PLACE NAME
  assert.equal(isWhereLandmarkQuestion('KADE TI E TOA 26 JULI TC ?'), true);
  assert.equal(extractWhereLandmarkPlace('KADE TI E TOA 26 JULI TC ?'), '26 JULI TC');
  assert.equal(extractWhereLandmarkPlace('kade ti e toa 26 juli tc?')?.toLowerCase(), '26 juli tc');
  assert.equal(extractWhereLandmarkPlace('каде ти е тоа ТЦ 26 Јули?'), 'ТЦ 26 Јули');
  // the no-demonstrative family
  assert.equal(extractWhereLandmarkPlace('kade e skopjanka')?.toLowerCase(), 'skopjanka');
  assert.equal(extractWhereLandmarkPlace('kade se naogja 26 juli tc?')?.toLowerCase(), '26 juli tc');
  // property-where questions are NOT landmark questions (own WHERE_IS lane)
  assert.equal(isWhereLandmarkQuestion('kade mu e lokacijata?'), false);
  assert.equal(isWhereLandmarkQuestion('каде се наоѓа станот?'), false);
  // a bare EB probe stays the property lane
  assert.equal(isWhereLandmarkQuestion('kade e 26?'), false);
  assert.equal(isWhereLandmarkQuestion('zdravo'), false);
});

test('detectService: buy vs rent, first mention wins', () => {
  assert.equal(detectService('сакам да купам стан'), 'buy');
  assert.equal(detectService('sakam da kupam stan'), 'buy');
  assert.equal(detectService('интересирана сум за изнајмување'), 'rent');
  assert.equal(detectService('pod kirija stan'), 'rent');
  assert.equal(detectService('zdravo, kako si?'), undefined);
  assert.equal(detectService('сакам да купам, не да изнајмам'), 'buy');
});

test('detectService: the "krija" typo (missing i) is still rent — the funnel never re-asks buy/rent', () => {
  // the exact client message from the TUI: "mi treba stan pod krija"
  assert.equal(detectService('mi treba stan pod krija'), 'rent');
  assert.equal(detectService('pod krija stan'), 'rent');
  assert.equal(detectService('барам стан под кирја'), 'rent');
  assert.equal(detectService('pod kirija stan'), 'rent');
  assert.equal(detectService('zdravo'), undefined);
});

test('detectService: the "kupan" typo (m→n) is still buy — no re-ask of the intent question', () => {
  // the exact TUI message: "sakam da kupan stance vo Aerodrom"
  assert.equal(detectService('sakam da kupan stance vo Aerodrom'), 'buy');
  assert.equal(detectService('sakam da kupan'), 'buy');
  assert.equal(detectService('da kupam'), 'buy');
  assert.equal(detectService('zdravo'), undefined);
});

test('detectOwnerVerdict: plain-text owner answers → ok / counter / gone', () => {
  const proposed = 'утре по 18:00';
  // agreement (plain, or confirming the SAME time) -> ok
  assert.deepEqual(detectOwnerVerdict('да, може', proposed), { status: 'ok', ownerTime: proposed });
  assert.deepEqual(detectOwnerVerdict('dostapen e, utre po 18:00 e okej', proposed), { status: 'ok', ownerTime: proposed });
  assert.deepEqual(detectOwnerVerdict('во ред, го прифаќам терминот', proposed), { status: 'ok', ownerTime: proposed });
  // a positively proposed DIFFERENT time -> counter with that time
  assert.deepEqual(detectOwnerVerdict('не, само во петок во 11', proposed), { status: 'counter', ownerTime: 'Петок во 11' });
  assert.deepEqual(detectOwnerVerdict('можам само сабота попладне', proposed), { status: 'counter', ownerTime: 'Сабота попладне' });
  // can't do it, no alternative -> counter without time (client proposes another)
  assert.deepEqual(detectOwnerVerdict('не можам тогаш', proposed), { status: 'counter' });
  // THE refusal phrasing from the field: "nema da mozam" / "нема да можам"
  // (I won't be able to) — the bare "mozam" inside it must NEVER be read as
  // agreement (that closed the deal on a refusal). A refusal with a concrete
  // alternative is a COUNTER with that time ("утре во 16:00" — the day NEAREST
  // the clock, not the refused "денес"); a bare refusal is a plain counter.
  assert.deepEqual(detectOwnerVerdict('denes nema da mozam. utre vo 16:00 ?', 'deneska vo 18:00'),
    { status: 'counter', ownerTime: 'Утре во 16:00' });
  assert.deepEqual(detectOwnerVerdict('денес нема да можам, утре во 16:00', 'денеска во 18:00'),
    { status: 'counter', ownerTime: 'Утре во 16:00' });
  assert.deepEqual(detectOwnerVerdict('nema da mozam', proposed), { status: 'counter' });
  assert.deepEqual(detectOwnerVerdict('denes nema da mozam', proposed), { status: 'counter' });
  assert.deepEqual(detectOwnerVerdict('нема да можам', proposed), { status: 'counter' });
  assert.deepEqual(detectOwnerVerdict('ne mozam denes, utre vo 16:00 mozam', 'deneska vo 18:00'),
    { status: 'counter', ownerTime: 'Утре во 16:00' });
  // THE SREDA BUG, verbatim from the field: "NEMOZAM UTRE VO 4, DOGOVORI GO
  // SREDA VO 6" — the time inside the REFUSAL clause (утре во 4) must never
  // become the counter; the proposal lives in the clause after the comma.
  assert.deepEqual(detectOwnerVerdict('NEMOZAM UTRE VO 4, DOGOVORI GO SREDA VO 6', 'utre vo 4'),
    { status: 'counter', ownerTime: 'Среда во 6' });
  assert.deepEqual(detectOwnerVerdict('nemozam utre vo 4. dogovori go sreda vo 6', 'utre vo 4'),
    { status: 'counter', ownerTime: 'Среда во 6' });
  // Refusal clause carrying ONLY the refused day (no alternative) → bare
  // counter, never a proposal of the refused day itself.
  assert.deepEqual(detectOwnerVerdict('ne mozam utre, ke javi', 'utre vo 4'),
    { status: 'counter' });
  // A bare day INSIDE the refusal clause must not become the counter either.
  assert.deepEqual(detectOwnerVerdict('ne mozam utre vo 4, ke javam', 'utre vo 4'),
    { status: 'counter' });
  // gone
  assert.deepEqual(detectOwnerVerdict('продаден е', proposed), { status: 'gone', note: 'продаден' });
  assert.deepEqual(detectOwnerVerdict('веќе издаден', proposed), { status: 'gone', note: 'издаден' });
  // not understood -> undefined (Lina repeats the question)
  assert.equal(detectOwnerVerdict('kako si?', proposed), undefined);
  assert.equal(detectOwnerVerdict('blabla 123', proposed), undefined);
  // false-positive guards: "ок" inside "kako", "да" inside "дава"
  assert.equal(detectOwnerVerdict('kako si, kako okolu?', proposed), undefined);
  assert.equal(detectOwnerVerdict('давам под кирија?', proposed), undefined);
});

test('detectOwnerVerdict: the owner dictates a NEW price — it rides the verdict', () => {
  const proposed = 'утре по 18:00';
  // Cyrillic + Latin, with and without currency word
  assert.deepEqual(detectOwnerVerdict('да, ама цената е 60.000 евра', proposed),
    { status: 'ok', ownerTime: proposed, price: 60000 });
  assert.deepEqual(detectOwnerVerdict('dostapen e, no cenata e 60000', proposed),
    { status: 'ok', ownerTime: proposed, price: 60000 });
  assert.deepEqual(detectOwnerVerdict('да, може, ама по 60 илјади евра', proposed),
    { status: 'ok', ownerTime: proposed, price: 60000 });
  // a counter with a new price
  assert.deepEqual(detectOwnerVerdict('само петок, а цената е 65000 евра', proposed),
    { status: 'counter', ownerTime: 'Петок', price: 65000 });
  // no price mentioned -> no price field (deepEqual must stay exact)
  assert.deepEqual(detectOwnerVerdict('да, може', proposed), { status: 'ok', ownerTime: proposed });
  // a bare clock / no currency is NOT a price
  assert.equal(detectOwnerVerdict('да, утре во 11', proposed)?.price, undefined);
});

test('detectAvailabilityAsk: "дали е сеуште достапен?" — the client asks availability of a known property', () => {
  // Cyrillic + Latin, several phrasings
  assert.equal(detectAvailabilityAsk('дали е сеуште достапен?'), true);
  assert.equal(detectAvailabilityAsk('dali e seuste dostapen?'), true);
  assert.equal(detectAvailabilityAsk('дали е достапен?'), true);
  assert.equal(detectAvailabilityAsk('DALI E SEUSTE DOSTAPEN ?'), true);
  assert.equal(detectAvailabilityAsk('дали го имате уште?'), true);
  assert.equal(detectAvailabilityAsk('dali go imate uste?'), true);
  assert.equal(detectAvailabilityAsk('го имате ли уште?'), true);
  assert.equal(detectAvailabilityAsk('go imate li uste?'), true);
  assert.equal(detectAvailabilityAsk('дали е продаден?'), true);
  assert.equal(detectAvailabilityAsk('сеуште ли е на продажба?'), true);
  assert.equal(detectAvailabilityAsk('дали е достапен 82?'), true); // number supplies the EB
  assert.equal(detectAvailabilityAsk('Dail e dostapen seuste ?'), true); // transposed l/i typo
  assert.equal(detectAvailabilityAsk('DAIL E SEUSTE DOSTAPEN ?'), true); // same typo uppercase
  // Reversed word order: "uste" before "go imate" — the most common Latin
  // Viber typing for this question (ME INTERESIRA DALI USTE GO IMATE 79)
  assert.equal(detectAvailabilityAsk('ME INTERESIRA DALI USTE GO IMATE 79'), true);
  assert.equal(detectAvailabilityAsk('me interesira dali uste go imate 79'), true);
  assert.equal(detectAvailabilityAsk('Dali uste go imate?'), true);
  assert.equal(detectAvailabilityAsk('дали уште го имате?'), true);
  assert.equal(detectAvailabilityAsk('ДАЛИ УШТЕ ГО ИМАТЕ?'), true);
  assert.equal(detectAvailabilityAsk('уште ли го имате?'), true);
  assert.equal(detectAvailabilityAsk('сеуште го имате?'), true);
  assert.equal(detectAvailabilityAsk('uste li go imate?'), true);
  assert.equal(detectAvailabilityAsk('seuste li go imate?'), true);
  assert.equal(detectAvailabilityAsk('SEUSTE LI GO IMATE?'), true);
  // NOT availability asks — visit interest, searches, greetings stay untouched
  assert.equal(detectAvailabilityAsk('KOGA BI MOZELO DA SE POGLEDNE STANOT ?'), false);
  assert.equal(detectAvailabilityAsk('сакам да ја видам 78'), false);
  assert.equal(detectAvailabilityAsk('zdravo, kako si?'), false);
  assert.equal(detectAvailabilityAsk('STO IMAS VO KARPOS ?'), false);
  assert.equal(detectAvailabilityAsk('сакам стан во Центар'), false);
  assert.equal(detectAvailabilityAsk('да, се согласувам'), false);
  // Present-reflexive family — "DALI 79 SE IZDAVA USTE ?" (21:09): the client
  // asks whether the property is STILL being rented. Previously invisible →
  // the property card fired instead of the availability funnel.
  assert.equal(detectAvailabilityAsk('DALI 79 SE IZDAVA USTE ?'), true);
  assert.equal(detectAvailabilityAsk('dali se izdava uste'), true);
  assert.equal(detectAvailabilityAsk('se izdava li'), true);
  assert.equal(detectAvailabilityAsk('izdava li se 79'), true);
  assert.equal(detectAvailabilityAsk('79 se izdava?'), true);
  assert.equal(detectAvailabilityAsk('се издава ли'), true);
  assert.equal(detectAvailabilityAsk('дали се издава уште'), true);
  assert.equal(detectAvailabilityAsk('се изнајмува ли'), true);
  assert.equal(detectAvailabilityAsk('se iznajmuva li'), true);
  assert.equal(detectAvailabilityAsk('се продава ли 62?'), true);
  // The passive SALE frame (the [04:04] cold entry): „DALI SE PRODVA USTE?“ —
  // «se» makes it about the property; the dropped final vowel is how it is
  // typed. Without this the first message of a chat was answered with
  // „купување или изнајмување?“ about a flat the client had just named.
  assert.equal(detectAvailabilityAsk('DALI SE PRODVA USTE ?'), true);
  assert.equal(detectAvailabilityAsk('дали се продава уште?'), true);
  assert.equal(detectAvailabilityAsk('se prodava uste ?'), true);
  assert.equal(detectAvailabilityAsk('se prodva li 63'), true);
  assert.equal(detectAvailabilityAsk('se prodva stanot'), true); // same, no «уште»
  // A declarative listing statement is NOT an availability question
  assert.equal(detectAvailabilityAsk('сопственикот го издава станот'), false);
});

test('detectService: the passive «SE PRODVA» is a SALE, typo included', () => {
  assert.equal(detectService('DALI SE PRODVA USTE ?'), 'buy');
  assert.equal(detectService('дали се продава уште'), 'buy');
  assert.equal(detectService('se prodva uste'), 'buy');
  assert.equal(detectService('се издава уште?'), 'rent');
});

test('detectWhereIs: "каде е X?" is a place question, never a search', () => {
  // the exact paste: named place, Latin, with determiner
  assert.deepEqual(detectWhereIs('KADE E TOA PALOMA BJANKA ?'), { place: 'PALOMA BJANKA', generic: false });
  assert.deepEqual(detectWhereIs('каде е Кисела Вода?'), { place: 'Кисела Вода', generic: false });
  assert.deepEqual(detectWhereIs('kade se naoga toj stan ?'), { place: '', generic: true });
  assert.deepEqual(detectWhereIs('каде се наоѓа тој стан?'), { place: '', generic: true });
  assert.deepEqual(detectWhereIs('kade e stanot ?'), { place: '', generic: true });
  assert.deepEqual(detectWhereIs('каде е деловниот простор?'), { place: '', generic: true });
  assert.deepEqual(detectWhereIs('KADE ?'), { place: '', generic: true });
  // not place questions / no where-is at all
  assert.equal(detectWhereIs('до каде е цената?'), undefined);
  assert.equal(detectWhereIs('zdravo, kako si?'), undefined);
  assert.equal(detectWhereIs('каде си?'), undefined);
  assert.equal(detectWhereIs('колку чини?'), undefined);
  // "каде е?" / "каде се наоѓа?" — no place named, means the last shown property
  assert.deepEqual(detectWhereIs('каде е?'), { place: '', generic: true });
  assert.deepEqual(detectWhereIs('каде се наоѓа?'), { place: '', generic: true });
  assert.deepEqual(detectWhereIs('kade se naogja?'), { place: '', generic: true });
  // EB BEFORE the каде-phrase ("ovoj 76 kade se naogja?") — the extractor
  // only reads what follows the verb, so the pre-verbal EB was lost →
  // generic → answered about the LAST SHOWN property (13:12 bug: client
  // asked 76 after a presentation of 48/41, got EB 41's Ѓорче Петров
  // landmark). The prefix must yield the trailing EB as the place.
  assert.deepEqual(detectWhereIs('ovoj 76 kade se naogja ?'), { place: '76', generic: false });
  assert.deepEqual(detectWhereIs('OVOJ 76 KADE SE NAOGJA?'), { place: '76', generic: false });
  assert.deepEqual(detectWhereIs('ovoj stan 76 kade se naogja?'), { place: '76', generic: false });
  assert.deepEqual(detectWhereIs('toj 89 kade e?'), { place: '89', generic: false });
  assert.deepEqual(detectWhereIs('а 76 каде се наоѓа?'), { place: '76', generic: false });
  assert.deepEqual(detectWhereIs('станот 41 каде е?'), { place: '41', generic: false });
  // …while a bare determiner with no number stays generic
  assert.deepEqual(detectWhereIs('kade e toj?'), { place: '', generic: true });
  assert.deepEqual(detectWhereIs('ovoj stan kade se naogja?'), { place: '', generic: true });
  // Verb-family tolerance: doubled-vowel typos and person endings must consume
  // the verb so a trailing property-type word stays generic (regression: the
  // old single-form verb list left "naogjaa stanot" as a fake place name).
  assert.deepEqual(detectWhereIs('kade se naogjaa stanot?'), { place: '', generic: true });
  assert.deepEqual(detectWhereIs('kade se naogjaat?'), { place: '', generic: true });
  assert.equal(detectWhereIs('DALI E SEUSTE DOSTAPEN ?'), undefined); // visit-interest stays intact
  // EB number: "каде е 89?" / "каде е број 89" — resolved by getByEb in the handler
  assert.deepEqual(detectWhereIs('каде се наоѓа 89'), { place: '89', generic: false });
  assert.deepEqual(detectWhereIs('каде е 89'), { place: '89', generic: false });
  assert.deepEqual(detectWhereIs('каде се наоѓа 89?'), { place: '89', generic: false });
  assert.deepEqual(detectWhereIs('КАДЕ Е 89'), { place: '89', generic: false });
  assert.deepEqual(detectWhereIs('kade e 89'), { place: '89', generic: false });
  assert.deepEqual(detectWhereIs('kade se naogja 89'), { place: '89', generic: false });
  // verb-family tolerance: doubled-vowel typo ("наогjaa"), 3pl ending, and a
  // greeting prefix must NOT swallow the EB number into a fake place name —
  // this is the exact production regression "zdravo kade se naogjaa 76 ?".
  assert.deepEqual(detectWhereIs('kade se naogjaa 76'), { place: '76', generic: false });
  assert.deepEqual(detectWhereIs('zdravo kade se naogjaa 76 ?'), { place: '76', generic: false });
  assert.deepEqual(detectWhereIs('kade se naogjaat 76'), { place: '76', generic: false });
  assert.deepEqual(detectWhereIs('каде се наоѓаат 76'), { place: '76', generic: false });
  // with prefixes: "број", "евидентен број", "еб"
  assert.deepEqual(detectWhereIs('каде е број 89'), { place: '89', generic: false });
  assert.deepEqual(detectWhereIs('каде е евидентен број 89'), { place: '89', generic: false });
  assert.deepEqual(detectWhereIs('каде се наоѓа евидентен број 89'), { place: '89', generic: false });
  assert.deepEqual(detectWhereIs('kade e broj 89'), { place: '89', generic: false });
  assert.deepEqual(detectWhereIs('каде е еб 89'), { place: '89', generic: false });
});

test('detectExactAddressAsk: recognizes exact-address wording for the handler privacy ladder', () => {
  // the user's exact phrasings, both scripts
  assert.equal(detectExactAddressAsk('potocno koja ulica ?'), true);
  assert.equal(detectExactAddressAsk('tocno koja adresa'), true);
  assert.equal(detectExactAddressAsk('точно која адреса?'), true);
  assert.equal(detectExactAddressAsk('поточно која улица?'), true);
  assert.equal(detectExactAddressAsk('потoчно која улица'), true);
  assert.equal(detectExactAddressAsk('на која адреса е?'), true);
  assert.equal(detectExactAddressAsk('na koja adresa e ?'), true);
  assert.equal(detectExactAddressAsk('каде е точната адреса?'), true);
  assert.equal(detectExactAddressAsk('kade e tocnata lokacija ?'), true);
  assert.equal(detectExactAddressAsk('каде точно?'), true);
  assert.equal(detectExactAddressAsk('kade tocno ?'), true);
  assert.equal(detectExactAddressAsk('кажи ми ја адресата'), true);
  // NOT exact-address asks — regular where-is and ordinary traffic stay intact
  assert.equal(detectExactAddressAsk('каде е Палома Бјанка?'), false);
  assert.equal(detectExactAddressAsk('kade se naoga toj stan ?'), false);
  assert.equal(detectExactAddressAsk('каде е станот?'), false);
  assert.equal(detectExactAddressAsk('zdravo, kako si?'), false);
  assert.equal(detectExactAddressAsk('колку чини?'), false);
  // insistence patterns — "moram da znam kade e" / "za da se odlucam"
  assert.equal(detectExactAddressAsk('moram da znam kade e'), true);
  assert.equal(detectExactAddressAsk('moram da znam kade e, za da se odlucam'), true);
  assert.equal(detectExactAddressAsk('moram da znam kade e za da se odlucam'), true);
  assert.equal(detectExactAddressAsk('treba da znam kade e'), true);
  assert.equal(detectExactAddressAsk('moram da znam kade se naogja'), true);
  assert.equal(detectExactAddressAsk('mora da znam kade e'), true);
  assert.equal(detectExactAddressAsk('морам да знам каде е'), true);
  assert.equal(detectExactAddressAsk('треба да знам каде е'), true);
  assert.equal(detectExactAddressAsk('за да се одлучам'), true);
  assert.equal(detectExactAddressAsk('za da se odlucam'), true);
});

test('detectService: "ми треба стан" without a marker is UNKNOWN — never assumed buy', () => {
  // "MI TREBA STANCE" does NOT say buy or rent — Lina must ask the intent
  // question, not claim the client wants to buy.
  assert.equal(detectService('ми треба мало станче'), undefined);
  assert.equal(detectService('MI TREBA MALO STANCE'), undefined);
  assert.equal(detectService('барам стан во Центар'), undefined);
  assert.equal(detectService('sakam stan vo Centar'), undefined);
  assert.equal(detectService('need an apartment in centar'), undefined);
  // explicit markers still win
  assert.equal(detectService('ми треба стан под кирија'), 'rent');
  assert.equal(detectService('барам стан за изнајмување'), 'rent');
  assert.equal(detectService('сакам да купам стан'), 'buy');
  assert.equal(detectService('sakam da kupam stan'), 'buy');
  // the answers to the intent question — both scripts
  assert.equal(detectService('ЗА КУПУВАЊЕ'), 'buy');
  assert.equal(detectService('ZA KUPUVANJE'), 'buy');
  assert.equal(detectService('ЗА ИЗНАЈМУВАЊЕ'), 'rent');
  assert.equal(detectService('ZA IZNAJMUVANJE'), 'rent');
  // no need/want word -> still unknown
  assert.equal(detectService('имате ли стан во Центар?'), undefined);
});

test('detectBedrooms: numbers and word forms', () => {
  // spalni (bedrooms) → room count (bedrooms + 1)
  assert.equal(detectBedrooms('2 spalni'), 3);  // 2 bedrooms → 3-room
  assert.equal(detectBedrooms('2 sobi'), 2);     // 2 rooms → 2-room
  // Room-type words → room count (direct)
  assert.equal(detectBedrooms('двособен стан'), 2);
  assert.equal(detectBedrooms('една соба'), 1);
  assert.equal(detectBedrooms('три соби'), 3);
  assert.equal(detectBedrooms('4 sobni'), 4);
  assert.equal(detectBedrooms('zdravo'), undefined);
});

test('detectBedrooms: BARE funnel answers — "EDNA" / "2" after "колку спални?" (the [13:44] loop)', () => {
  // The funnel asked "Колку спални соби би биле идеални?" — the client answers
  // with the number word ALONE, no noun. Room-count convention kept: 1 спална → 2-собен.
  assert.equal(detectBedrooms('EDNA'), 2);
  assert.equal(detectBedrooms('една'), 2);
  assert.equal(detectBedrooms('dve'), 3);
  assert.equal(detectBedrooms('ДВЕ'), 3);
  assert.equal(detectBedrooms('tri'), 4);
  assert.equal(detectBedrooms('3'), 4);
  assert.equal(detectBedrooms('2'), 3);
  // NOT a bedroom answer: type word present, budget present, size, or long text
  assert.equal(detectBedrooms('EDNA GARSONJERA'), 1);  // garsonjera branch wins (quantity, not an answer)
  assert.equal(detectBedrooms('EDNA DO 250 EVRA'), undefined); // budget → not an answer
  assert.equal(detectBedrooms('stan so edna spalna'), 2); // noun form unchanged
  assert.equal(detectBedrooms('edna i pol spalni'), undefined); // range/half words keep old behavior
});

test('detectBedroomsRange: noun-less flexible ranges → ROOMS band ([09:17] transcript)', () => {
  // THE [09:17] BUG SHAPE: one multi-line message — the range AND the budget
  // share the breath. Budget digits must not veto the range (the ends are
  // single words; 140000 can never be an end).
  assert.deepEqual(detectBedroomsRange('edna ili dve\ndo 140000'), { min: 2, max: 3 });
  assert.deepEqual(detectBedroomsRange('edna ili dve'), { min: 2, max: 3 });
  assert.deepEqual(detectBedroomsRange('moze i so edna , a moze i so dve'), { min: 2, max: 3 });
  assert.deepEqual(detectBedroomsRange('една или две'), { min: 2, max: 3 });
  assert.deepEqual(detectBedroomsRange('1 ili 2'), { min: 2, max: 3 });
  assert.deepEqual(detectBedroomsRange('dve ili tri spalni'), { min: 3, max: 4 });
  assert.deepEqual(detectBedroomsRange('2 ili 3 sobi'), { min: 2, max: 3 });
  assert.deepEqual(detectBedroomsRange('dve ili tri spalni, zavisi'), { min: 3, max: 4 });
  assert.deepEqual(detectBedroomsRange('i so edna i so dve'), { min: 2, max: 3 });
});

test('detectBedroomsRange: NOT a range — vetoes and non-fires', () => {
  // Minimum ranges keep the floor-semantics detector ("at least" has no top).
  assert.equal(detectBedroomsRange('dve najmalku ili tri'), undefined);
  assert.equal(detectBedroomsRange('DVE NAJMALCE ILI TRI'), undefined);
  // Property-type noun without a bedroom noun = a QUANTITY of apartments.
  assert.equal(detectBedroomsRange('eden ili dva stana'), undefined);
  assert.equal(detectBedroomsRange('edna ili dve garsonjeri'), undefined);
  // ...but with an explicit спални noun the type word is the search subject.
  assert.deepEqual(detectBedroomsRange('stan so edna ili dve spalni'), { min: 2, max: 3 });
  // Size units are квадратура context.
  assert.equal(detectBedroomsRange('edna ili dve do 80 m2'), undefined);
  // No connector, no range; same number twice is a quantity, not a band.
  assert.equal(detectBedroomsRange('dve spalni'), undefined);
  assert.equal(detectBedroomsRange('i toa i toa'), undefined);
  assert.equal(detectBedroomsRange('edna'), undefined);
  // extractSlots: a range fills bedroomsMin/Max and never bedrooms.
  const s = extractSlots('edna ili dve');
  assert.equal(s.bedrooms, undefined);
  assert.deepEqual({ min: s.bedroomsMin, max: s.bedroomsMax }, { min: 2, max: 3 });
  // buildEvent: a range satisfies the bedrooms criterion (with the transcript
  // budget riding the same message).
  const ev = buildEvent('discovery', { service: 'buy', location: 'Аеродром', bedroomsMin: 2, bedroomsMax: 3, budget: '140000' });
  assert.equal(ev.type, 'SEARCH_REQUESTED');
  const ev2 = buildEvent('discovery', { service: 'buy', location: 'Аеродром', bedroomsMin: 2, bedroomsMax: 3 });
  assert.equal(ev2.type, 'DETAILS_PROVIDED', 'range without budget stays discovery (budget still asked)');
});

test('detectBedrooms: "спални" word forms count — spalni = bedrooms, +1 for room count', () => {
  // спални (bedrooms) → room count (bedrooms + 1)
  assert.equal(detectBedrooms('DVE SPALNI ОБАВЕЗНО А МОЖЕ И ТРИ'), 3);  // 2 bedrooms → 3-room
  assert.equal(detectBedrooms('dve spalni'), 3);
  assert.equal(detectBedrooms('две спални'), 3);
  assert.equal(detectBedrooms('три спални'), 4);    // 3 bedrooms → 4-room
  assert.equal(detectBedrooms('една спална'), 2);   // 1 bedroom → 2-room
  assert.equal(detectBedrooms('четири спални'), 5); // 4 bedrooms → 5-room
});

test('detectBedrooms: MINIMUM ranges — "dve najmalku ili tri" (the 23:57 re-ask loop)', () => {
  // The 23:57 transcript: "DVE NAJMALCE ILI TRI" after the спални ask — the
  // noun-less bare branch capped at 1–3 words, so the 4-word minimum range
  // fell through and the bedrooms question re-asked. A quantifier-marked
  // range is still a short funnel answer → its own word ceiling.
  assert.equal(detectBedrooms('DVE NAJMALCE ILI TRI'), 3);   // 2–3 спални → 3-собен floor
  assert.equal(detectBedrooms('dve najmalku ili tri'), 3);
  assert.equal(detectBedrooms('najmalku dve ili tri'), 3);   // quantifier-first order
  assert.equal(detectBedrooms('dve najmalku'), 3);           // quantifier alone
  assert.equal(detectBedrooms('dve najmalku, mozda tri'), 3);// comma tail rides the same ceiling
  // The range branch keeps the floor (LOWER bound) when a noun is present.
  assert.equal(detectBedrooms('dve najmalku ili tri spalni'), 3);
  // Guards intact: the NOUN path still owns noun-bearing sentences (criteria
  // in them ride along), quantifier or not.
  assert.equal(detectBedrooms('sakam stan so dve spalni najmalku vo centar'), 3);
  assert.equal(detectBedrooms('dve spalni najmalku'), 3);    // noun+quantifier no range
});

test('detectExactAddressAsk: verb-second "koja adresa ima 88" (V16K11 live)', () => {
  // Live enrichment row: "koja adresa ima 88. ?" fired NOTHING and the
  // multi-line variant flipped to location-confirm (neighborhood-only answer,
  // the street ask skipped). The verb-second arm now owns both.
  assert.equal(detectExactAddressAsk('koja adresa ima 88. ?'), true);
  assert.equal(detectExactAddressAsk('која адреса има 88 ?'), true);
  // Pre-existing pins stay: koja-e-adresata order, kade-tocno family.
  assert.equal(detectExactAddressAsk('koja e adresata na 57'), true);
  assert.equal(detectExactAddressAsk('dali e vo skopjanka?'), false);
});

test('detectResultSetQuestion: the 23:59 inventory ask, not a feature question', () => {
  // "SAMO OVIE DVA STANA GI IMATE SO DVE ILI TRI SPALNI ?" — about the RESULTS
  // just shown; answerable from the feed, never the owner-consult line.
  assert.equal(detectResultSetQuestion('SAMO OVIE DVA STANA GI IMATE SO DVE ILI TRI SPALNI ?'), true);
  assert.equal(detectResultSetQuestion('ovie stana gi imate so dve spalni?'), true);
  assert.equal(detectResultSetQuestion('колку такви имате со три соби?'), true);
  assert.equal(detectResultSetQuestion('tezi so dve spalni ?'), true);
  // NOT a set question: a definite-singular property (feature lane), no size
  // predicate, or not a question at all.
  assert.equal(detectResultSetQuestion('ovoj stan ima dve spalni?'), false); // singular anchor
  assert.equal(detectResultSetQuestion('stanot so dve spalni?'), false);      // singular anchor
  assert.equal(detectResultSetQuestion('ovie se dobri'), false);              // no size predicate
  assert.equal(detectResultSetQuestion('ovie stana so dve spalni'), false);   // no question mark
});

test('detectBedrooms: "мало станче"/"гарсоњера" is a 1-bedroom request (explicit wins)', () => {
  assert.equal(detectBedrooms('ми треба мало станче'), 1);
  assert.equal(detectBedrooms('MI TREBA MALO STANCE'), 1);
  assert.equal(detectBedrooms('мала гарсоњера'), 1);
  assert.equal(detectBedrooms('garsonjera'), 1);
  // an explicit bedroom mention overrides the small-word heuristic
  assert.equal(detectBedrooms('мало станче со 2 спални'), 3);  // 2 bedrooms → 3-room
  assert.equal(detectBedrooms('zdravo'), undefined);
});

test('detectBedrooms: the NEUTER -но room-type form is recognised everywhere (the [20:01] capture)', () => {
  // "DVOSOBNO DO 100.000" — the client named the room count in the same message
  // as the budget, and the funnel still re-asked «за колку спални соби…?»
  // because only the masculine -ен and feminine -на forms were listed. The
  // neuter -но is a normal telegraphic spec; all four forms must match.
  assert.equal(detectBedrooms('DVOSOBNO DO 100.000'), 2);
  assert.equal(detectBedrooms('двособно до 100.000'), 2);
  assert.equal(detectBedrooms('dvosoben'), 2);
  assert.equal(detectBedrooms('dvosobna'), 2);
  assert.equal(detectBedrooms('ednosobno'), 1);
  assert.equal(detectBedrooms('еднособно'), 1);
  assert.equal(detectBedrooms('трисобно'), 3);
  assert.equal(detectBedrooms('трособно'), 3);
  assert.equal(detectBedrooms('trisobno do 120000'), 3);
  assert.equal(detectBedrooms('trosobno'), 3);
  assert.equal(detectBedrooms('chetirisobno do 200000'), 4);
  assert.equal(detectBedrooms('четирисобно'), 4);
  // SPLIT / HYPHENATED STEMS — the same spec typed with a separator
  // ("DVO SOBNO", "dvo-sobno") and a mixed-script stem ("DVOСОБНО").
  assert.equal(detectBedrooms('DVO SOBNO DO 100.000'), 2);
  assert.equal(detectBedrooms('dvo-sobno do 100000'), 2);
  assert.equal(detectBedrooms('DVOСОБНО'), 2);
  assert.equal(detectBedrooms('едно собно'), 1);
  assert.equal(detectBedrooms('tri sobni'), 3);
  assert.equal(detectBedrooms('chetiri sobno'), 4);
  // The room-count convention holds for the new form: dvosobno = 2 rooms
  // (feed "2-собен"), never 2 bedrooms → 3 rooms.
  assert.equal(detectBedrooms('trisobno'), 3);
  assert.notEqual(detectBedrooms('trosobno'), 4);
});

test('detectBudget: currencies, илјади, and no false positives', () => {
  assert.equal(detectBudget('do 80.000 evra'), '80000');
  assert.equal(detectBudget('до 80 000 евра'), '80000');
  assert.equal(detectBudget('80 илјади евра'), '80000');
  assert.equal(detectBudget('do 2500 евра'), '2500');
  assert.equal(detectBudget('40 KVADRATI, DO 500 EVRA'), '500'); // Latin currency + sqm side by side
  // A SIZE IS NOT MONEY (the [05:20] field capture): «околу 100 квадрати» set a
  // 100-euro cap beside the 100 м², and every later pool query filtered on it —
  // the answer became «нема деловни простори од 126 м² до 100 евра месечно».
  assert.equal(detectBudget('okolu 100 kvadrati'), undefined);
  assert.equal(detectBudget('ОКОЛУ 100 КВАДРАТИ'), undefined);
  assert.equal(detectBudget('okolu 100 m2'), undefined);
  assert.equal(detectBudget('do 100 м²'), undefined);
  // The k shorthand (LLM-down path): "do 120k" was slotted as a 120 EUR
  // budget and the hard filter emptied every search — the multiplier arms.
  assert.equal(detectBudget('ke kupam dvosoben stan aerodrom do 120k'), '120000');
  assert.equal(detectBudget('do 120k evra'), '120000');
  assert.equal(detectBudget('do 120 k evra'), '120000');
  assert.equal(detectBudget('baram garsonjera do 100k'), '100000');
  assert.equal(detectBudget('stan do 80 hiljadi'), '80000');
  // the k glued to a unit word is a UNIT, not a multiplier
  assert.equal(detectBudget('do 120 km'), '120'); // cap word + no currency: pre-k behavior preserved
  assert.equal(detectBudget('2 spalni vo Centar'), undefined);
  assert.equal(detectBudget('petok vo 18:30'), undefined);
  assert.equal(detectBudget('078/914 196'), undefined);
  assert.equal(detectBudget('godina 2025 gradba'), undefined);
  assert.equal(detectBudget('zdravo'), undefined);
});

test('detectBudget: a cap word (до/околу/под) marks a price even WITHOUT currency — "bilo kade do 250"', () => {
  // The rent budget "250" has no currency word — the cap word "до" makes it a
  // price, never an Евидентен број. Cyrillic AND Latin cap words (JS \b never
  // binds around Cyrillic, so the Unicode-aware lookbehind is what makes
  // "каде до 250" match).
  assert.equal(detectBudget('bilo kade do 250'), '250');
  assert.equal(detectBudget('bilo kade до 250'), '250');
  assert.equal(detectBudget('околу 250'), '250');
  assert.equal(detectBudget('pod 250'), '250');
  assert.equal(detectBudget('okolu 250'), '250');
  // sanity floor: "до 3 соби" is a bedroom count, never a 3€ budget
  assert.equal(detectBudget('до 3 соби'), undefined);
  assert.equal(detectBudget('do 3 sobi'), undefined);
  // a bare small number (no cap word) is still NOT a budget — "sifra 62"
  // stays an Евидентен број reference, not a 62€ price
  assert.equal(detectBudget('sifra 62'), undefined);
  assert.equal(detectBudget('bilo kade 250'), undefined);
});

test('detectSuggestAlternatives: "predlozi mi" / "drugi lokaciii" ask for alternatives, not a repeat', () => {
  assert.equal(detectSuggestAlternatives('predlozi mi'), true);
  assert.equal(detectSuggestAlternatives('предложи ми'), true);
  assert.equal(detectSuggestAlternatives('drugi lokaciii'), true);
  assert.equal(detectSuggestAlternatives('други локации'), true);
  assert.equal(detectSuggestAlternatives('da, predlozi mi nesto drugo'), true);
  assert.equal(detectSuggestAlternatives('pokazi drugi opcii'), true);
  // an EB query or a location search is NOT an alternatives request
  assert.equal(detectSuggestAlternatives('sifra 62'), false);
  assert.equal(detectSuggestAlternatives('kolkava e cenata za 78?'), false);
  assert.equal(detectSuggestAlternatives('zdravo'), false);
});

test('detectAnywhere: "bilo kade" means no location preference', () => {
  assert.equal(detectAnywhere('pa bilo kade'), true);
  assert.equal(detectAnywhere('bilo kade do 250'), true);
  assert.equal(detectAnywhere('било каде'), true);
  assert.equal(detectAnywhere('каде било'), true);
  assert.equal(detectAnywhere('kade bilo'), true);
  assert.equal(detectAnywhere('anywhere'), true);
  assert.equal(detectAnywhere('секаде'), true);
  // a where-is question is NOT anywhere
  assert.equal(detectAnywhere('каде е Палома Бјанка?'), false);
  assert.equal(detectAnywhere('vo karpos'), false);
  // THE [23:47] CAPTURE — a one-word dismissal + the place adverb (and the bare
  // dismissal, which is an ANSWER to "во кој дел од градот?"). Without these the
  // funnel re-asked the neighbourhood the client had just released.
  assert.equal(detectAnywhere('NEBITNO KADE'), true);
  assert.equal(detectAnywhere('nebitno kade'), true);
  assert.equal(detectAnywhere('небитно каде'), true);
  assert.equal(detectAnywhere('NEBITNO'), true, 'the bare answer to the location question');
  assert.equal(detectAnywhere('небитно ми е каде'), true);
  assert.equal(detectAnywhere('nebitno mi e kaj'), true);
  // [23:48] — "BILO KOJA" answered the населба question with the noun ELIDED.
  // The grammar is the wh-word + било (either order), all inflections: without
  // the "која" spelling the most common answer was unrecognised and the funnel
  // asked for a neighbourhood a second time.
  assert.equal(detectAnywhere('BILO KOJA'), true);
  assert.equal(detectAnywhere('bilo koja'), true);
  assert.equal(detectAnywhere('bilo koja naselba'), true);
  assert.equal(detectAnywhere('koja bilo'), true);
  assert.equal(detectAnywhere('било кое'), true);
  assert.equal(detectAnywhere('било кои'), true);
  assert.equal(detectAnywhere('SEEDNO'), true);
  // …but a bare dismissal that RELEASES A DIFFERENT CRITERION keeps its lane:
  // these are size/price waivers, not "any area is fine".
  assert.equal(detectAnywhere('nebitno mi e kolku sobi'), false);
  assert.equal(detectAnywhere('небитно колку е цената'), false);
  assert.equal(detectAnywhere('небитно колку е голем станот'), false);
  // …and "any" + a PROPERTY noun is "any house/apartment", not "any area":
  // releasing the type says nothing about where it should stand.
  assert.equal(detectAnywhere('bilo koja kukja'), false);
  assert.equal(detectAnywhere('bilo koj stan'), false);
  assert.equal(detectAnywhere('bilo koja cena'), false);
});

test('anywhere grammar: the whole slot space, not the sentences that happened to be captured', () => {
  // Built in grammar.ts from WORD CLASSES (adverb / wh+било / predicate / place
  // noun), so a phrasing nobody has typed yet still lands. This matrix is the
  // grammar itself: if a slot stops composing, one of these fails.
  const releases = [
    // ADV — self-sufficient
    'секаде', 'насекаде', 'каде и да е', 'kaj i da e', 'где да е', 'kade da e',
    'во секоја населба', 'vo sekoja naselba', 'во секој дел', 'po cel grad',
    'низ целиот град', 'anywhere', 'wherever',
    // BILO + WH (+ noun), both orders
    'било која населба', 'bilo koja naselba', 'koja bilo naselba',
    'koja i da e naselba', 'било кој дел', 'koi bilo', 'bilo koe', 'koja bilo',
    // PRED (+ optional preposition + place noun)
    'нема врска каде', 'nema vrska kade', 'сеедно каде', 'seedno kade',
    'se e ednakvo', 'не ми е гајле каде', 'ne mi e gajle kade',
    'не сум ограничен на населба', 'bez ogranicuvanje', 'без преференца',
    'населбата не е битна',
    // the bare ANSWER shapes
    'NEBITNO', 'NEBITNO KADE', 'BILO KOJA', 'SEEDNO', 'свеедно', 'sveedno',
    // DIALECT / Serbian-influenced spellings, and the quantifier slot over a
    // noun we never enumerated ("во секоја општина") — generated, not listed.
    'svejedno', 'свеједно', 'није битно', 'nije bitno', 'kako god', 'како год',
    'gde god', 'kud god', 'куд год', 'bilo kud', 'sve jedno', 'које било',
    'во секоја општина', 'vo sekoja opstina',
    // ONE-KEY TYPOS of the bare dismissal (fuzzyHasToken, edit distance 1) —
    // no capture needed to teach each misspelling.
    'nebitnno', 'nebinto', 'seadno', 'nebitnoo',
  ];
  for (const t of releases) assert.equal(detectAnywhere(t), true, `release not recognised: ${t}`);
  // A dismissal that NAMES ANOTHER CRITERION (or a real place question) must not
  // release the area: price, the property TYPE, size, a named neighbourhood, or
  // "каде е X?".
  const others = [
    'bilo koja cena', 'bilo koj stan', 'bilo koja kukja',
    'небитно колку соби', 'nebitno kolku sobi', 'небитно колку е цената',
    'во Центар', 'vo karpos', 'каде е Палома Бјанка?',
    'kade e najbliskiot market?', 'каде е Клинички центар',
    'sakam stan do 60000', 'kolku e kirijata?',
    'не сум ограничен на квадратура',   // a SIZE release, not the area
  ];
  for (const t of others) assert.equal(detectAnywhere(t), false, `false positive: ${t}`);
});

test('detectNearCenter: the "vo blizina na centar" family (23:08 transcript)', () => {
  // The transcript phrase that started the near-center protocol
  assert.equal(detectNearCenter('vo blizina na centar sto imas'), true);
  assert.equal(detectNearCenter('ВО БЛИЗИНА НА ЦЕНТАР'), true);
  // Hand-back forms — the client lets Lina choose the ring
  assert.equal(detectNearCenter('okolu centar'), true);
  assert.equal(detectNearCenter('blisku do centar'), true);
  assert.equal(detectNearCenter('sto poblisku do centar'), true);
  assert.equal(detectNearCenter('najblisku do centar'), true);
  // Cyrillic
  assert.equal(detectNearCenter('во близина на центарот'), true);
  assert.equal(detectNearCenter('околу центар'), true);
  // NOT near-center: a plain Центар search must stay a Центар search
  assert.equal(detectNearCenter('sakam stan vo centar'), false);
  assert.equal(detectNearCenter('drugo nesto vo centar'), false);
  assert.equal(detectNearCenter('zdravo'), false);
  // Ring list sanity: the center border, in ladder order. Kapistec rides the
  // ring too (the [02:01] contract: near-center covers all four).
  assert.deepEqual(CENTER_RING, ['Карпош', 'Аеродром', 'Кисела Вода', 'Капиштец']);
});

test('detectRingElimination: "ne sakam kisela voda" shrinks the ring', () => {
  assert.equal(detectRingElimination('ne sakam kisela voda'), 'Кисела Вода');
  assert.equal(detectRingElimination('ne sakam karpos'), 'Карпош');
  assert.equal(detectRingElimination('bez aerodrom'), 'Аеродром');
  assert.equal(detectRingElimination('не сакам Кисела Вода'), 'Кисела Вода');
  assert.equal(detectRingElimination('ne vo karpos'), 'Карпош');
  // Eliminating Центар itself is meaningless — only ring areas matter
  assert.equal(detectRingElimination('ne centar'), 'Центар');
  // Non-eliminations
  assert.equal(detectRingElimination('sakam karpos'), undefined);
  assert.equal(detectRingElimination('drugo nesto'), undefined);
  assert.equal(detectRingElimination('zdravo'), undefined);
});

test('detectSizeWaived: "nebitni se spalnite" — the fused-negative waiver (13:53 Влае bug)', () => {
  // The exact transcript line + both scripts + word orders
  assert.equal(detectSizeWaived('nebitni se spalnite'), true);
  assert.equal(detectSizeWaived('небитни се спалните'), true);
  assert.equal(detectSizeWaived('spalnite nebitni se'), true);
  assert.equal(detectSizeWaived('spalnite mi se nebitni'), true);
  assert.equal(detectSizeWaived('nebitno e'), true);
  assert.equal(detectSizeWaived('nebitni se sobite'), true);
  // 21:40 transcript: bare fused negation and subject-less negation — both
  // used to MISS (grammar demanded a verb / a ми-ni clitic) and the funnel
  // re-asked bedrooms three times.
  assert.equal(detectSizeWaived('NEBITNO'), true);
  assert.equal(detectSizeWaived('небитно'), true);
  assert.equal(detectSizeWaived('ne e bitno kolkju spalni'), true);
  assert.equal(detectSizeWaived('ne e bitno'), true);
  // still NOT waivers: an actual bedroom count, or the word inside a sentence
  // that says the opposite (positive adjective with its own slot)
  assert.equal(detectSizeWaived('minimum 2 spalni'), false);
  assert.equal(detectSizeWaived('dve spalni'), false);
  assert.equal(detectSizeWaived('bitno e da e do 100000'), false);
  assert.equal(detectSizeWaived('edna spalna e bitno'), false);
  // pre-existing forms keep working
  assert.equal(detectSizeWaived('ne mi se bitni spalni'), true);
  assert.equal(detectSizeWaived('goleminata ne mi e bitna'), true);
  assert.equal(detectSizeWaived('bilo kolku spalni'), true);
  // NOT waivers: an actual bedroom count, or unrelated negation
  assert.equal(detectSizeWaived('minimum 2 spalni'), false);
  assert.equal(detectSizeWaived('dve spalni'), false);
  assert.equal(detectSizeWaived('bitno e da e do 100000'), false);
  // ── Gemini sweep 2026-09-23 (data/hardening/size-waived.json, 30 phrases) ──
  // Gap shapes: care-verbs, indifference synonyms, shrug endings, seedno
  // typos, dismissal-with-topic, noun-first plain adjective, fuzz typos.
  assert.equal(detectSizeWaived('ne me zanimaat spalnite'), true);
  assert.equal(detectSizeWaived('пак ќе кажам не ме занимаат спалните'), true);
  assert.equal(detectSizeWaived('ne go ogranicuvam brojot na spalni'), true);
  assert.equal(detectSizeWaived('seedno mi e za spalniti'), true);
  assert.equal(detectSizeWaived('свеено ми е за спалните'), true);
  assert.equal(detectSizeWaived('seeno mi e kolku spalnii'), true);
  assert.equal(detectSizeWaived('сите по големина ми одговараат'), true);
  assert.equal(detectSizeWaived('me zamara brojot na sobi'), true);
  assert.equal(detectSizeWaived('ne me zamara kolku spalni'), true);
  assert.equal(detectSizeWaived('ne e presudno kolku spani ima'), true);
  assert.equal(detectSizeWaived('nema veze spalnite'), true);
  assert.equal(detectSizeWaived('ne pravam problem za sobite'), true);
  assert.equal(detectSizeWaived('ne bitno'), true);
  assert.equal(detectSizeWaived('nebitnoоо'), true);
  assert.equal(detectSizeWaived('nebitnoo'), true);
  assert.equal(detectSizeWaived('rekav nebitnoоо za sobi'), true);
  assert.equal(detectSizeWaived('bilo kolkav'), true);
  assert.equal(detectSizeWaived('kako sto ke bide'), true);
  assert.equal(detectSizeWaived('kako sto ke bide ?'), true);
  assert.equal(detectSizeWaived('tolku.'), true);
  assert.equal(detectSizeWaived('vaka'), true);
  assert.equal(detectSizeWaived('не е важно, kolku ima taka'), true);
  assert.equal(detectSizeWaived('како што дојде, собите не се битни'), true);
  assert.equal(detectSizeWaived('собите не се битни'), true);
  // ── 10:27 transcript family: dismissal + quantifier + verb compositions ──
  assert.equal(detectSizeWaived('NEMA VEZE KOLKU SPALNI IMA'), true);
  assert.equal(detectSizeWaived('nema veze kolkju spalni ima'), true);
  assert.equal(detectSizeWaived('nema veze kolku spalni ima'), true);
  assert.equal(detectSizeWaived('nema veze kolkju spalni'), true);
  assert.equal(detectSizeWaived('nema veze spalni ima'), true);
  assert.equal(detectSizeWaived('nema veze kolku sobi ima stanot'), true);
  // Second sweep-ring shapes (connector compositions, typo “праам“)
  assert.equal(detectSizeWaived('ne bitno kolkju'), true);
  assert.equal(detectSizeWaived('небитно колку соби'), true);
  assert.equal(detectSizeWaived('sejedno za sobite'), true);
  assert.equal(detectSizeWaived('не праам проблем за собите'), true);
  // Deliberate exclusions: anaphora and cross-family steals.
  // "за тоа" anaphora IS the size answer here: after the bedrooms ask it can
  // only point back at that ask, and a mis-waive is benign (bedrooms never
  // blocks discovery — the funnel just re-asks what is actually missing)
  // while a missed waiver loops the funnel (the 21:40 family). The tail is an
  // ENUMERATED pronoun class in grammar.ts, never a wildcard, so price tails
  // ("сеедно ми е за цената") still extract as criteria, never as a waiver.
  assert.equal(detectSizeWaived('сеедно ми е за тоа'), true);
  assert.equal(detectSizeWaived('seedno mi e za toa'), true);
  assert.equal(detectSizeWaived('сеедно ми е за цената'), false); // price tail stays a criterion
  assert.equal(detectSizeWaived('nema veze, drug pat'), false); // visit-time defer
  assert.equal(detectSizeWaived('tolku imam'), false); // 10:54 budget statement
  assert.equal(detectSizeWaived('tolku od ova'), false);
  assert.equal(detectSizeWaived('po dobra cena'), false); // cheaper-search
  assert.equal(detectSizeWaived('ne bitno ali edna spalna bi bila dobra'), false); // concession = answer
  assert.equal(detectSizeWaived('nebitno za golemina, edna spalna'), false); // concession = answer
});

test('detectAvailabilityAsk: word boundaries — compliments are NOT availability asks (22:05 bug)', () => {
  // "DOBRA LOKACIJA IMA" matched the clitic+have slot through the SUBSTRING
  // "ja ima" inside lokaciJA (no Unicode boundaries; JS \b is ASCII-only).
  // The client's compliment got the canned availability ack instead of a
  // conversational answer.
  assert.equal(detectAvailabilityAsk('DOBRA LOKACIJA IMA'), false);
  assert.equal(detectAvailabilityAsk('dobra lokacija ima ovoj stan'), false);
  assert.equal(detectAvailabilityAsk('taa ima dobra lokacija'), false);
  // "ima LI ft" — the li inside lift fired the have-ли slot
  assert.equal(detectAvailabilityAsk('stanot ima lift'), false);
  // "kadе има" — the е from каде fired the morphology copula branch
  assert.equal(detectAvailabilityAsk('kade ima parkiranje'), false);
  assert.equal(detectAvailabilityAsk('ima li podrum'), false); // feature ask, not availability
  // genuine availability asks keep firing
  assert.equal(detectAvailabilityAsk('ja imate uste?'), true);
  assert.equal(detectAvailabilityAsk('go imate uste?'), true);
  assert.equal(detectAvailabilityAsk('uste go imate?'), true);
  assert.equal(detectAvailabilityAsk('dali e dostapen?'), true);
  assert.equal(detectAvailabilityAsk('DALI 79 SE IZDAVA USTE ?'), true);
  assert.equal(detectAvailabilityAsk('dali seuste e dostapen'), true);
});

test('detectGarsonjera + extractSlots: "garsonjera mi treba" is a TYPE, not "1 спална" (19:34 bug)', () => {
  // The exact transcript line — the client named the studio category, no
  // bedroom count was ever said. The 1-room heuristic must be stripped.
  const s = extractSlots('garsonjera mi treba do 250 evra mx');
  assert.equal(s.garsonjera, true);
  assert.equal(s.bedrooms, undefined); // never fabricate "1 спална"
  assert.equal(s.budget, '250');
  // Cyrillic + both spellings
  assert.equal(extractSlots('барам гарсоњера до 200').garsonjera, true);
  assert.equal(extractSlots('MI TREBA STUDIO').garsonjera, true);
  // an EXPLICIT bedroom count survives the category mention
  assert.equal(extractSlots('garsonjera so edna spalna').bedrooms, 2); // 1 спална → 2-room
  // bare "станче" stays the SIZE heuristic (bedrooms=1, GORAN transcripts),
  // NOT the category — only garsonjera/studio are unambiguous studios
  assert.equal(extractSlots('mi treba malo stanche').garsonjera, undefined);
  assert.equal(extractSlots('mi treba malo stanche').bedrooms, 1);
});

test('detectRejection: refusal phrases', () => {
  assert.equal(detectRejection('не ми се допаѓа овој стан'), true);
  assert.equal(detectRejection('ne mi se dopaga'), true);
  assert.equal(detectRejection('сакам нешто друго'), true);
  assert.equal(detectRejection('дали е достапен 82?'), false);
  // "ne baram stan"-style type denials
  assert.equal(detectRejection('не барам стан'), true);
  assert.equal(detectRejection('ne baram stan'), true);
  assert.equal(detectRejection('не сакам стан'), true);
  assert.equal(detectRejection('не ми треба стан'), true);
  assert.equal(detectRejection('не ме интересира стан'), true);
  assert.equal(detectRejection('друго'), false); // standalone 'drugo' = 'different', not a rejection
  assert.equal(detectRejection('drugo nesto vo Aerodrom'), false); // search refinement, not rejection
  // a NEW direction is NOT a denial
  assert.equal(detectRejection('барам куќа'), false);
  assert.equal(detectRejection('сакам стан'), false);
  assert.equal(detectRejection('ми треба стан'), false);
});

test('detectBusiness + detectSqm: commercial spaces are identified without bedrooms', () => {
  assert.equal(detectBusiness('SAKAM DA IZNAJMAM DELOVEN PROSTOR VO KARPOS'), true);
  assert.equal(detectBusiness('барам канцеларија во Центар'), true);
  assert.equal(detectBusiness('имате ли локал за издавање?'), true);
  assert.equal(detectBusiness('магацин во Гази Баба'), true);
  assert.equal(detectBusiness('сакам стан во Карпош'), false);
  assert.equal(detectSqm('40 квадрати'), 40);
  assert.equal(detectSqm('од 105 м2'), 105);
  assert.equal(detectSqm('150 kvadrata'), 150);
  assert.equal(detectSqm('2 spalni'), undefined);
  assert.equal(detectSqm('zdravo'), undefined);
});

test('detectBusiness: дуќан/дукјан/продавница/ресторан are business — never answered as стан', () => {
  assert.equal(detectBusiness('ZDRAVO, MI TREBA DUKJAN POD KIRIJA'), true);
  assert.equal(detectBusiness('барам дуќан под кирија'), true);
  assert.equal(detectBusiness('sakam dukjan pod kirija'), true);
  assert.equal(detectBusiness('треба ми продавница'), true);
  assert.equal(detectBusiness('ресторан за изнајмување во Центар'), true);
  assert.equal(detectBusiness('sakam lokal pod kirija'), true);
});

test('detectHouse: куќа is a house — стан wins over a mixed mention, NO type word is undefined', () => {
  assert.equal(detectHouse('SAKAM DA KUPAM KUKJA'), true);
  assert.equal(detectHouse('сакам да купам куќа'), true);
  assert.equal(detectHouse('барам куќа под кирија'), true);
  assert.equal(detectHouse('kukja vo VIZBEGOVO'), true);
  assert.equal(detectHouse('вила на Водно'), true);
  // an apartment word wins — "куќа или стан" stays an apartment request
  assert.equal(detectHouse('сакам куќа или стан'), false);
  assert.equal(detectHouse('SAKAM STAN'), false);
  // NO property-type word -> undefined: a detail message ("DVE SPALNI…") must
  // never clobber an established куќа funnel into a стан search
  assert.equal(detectHouse('zdravo'), undefined);
  assert.equal(detectHouse('деловен простор'), undefined);
  assert.equal(detectHouse('DVE SPALNI OBAVEZNO'), undefined);
  assert.equal(detectHouse('DO 100.000'), undefined);
});

test('detectApartmentNeed: a bare place-need starts the funnel, negation does not', () => {
  assert.equal(detectApartmentNeed('ми треба стан'), true);
  assert.equal(detectApartmentNeed('MI TREBA STANCE'), true);
  assert.equal(detectApartmentNeed('ми треба мало станче'), true);
  assert.equal(detectApartmentNeed('барам стан во Центар'), true);
  assert.equal(detectApartmentNeed('SAKAM STAN'), true);
  assert.equal(detectApartmentNeed('ми треба куќа'), true);
  // negation is NOT a need
  assert.equal(detectApartmentNeed('не сакам стан'), false);
  assert.equal(detectApartmentNeed('NE SAKAM STAN'), false);
  // no place word -> not a need
  assert.equal(detectApartmentNeed('zdravo'), false);
  assert.equal(detectApartmentNeed('како си?'), false);
});

test('buildEvent: a bare "ми треба стан" routes idle -> discovery (INTENT_DECLARED, no service)', () => {
  const s = extractSlots('MI TREBA STANCE');
  assert.equal(s.service, undefined);
  assert.equal(s.need, true);
  const ev = buildEvent('idle', s);
  assert.equal(ev.type, 'INTENT_DECLARED');
  assert.equal(ev.service, undefined); // never an assumed buy
  // negated need is a DENIAL -> REJECTED (the handler pivots: what DO you want)
  const neg = extractSlots('NE SAKAM STAN');
  assert.equal(buildEvent('idle', neg).type, 'REJECTED');
});

test('extractSlots + buildEvent: a house request stays a house end-to-end', () => {
  const s = extractSlots('SAKAM DA KUPAM KUKJA VO VIZBEGOVO');
  assert.equal(s.service, 'buy');
  assert.equal(s.house, true);
  const ev = buildEvent('idle', s);
  assert.equal(ev.type, 'INTENT_DECLARED');
  assert.equal(ev.house, true);
  // a complete house set -> SEARCH_REQUESTED with house preserved
  const full = buildEvent('idle', { service: 'buy', house: true, location: 'Визбегово', bedrooms: 3, budget: '150000' });
  assert.equal(full.type, 'SEARCH_REQUESTED');
  assert.equal(full.house, true);
});

test('detectBusinessBudgetAsk: a commercial price question maps to the business budget ask', () => {
  assert.equal(BUSINESS_BUDGET_ASK_KEY, 'discovery.ask.budget.business');
  for (const t of [
    'Колку чини деловен простор во Центар?',
    'Колку е цената на локал во Карпош?',
    'Која е цената за канцеларија во Центар?',
    'ме интересира колку чини деловен простор',
    'koja e cenata na lokal vo Centar?',
    'kolku chini deloven prostor vo Centar?',
    'kolku cini deloven prostor vo Centar?',
    'kolku pari e kancelarija vo Centar?',
    'по која цена е локалот?',
    'каква е цената на дуќанот?',
    'имате ли деловен простор и колку чини?',
    'деловен простор во Центар, цена?',
  ]) {
    assert.equal(detectBusinessBudgetAsk(t), true, t);
  }
  // a type/availability request is not a budget ask, and neither is a stated budget
  assert.equal(detectBusinessBudgetAsk('имате ли деловен простор?'), false);
  assert.equal(detectBusinessBudgetAsk('барам деловен простор за изнајмување'), false);
  assert.equal(detectBusinessBudgetAsk('деловен простор до 500 евра'), false);
  // other money lanes own their questions
  assert.equal(detectBusinessBudgetAsk('колку е провизијата за локал?'), false);
  assert.equal(detectBusinessBudgetAsk('како се движат цените за локали во Центар?'), false);
  // an OPINION about the price is not an ask
  assert.equal(detectBusinessBudgetAsk('не ми се допаѓа цената на локалот'), false);
  // size/rate and residential questions never fire
  assert.equal(detectBusinessBudgetAsk('колку м² има локалот?'), false);
  assert.equal(detectBusinessBudgetAsk('колку квадрати има локалот?'), false);
  assert.equal(detectBusinessBudgetAsk('колку чини стан во Центар?'), false);
  assert.equal(detectBusinessBudgetAsk('сакам стан до ресторан'), false);
  // the code fallback names the COMMERCIAL category
  assert.match(BUSINESS_BUDGET_ASK_FALLBACK, /деловниот простор/iu);
});

test('detectBusiness: an explicit стан/куќа makes business words landmarks, not the property', () => {
  assert.equal(detectBusiness('sakam stan do kafe'), false);
  assert.equal(detectBusiness('сакам стан до ресторан'), false);
  assert.equal(detectBusiness('стан со дуќан во приземје'), false);
  assert.equal(detectBusiness('куќа со локал'), false);
  // bare weak term without need-context is not a business search either
  assert.equal(detectBusiness('дали имате кафе во близина?'), false);
});

test('buildEvent: business spaces complete with sqm, not bedrooms', () => {
  const det = buildEvent('idle', { service: 'rent', location: 'Карпош', business: true, sqm: 40, budget: '500' });
  assert.equal(det.type, 'SEARCH_REQUESTED');
  assert.equal(det.business, true);
  assert.equal(det.sqm, 40);
  // business WITHOUT sqm stays DETAILS_PROVIDED
  const partial = buildEvent('idle', { service: 'rent', location: 'Карпош', business: true });
  assert.equal(partial.type, 'DETAILS_PROVIDED');
  // residential still needs bedrooms
  const res = buildEvent('idle', { service: 'rent', location: 'Карпош', bedrooms: 2, budget: '500' });
  assert.equal(res.type, 'SEARCH_REQUESTED');
});

test('detectAgreement: exits the exhausted dead-end, never misfires on questions', () => {
  assert.equal(detectAgreement('ДОБРО'), true);
  assert.equal(detectAgreement('KONTAKTIRAJ ME'), true);
  assert.equal(detectAgreement('во ред'), true);
  assert.equal(detectAgreement('ok'), true);
  assert.equal(detectAgreement('дали е достапен 82?'), false); // "да" inside "дали"
  assert.equal(detectAgreement('STO IMAS VO KARPOS ?'), false);
  assert.equal(detectAgreement('НЕ САКАМ'), false);
  // 'moze' as a criteria modifier ('can be bigger'), NOT agreement
  assert.equal(detectAgreement('moze i pogolem'), false);
  assert.equal(detectAgreement('moze 2 spalni'), false);
  assert.equal(detectAgreement('moze i poevtino'), false);
  assert.equal(detectAgreement('moze i pomalku'), false);
  assert.equal(detectAgreement('може поголем'), false);
  // 'moze' alone or with 'da' IS agreement
  assert.equal(detectAgreement('moze'), true);
  assert.equal(detectAgreement('moze da'), true);
  assert.equal(detectAgreement('може'), true);
  assert.equal(detectAgreement('може да'), true);
});

test('detectAgreement: the openness family answers Lina\'s "Дали сте отворени…?" question', () => {
  // The client repeating LINA'S OWN WORDS back is a confirmation — both
  // scripts, both genders, with/without "jas", bare one-word answers.
  assert.equal(detectAgreement('otvoren sum'), true);
  assert.equal(detectAgreement('ОТВОРЕН СУМ'), true);
  assert.equal(detectAgreement('otvorena sum'), true);
  assert.equal(detectAgreement('jas sum otvoren'), true);
  assert.equal(detectAgreement('Јас сум отворена'), true);
  assert.equal(detectAgreement('otvoren'), true);
  assert.equal(detectAgreement('отворена'), true);
  assert.equal(detectAgreement('spremna sum'), true);
  assert.equal(detectAgreement('спреман сум'), true);
  assert.equal(detectAgreement('podgotven sum'), true);
  assert.equal(detectAgreement('подготвена сум'), true);
  // Negated openness is a REFUSAL, never agreement
  assert.equal(detectAgreement('ne sum otvoren'), false);
  assert.equal(detectAgreement('НЕ СУМ ОТВОРЕНА'), false);
  assert.equal(detectAgreement('ne spremna'), false);
  // Unrelated words containing the stems stay clean
  assert.equal(detectAgreement('otvorena vrata'), false);
  assert.equal(detectAgreement('spremni parici'), false);
});

test('detectVisitInterest: "кога може да се погледне" / "дали е достапен" / "сакам да ја видам" are visit interest', () => {
  assert.equal(detectVisitInterest('KOGA BI MOZELO DA SE POGLEDNE STANOT ?'), true);
  assert.equal(detectVisitInterest('Кога би можело да се погледне станот?'), true);
  assert.equal(detectVisitInterest('DALI E SEUSTE DOSTAPEN ?'), true);
  assert.equal(detectVisitInterest('Dail e dostapen seuste ?'), true); // transposed l/i typo
  assert.equal(detectVisitInterest('Дали е достапен имотот?'), true);
  assert.equal(detectVisitInterest('Sakam da ja vidam 78'), true);
  assert.equal(detectVisitInterest('сакам да ја видам'), true);
  assert.equal(detectVisitInterest('organizirajte poseta'), true);
  assert.equal(detectVisitInterest('organiziraj'), true);
  assert.equal(detectVisitInterest('организирај'), true);
  assert.equal(detectVisitInterest('да, сакам да организираме посета'), true);
  // the bare "договори ми" / "закажи ми" imperatives are visit interest too
  assert.equal(detectVisitInterest('DOGOVORI MI ZA OVOJ SO BROJ 89'), true);
  assert.equal(detectVisitInterest('договори ми посета'), true);
  assert.equal(detectVisitInterest('договори посета'), true);
  assert.equal(detectVisitInterest('dogovori mi ja za 89'), true);
  assert.equal(detectVisitInterest('ЗАКАЖИ МИ'), true);
  // the noun "договор" / "договориме" are NOT visit commands
  assert.equal(detectVisitInterest('договор за кирија'), false);
  assert.equal(detectVisitInterest('можеме да се договориме'), false);
  // negation keeps rejection out
  assert.equal(detectVisitInterest('NE SAKAM DA JA VIDAM'), false);
  assert.equal(detectVisitInterest('не сакам да ја видам'), false);
  // THE NEGATION MUST GOVERN THE VISIT (the [20:12] capture, 2026-11-30 item C):
  // the client refused the CARD and ordered the visit in one sentence. The old
  // negation vetoed on any «не сакам», so this was read as a refusal and the
  // turn pivoted («Кажете ми што барате…») on a client who had just said it.
  assert.equal(detectVisitInterest('NE SAKAM DETALI , SAKAM POSETA'), true);
  assert.equal(detectVisitInterest('НЕ САКАМ ДЕТАЛИ, САКАМ ПОСЕТА'), true);
  assert.equal(detectVisitInterest('не ми се допаѓа описот, сакам да ја видам'), true);
  // …while a negation that DOES govern the visit still vetoes.
  assert.equal(detectVisitInterest('NE SAKAM POSETA'), false);
  assert.equal(detectVisitInterest('не сакам да организирате посета'), false);
  // unrelated chat is NOT visit interest
  assert.equal(detectVisitInterest('zdravo, kako si?'), false);
  assert.equal(detectVisitInterest('STO IMAS VO KARPOS ?'), false);
  assert.equal(detectVisitInterest('дај ми цена'), false);
});

test('detectVisitTime: a proposed time is recognized without any LLM', () => {
  assert.equal(detectVisitTime('UTRE NAPLADNE'), 'UTRE NAPLADNE');
  assert.equal(detectVisitTime('утре на пладне'), 'утре на пладне');
  assert.equal(detectVisitTime('Pozdravi, mozam utre popladne posle 6'), 'Pozdravi, mozam utre popladne posle 6');
  assert.equal(detectVisitTime('сабота попладне'), 'сабота попладне');
  assert.equal(detectVisitTime('petok vo 17:30'), 'petok vo 17:30');
  assert.equal(detectVisitTime('OKOLU 18:00 ?'), 'OKOLU 18:00 ?'); // Latin okolu
  assert.equal(detectVisitTime('околу 18:00'), 'околу 18:00'); // Cyrillic околу
  assert.equal(detectVisitTime('at 5 pm'), 'at 5 pm');
  assert.equal(detectVisitTime('at 17:30'), 'at 17:30');
  // A DISTANCE FIGURE IS NOT A CLOCK: «at 490 m» used to match the English
  // «at <hour>» arm on its first two digits, and the ring-row answer was then
  // suppressed as if the client had proposed a visit time.
  assert.equal(detectVisitTime('what is that one at 490 m from Leninova'), undefined);
  assert.equal(detectVisitTime('which flat is at 5 m from Leninova'), undefined);
  assert.equal(detectVisitTime('at 5 eur'), undefined);
  assert.equal(detectVisitTime('zdravo'), undefined);
  assert.equal(detectVisitTime('STO IMAS VO KARPOS ?'), undefined);
});

test('detectFeeWhy: "зошто наплаќате посета?" is a why-question, never a refusal', () => {
  // the exact live transcript questions, Cyrillic + Latin
  assert.equal(detectFeeWhy('zosto naplatuvate poseta ?'), true);
  assert.equal(detectFeeWhy('зошто наплаќате посета?'), true);
  assert.equal(detectFeeWhy('ЗОШТО НАПЛАЌАТЕ ПОСЕТА ?'), true);
  assert.equal(detectFeeWhy('зошто надомест?'), true);
  assert.equal(detectFeeWhy('зошто се наплаќа посетата?'), true);
  assert.equal(detectFeeWhy('зашто треба да платам 500 денари?'), true);
  assert.equal(detectFeeWhy('зошто да плаќам?'), true);
  assert.equal(detectFeeWhy('nikoj ne go pravi toa'), true);
  assert.equal(detectFeeWhy('никој не го прави тоа'), true);
  assert.equal(detectFeeWhy('никому не наплаќаат посета'), true);
  // nikoj + naplatuva: "никoj не наплатува за посети" is a fee question,
  // NOT a refusal — must stay at fee.why, not pivot to alternatives.
  assert.equal(detectFeeWhy('nikoj ne naplatuva za poseti'), true);
  assert.equal(detectFeeWhy('никој не наплатува за посети'), true);
  assert.equal(detectFeeWhy('НИКОЈ НЕ НАПЛАТУВА ЗА ПОСЕТИ'), true);
  // the "како тоа?" form — the exact live transcript that was misread as
  // agreement (the bare "da" in "da platam") and closed the deal
  assert.equal(detectFeeWhy('KAKO TOA ? DA PLATAM ZA POSETA ?'), true);
  assert.equal(detectFeeWhy('како тоа, ќе плаќам за посета?'), true);
  assert.equal(detectFeeWhy('kako da plakjam?'), true);
  assert.equal(detectFeeWhy('kako toa, pa se plakja nadomest?'), true);
  // "prv pat slusam" disbelief — the client expresses surprise about the
  // fee, not a direct "why" question. Functionally a fee-why: Lina must
  // explain the rationale (fee.why) or pivot to other neighborhoods.
  assert.equal(detectFeeWhy('prv pat slusam da se naplatuva poseta'), true);
  assert.equal(detectFeeWhy('PRV PAT SLUSAM DA SE NAPLATUVA POSETA'), true);
  assert.equal(detectFeeWhy('првпат слушам дека се наплаќа посетата'), true);
  assert.equal(detectFeeWhy('prv pat cuvam za toa'), true);
  // BARE pushback — statement-shaped, no question word. The 13:01 live
  // transcript: "NAPLAKJATE ZA POSETA" previously substring-matched the
  // provision-who detector ("naPLAKJAte" contains "plakja") and Lina served
  // notary/lawyer CONTRACT terms to a fee complaint.
  assert.equal(detectFeeWhy('NAPLAKJATE ZA POSETA'), true);
  assert.equal(detectFeeWhy('naplakjate za poseta'), true);
  assert.equal(detectFeeWhy('наплаќате за посета'), true);
  assert.equal(detectFeeWhy('naplatuvate nadomest'), true);
  assert.equal(detectFeeWhy('наплаќаат за посета'), true); // 3rd-person plural
  assert.equal(detectFeeWhy('naplakjate 300 denari'), true); // amount + object
  // genuine question shapes are EXCLUDED — they go to the classifier
  assert.equal(detectFeeWhy('dali naplakjate za poseta?'), false);
  assert.equal(detectFeeWhy('kolku naplakjate za poseta?'), false);
  assert.equal(detectFeeWhy('koga se naplakja posetata?'), false);
  // NOT why-fee questions: property-price asks, refusals, agreement, small talk
  assert.equal(detectFeeWhy('зошто е цената 68.000 евра?'), false);
  assert.equal(detectFeeWhy('kako e organizirana posetata?'), false); // logistics, not the fee
  assert.equal(detectFeeWhy('kako se plakja kirijata'), false); // rent payment, not the fee
  assert.equal(detectFeeWhy('зошто е скап станот?'), false);
  assert.equal(detectFeeWhy('не сакам да платам'), false);
  assert.equal(detectFeeWhy('без надомест'), false);
  assert.equal(detectFeeWhy('да, се согласувам'), false);
  assert.equal(detectFeeWhy('zdravo, kako si?'), false);
  assert.equal(detectFeeWhy('KOGA BI MOZELO DA SE POGLEDNE STANOT ?'), false);
});

test('fee-surprise + provision-who: the 13:01 transcript routing', () => {
  // The fee-surprise reaction gets the fee-protocol reasons in closing.
  assert.equal(detectFeeSurprise('AUUU OVA E NESTO NOVO'), true);
  assert.equal(detectFeeSurprise('auu ova e nesto novo'), true);
  assert.equal(detectFeeSurprise('ova e novo za mene'), true);
  assert.equal(detectFeeSurprise('ова е нешто ново'), true);
  assert.equal(detectFeeSurprise('некој ново нешто за мене'), false);
  // property asks never fire — "imate nesto novo vo karpos?"
  assert.equal(detectFeeSurprise('imate nesto novo vo karpos?'), false);
  assert.equal(detectFeeSurprise('nesto novo vo kisela voda'), false);
});

test('location-confirm boundary: "NOVO ?" is not a "vo … ?" area question (08:32)', () => {
  // THE 08:32 BUG: the B/E boundary macros were (?<!\p{L}\p{N}) — a TWO-char
  // lookbehind matching letter+digit pairs, so "NOVO ?" matched A1's
  // "vo … ?" leg (no letter directly before "VO"), detectLocationConfirm
  // fired, fsmRequired blocked the FEE_SURPRISE interceptor, and the FSM+
  // classifier re-disclosed the fee instead of explaining it. The fixed
  // one-char lookarounds must keep every real area question working AND
  // never claim the fee-surprise family.
  assert.equal(detectLocationConfirm('OVA E NESTO NOVO ?'), false);
  assert.equal(detectLocationConfirm('ova e nesto novo za mene'), false);
  assert.equal(detectLocationConfirm('ova e novo za mene'), false);
  // ...while every intended area-question form still fires.
  assert.equal(detectLocationConfirm('na vodno e?'), true);
  assert.equal(detectLocationConfirm('vo karpos?'), true);
  assert.equal(detectLocationConfirm('dali e vo vodno?'), true);
  assert.equal(detectLocationConfirm('vo vodno li e?'), true);
  // a digit directly before the area token no longer passes the boundary
  assert.equal(detectLocationConfirm('stan 2vo vodno?'), false);
  // A PREPOSITION ANYWHERE + "?" IS NOT AN AREA QUESTION (the 2026-11-13
  // money-mirror find): «KAKVI SE PRAVILATA NA AGENCIJATA?» matched the bare
  // «на … ?» leg, fsmRequired forced the FSM path and the CLASSIFIER answered a
  // fee-rules question (DETAILS_PROVIDED, no lane tag) while the rules lane
  // never ran. The preposition must OPEN its clause (message start, after
  // punctuation, or after a confirmation filler) — the area tokens below stay.
  assert.equal(detectLocationConfirm('KAKVI SE PRAVILATA NA AGENCIJATA?'), false);
  assert.equal(detectLocationConfirm('sto pravmime so parite na poseta?'), false);
  assert.equal(detectLocationConfirm('znaci na vodno e ?'), true);
  assert.equal(detectLocationConfirm('dakle vo karpos?'), true);
  // ...and a MID-SENTENCE area question is still the confirm/FSM class because
  // it names a REAL AREA (the discovery boundary tests/budget-up.test.ts pins):
  // the class is «an area is named», not «a preposition appeared».
  assert.equal(detectLocationConfirm('a nesto poskapo vo centar?'), true);
  assert.equal(fsmRequired('a nesto poskapo vo centar?'), true, 'the bare upward ask in an area stays on the FSM path');
  // The OWNER-PHONE ask (the same find, via tests/dynamic-top.test.ts): the
  // family list is Cyrillic-indefinite while the captures are Latin and carry
  // the definite forms — the detector said false, so the ask fell to generated
  // prose in the dynamic gate and to no lane in the handler.
  assert.equal(detectOwnerContact('DAJ MI GO TELEFONOT NA SOPSTVENIKOT'), true);
  assert.equal(detectOwnerContact('daj mi go brojot na sopstvenikot?'), true);
  assert.equal(detectOwnerContact('sakam kontakt so sopstvenikot'), true);
  // ...while the ЕВИДЕНТЕН БРОЈ ask stays a property question, not a phone ask.
  assert.equal(detectOwnerContact('daj mi go brojot na stanot'), false);

  // The ROOT bug: the provision-who detector's _cb() helper left every
  // alternative after the first UNGUARDED, so bare "plakja" substring-matched
  // inside "NA-PLAKJA-TE" → notary/lawyer contract terms to a fee complaint.
  // With guards, the fee complaint must NOT fire provision-who...
  assert.equal(detectProvisionWho('NAPLAKJATE ZA POSETA'), false);
  assert.equal(detectProvisionWho('naplakjate za poseta?'), false);
  // ...while the REAL notary/lawyer questions still fire.
  assert.equal(detectProvisionWho('koj plakja advokatot?'), true);
  assert.equal(detectProvisionWho('кој плаќа нотарот?'), true);
  assert.equal(detectProvisionWho('koj plakjuva danokot?'), true);
  assert.equal(detectProvisionWho('kogo ke go plati notarot'), true);
  assert.equal(detectProvisionWho('dali jas plakjam za advokat'), true);
  // 3rd-person pay verbs survive the guard (they were only reachable via the
  // buggy unguarded alternation before).
  assert.equal(detectProvisionWho('кој ќе го плаќа нотарот?'), true);
  // Cyrillic й-forms (previously dead, now guarded-safe to include)
  assert.equal(detectProvisionWho('кој плаќа адвокатот?'), true);
});

test('detectSeeOffers: mid-discovery "што имате во понуда?" is a see-offers ask', () => {
  assert.equal(detectSeeOffers('што имате во понуда?'), true);
  assert.equal(detectSeeOffers('sto imate vo ponuda?'), true);
  assert.equal(detectSeeOffers('sto imate na ponuda?'), true);
  assert.equal(detectSeeOffers('што имате на понуда?'), true);
  assert.equal(detectSeeOffers('sto imate?'), true);
  assert.equal(detectSeeOffers('што имаш?'), true);
  assert.equal(detectSeeOffers('помало нешто'), true);
  assert.equal(detectSeeOffers('pomalo nesto'), true);
  assert.equal(detectSeeOffers('покажи ми'), true);
  assert.equal(detectSeeOffers('имате ли нешто'), true);
  // a location search is NOT a see-offers ask (the text after имаш breaks it)
  // SUPERSEDED EXPECTATION (the [01:48] capture): this used to be `false`
  // because «што имаш во Карпош?» was read as a location search. It is the same
  // INVENTORY question as «што имате во тој реон?» — the client asks what is
  // available in the area he just named, and the show-me lane answers it with
  // real offers area-locked. Reading it as a search that must first ask
  // bedrooms is what let the area-advice paragraph own the turn.
  assert.equal(detectSeeOffers('што имаш во Карпош?'), true);
  assert.equal(detectSeeOffers('sto imas vo karpos?'), true);
  // ordinary messages are not see-offers
  assert.equal(detectSeeOffers('zdravo'), false);
  assert.equal(detectSeeOffers('ми треба стан'), false);
  assert.equal(detectSeeOffers('колку чини?'), false);
});

test('detectTimeRejection: the client can\'t do the proposed time — never a new proposal', () => {
  // rejection of the CURRENT proposal, both scripts
  assert.equal(detectTimeRejection('NE MOZAM VO 18:00 DALI MOZE POKASNO'), true);
  assert.equal(detectTimeRejection('NE MOZAM TOGAS'), true); // Latin, common live pattern
  assert.equal(detectTimeRejection('не можам во 18:00'), true);
  assert.equal(detectTimeRejection('ne mozam utre'), true);
  assert.equal(detectTimeRejection('дали може покасно'), true);
  assert.equal(detectTimeRejection('подоцна не ми одговара'), true);
  assert.equal(detectTimeRejection('не ми е згодно тогаш'), true);
  // the "won't be able to" refusal (nema da mozam / нема да можам) is a
  // rejection too — otherwise the owner's refusal text typed during
  // owner_checking is misread as a NEW visit time and stored as garbage.
  assert.equal(detectTimeRejection('denes nema da mozam. utre vo 16:00 ?'), true);
  assert.equal(detectTimeRejection('денес нема да можам'), true);
  assert.equal(detectTimeRejection('nema da mozam'), true);
  // a NEW concrete time is NOT a rejection
  assert.equal(detectTimeRejection('MOZAM VO 19:00'), false);
  assert.equal(detectTimeRejection('утре попладне'), false);
  assert.equal(detectTimeRejection('zdravo'), false);
});

test('detectSeenProperty: a specific seen property without a number is NOT a fresh search', () => {
  // the exact live cases from the funnel log
  assert.equal(detectSeenProperty('dobar den. go gledav oglasot za stan vo karpos na internet. dali go imate uste ?'), true);
  assert.equal(detectSeenProperty('go vidov stanot.'), true);
  assert.equal(detectSeenProperty('go sakam toj konkreten stan.'), true);
  assert.equal(detectSeenProperty('moze da mi kazete koj stan bese ?'), true);
  assert.equal(detectSeenProperty('ГО ГЛЕДАВ ОГЛАСОТ ЗА СТАН ВО КАРПОШ'), true);
  assert.equal(detectSeenProperty('gledav oglas za stan na internet'), true);
  // the [13:27] capture: the determiner (EDEN) and OUR OWN site (KAJ VAS, "на
  // вашата страна") broke every slot — the message fell through to discovery
  // and Lina asked for the neighborhood instead of the Евидентен број.
  assert.equal(detectSeenProperty('GLEDAV EDEN STAN KAJ VAS'), true);
  assert.equal(detectSeenProperty('gledav eden stan kaj vas'), true);
  assert.equal(detectSeenProperty('gledav eden stan na vashata strana'), true);
  assert.equal(detectSeenProperty('видов еден стан на вашиот сајт'), true);
  // the [11:29] capture: the client recalls a UNIT TYPE, not "стан", and the
  // only place in the sentence is a landmark — "imavte edna garsonjera kaj
  // crnogorska ambasada" fell through every slot (no saw-verb, гарсоњера not in
  // the object list) and Lina asked for the городска населба a third time
  // instead of the Евидентен број.
  assert.equal(detectSeenProperty('imavte edna garsonjera kaj crnogorska ambasada'), true);
  assert.equal(detectSeenProperty('имавте една гарсоњера кај црногорска амбасада'), true);
  assert.equal(detectSeenProperty('ИМАВТЕ ЕДНА ГАРСОЊЕРА КАЈ ЦРНОГОРСКА АМБАСАДА'), true);
  assert.equal(detectSeenProperty('imase edna garsonjera do ambasadata'), true);
  assert.equal(detectSeenProperty('bese edna garsonjera vo blizina na ambasada'), true);
  assert.equal(detectSeenProperty('gledav edna garsonjera kaj ambasada'), true);
  // …but the same HAD-verb WITHOUT the determiner is a SEARCH ask ("did you
  // have studios near X?"), and with "li" it is a plain question — neither may
  // hijack the funnel into "which Евидентен број?".
  assert.equal(detectSeenProperty('imavte garsonjera kaj crnogorska ambasada'), false);
  assert.equal(detectSeenProperty('imavte li garsonjera ?'), false);
  assert.equal(detectSeenProperty('imate li garsonjeri vo centar'), false);
  assert.equal(detectSeenProperty('baram garsonjera vo centar'), false);
  // a fresh search is NOT a seen property
  assert.equal(detectSeenProperty('SAKAM DA KUPAM STAN VO KARPOS'), false);
  assert.equal(detectSeenProperty('MI TREBA STAN VO CENTAR'), false);
  assert.equal(detectSeenProperty('zdravo, imate li stanovi vo aerodrom'), false);
  // …and the same HAD-verb WITH the determiner but no "li" is still read as a
  // recall: "imavte eden stan?" names one unit, not the category. The funnel
  // it enters ("which Евидентен број?") is the right one for that client, and
  // a client who does not know the number is walked back out of it.
  assert.equal(detectSeenProperty('imavte eden stan ?'), true);
});

test('detectLocatePick: position picks among presented matches (првиот/вториот)', () => {
  assert.equal(detectLocatePick('да, првиот е тој'), 0);
  assert.equal(detectLocatePick('PRVIOT'), 0);
  assert.equal(detectLocatePick('вториот'), 1);
  assert.equal(detectLocatePick('втората'), 1);
  assert.equal(detectLocatePick('да, го знам'), undefined);
  assert.equal(detectLocatePick('не е тој'), undefined);
  assert.equal(detectLocatePick('zdravo'), undefined);
});

test('detectSqm: word-form sizes (триесетина квадрати ≈ 30 м²)', () => {
  assert.equal(detectSqm('триесетина квадрати некаде'), 30);
  assert.equal(detectSqm('околу педесет квадрати'), 50);
  assert.equal(detectSqm('triesetina kvadrati'), 30);
  assert.equal(detectSqm('стотина квадрати'), 100);
  assert.equal(detectSqm('2 спални'), undefined);
  assert.equal(detectSqm('zdravo'), undefined);
});

test('isPlausibleName: real names pass, LLM sentence-garbage is rejected', () => {
  assert.equal(isPlausibleName('Горан Петровски'), true);
  assert.equal(isPlausibleName('Zoran'), true);
  assert.equal(isPlausibleName('Ангела'), true);
  // the LLM sometimes fills the name field with garbage — never stored
  assert.equal(isPlausibleName('кукја пофтина'), false);
  assert.equal(isPlausibleName('кукја пофтина евра'), false);
  assert.equal(isPlausibleName('може на овој број'), false);
  assert.equal(isPlausibleName('да'), false);
  assert.equal(isPlausibleName('Горан Петровски 078914196'), false); // phone inside
  assert.equal(isPlausibleName(''), false);
});

test('isValidPhone: digits-only 7-15 after stripping separators', () => {
  assert.equal(isValidPhone('078914196'), true);
  assert.equal(isValidPhone('078/914 196'), true);
  assert.equal(isValidPhone('070 123 456'), true);
  assert.equal(isValidPhone('38970123456789'), true);
  // garbage / too short
  assert.equal(isValidPhone('кукја пофтина'), false);
  assert.equal(isValidPhone('123'), false);
  assert.equal(isValidPhone(''), false);
});

test('isValidVisitTime: real times pass (incl. bare HH:MM), garbage rejected', () => {
  assert.equal(isValidVisitTime('19:00'), true);
  assert.equal(isValidVisitTime('17:30'), true);
  assert.equal(isValidVisitTime('петок во 17:30'), true);
  assert.equal(isValidVisitTime('утре на пладне'), true);
  assert.equal(isValidVisitTime('после 6'), true);
  assert.equal(isValidVisitTime('кукја пофтина'), false);
  assert.equal(isValidVisitTime('да'), false);
  assert.equal(isValidVisitTime(''), false);
});

test('detectContact: name+phone intake without any LLM', () => {
  assert.deepEqual(detectContact('ZORAN 078/914 196'), { name: 'Zoran', phone: '078914196' });
  assert.deepEqual(detectContact('Моето име е Зоран Петровски, тел 078 914 196'),
    { name: 'Зоран Петровски', phone: '078914196' });
  assert.deepEqual(detectContact('078 914 196'), { name: undefined, phone: '078914196' });
  // no number in the message — the name only (the number comes from the Viber id)
  assert.deepEqual(detectContact('GORAN MOZE NA OVOJ BROJ'), { name: 'Goran', phone: undefined });
  assert.deepEqual(detectContact('zdravo, kako si?'), { name: undefined, phone: undefined });
  // A CLAUSE IS NEVER A NAME (the [02:31] regression): «ako nema lift» — a
  // feature CONDITION about the flat — was mined as the client «Ako Nema» and
  // stored on the appointment, so Lina asked a man for a phone he never
  // offered. A question word, a conditional or a property/feature noun means
  // the message is a sentence, not an intake.
  assert.deepEqual(detectContact('ako nema lift'), { name: undefined, phone: undefined });
  assert.deepEqual(detectContact('dali ima lift ?'), { name: undefined, phone: undefined });
  assert.deepEqual(detectContact('AKO E NA POSLEDEN SPAT'), { name: undefined, phone: undefined });
  assert.deepEqual(detectContact('ako nema lift 070 123 456'),
    { name: undefined, phone: '070123456' }, 'the phone still counts — the funnel asks for the name again');
  assert.deepEqual(detectContact('PETAR PETROVSKI 070 123 456'),
    { name: 'Petar Petrovski', phone: '070123456' });
});

test('detectLocation: Latin and Cyrillic spellings match feed neighborhoods', () => {
  // 'Центар (населба)' is the canonical feed form — the bare 'Центар' row is
  // deduped as subsumed, so the SPECIFIC name wins.
  assert.equal(detectLocation('sakam stan vo centar, 2 spalni', FEED_LOCS), 'Центар (населба)');
  assert.equal(detectLocation('сакам во Центар', FEED_LOCS), 'Центар (населба)');
  assert.equal(detectLocation('nešto vo Kisela Voda', FEED_LOCS), 'Кисела Вода');
  assert.equal(detectLocation('vo Debar Maalo', FEED_LOCS), 'Дебар Маало');
  assert.equal(detectLocation('shto imate vo kapistec?', FEED_LOCS), 'Капиштец');
  // a place that is not a Skopje neighborhood stays unknown
  assert.equal(detectLocation('nešto vo Nepostoechko', FEED_LOCS), undefined);
  assert.equal(detectLocation('zdravo', FEED_LOCS), undefined);
});

test('detectLocation: known neighborhoods are recognized even with an EMPTY feed (no location loop)', () => {
  // The feed was unreachable in the TUI session — locations() returned [] and
  // "karpos"/"centar" never matched, so Lina re-asked the location question
  // forever. The known-neighborhood fallback must break that loop.
  assert.equal(detectLocation('karpos', []), 'Карпош III');
  assert.equal(detectLocation('centar', []), 'Центар (населба)');
  assert.equal(detectLocation('ti kazav karpos', []), 'Карпош III');
  assert.equal(detectLocation('kisela voda', []), 'Кисела Вода');
  assert.equal(detectLocation('zdravo', []), undefined);
  assert.equal(detectLocation('нешто во Непостоечко', []), undefined);
});

test('detectLocation: a comma-separated LIST captures ALL named areas', () => {
  // "pa moze centar, kisela voda, aerodrom" (the Влае-spill transcript): every
  // named neighborhood is captured, so presentations stay inside the union.
  const got = detectLocation('pa moze centar, kisela voda, aerodrom', FEED_LOCS);
  assert.ok(got?.includes('Центар (населба)'), got);
  assert.ok(got?.includes('Кисела Вода'), got);
  assert.ok(got?.includes('Аеродром'), got);
  // overlapping feed names are deduped — never "Центар (населба), …, Центар"
  assert.equal(got, 'Центар (населба), Кисела Вода, Аеродром');
});

test('detectWidenIntent: pure agreement widens; register/contact intents do NOT', () => {
  assert.equal(detectWidenIntent('DOBRO'), true);
  assert.equal(detectWidenIntent('да, покажи друго'), true);
  assert.equal(detectWidenIntent('moze, drugi opcii'), true);
  assert.equal(detectWidenIntent('KONTAKTIRAJ ME'), false); // queue, not a wider search
  assert.equal(detectWidenIntent('запиши ме'), false);
  assert.equal(detectWidenIntent('забележи ги барањата'), false);
  assert.equal(detectWidenIntent('ne sakam nisto'), false);
});

test('buildEvent: full criteria set -> SEARCH_REQUESTED', () => {
  const ev = buildEvent('idle', { service: 'buy', location: 'Центар', bedrooms: 2, budget: '80000' });
  assert.equal(ev.type, 'SEARCH_REQUESTED');
  assert.equal(ev.service, 'buy');
  assert.equal(ev.location, 'Центар');
  assert.equal(ev.bedrooms, 2);
  assert.equal(ev.budget, '80000');
});

test('buildEvent: service alone -> INTENT_DECLARED, partial -> DETAILS_PROVIDED', () => {
  assert.equal(buildEvent('idle', { service: 'rent' }).type, 'INTENT_DECLARED');
  assert.equal(buildEvent('idle', { bedrooms: 2, budget: '80000' }).type, 'DETAILS_PROVIDED');
  assert.equal(buildEvent('idle', { location: 'Центар' }).type, 'DETAILS_PROVIDED');
});

test('buildEvent: REJECTED against shown offers AND intake denials, carries new area', () => {
  const ev = buildEvent('presentation', { rejected: true, location: 'Кисела Вода' });
  assert.equal(ev.type, 'REJECTED');
  assert.equal(ev.location, 'Кисела Вода');
  // "не барам стан" in the intake states -> REJECTED (handler pivots)
  assert.equal(buildEvent('discovery', { rejected: true }).type, 'REJECTED');
  assert.equal(buildEvent('idle', { rejected: true }).type, 'REJECTED');
  // a NEW direction beats the denial: "не барам стан, барам куќа" -> house
  const ev2 = buildEvent('discovery', { rejected: true, house: true });
  assert.equal(ev2.type, 'DETAILS_PROVIDED');
  assert.equal(ev2.house, true);
  // a bare need is not a rejection
  assert.equal(buildEvent('discovery', { need: true }).type, 'INTENT_DECLARED');
});

test('buildEvent: nothing detected -> STAY', () => {
  assert.equal(buildEvent('idle', {}).type, 'STAY');
});

test('extractSlots: full LLM-free intake from a single Latin message', () => {
  const s = extractSlots('sakam da kupam stan vo Centar, 2 spalni, do 80.000 evra');
  assert.equal(s.service, 'buy');
  assert.equal(s.bedrooms, 3);  // 2 spalni = 2 bedrooms → 3-room (feed stores room count)
  assert.equal(s.budget, '80000');
  assert.equal(s.rejected, undefined);
});

test('GORAN scenario: "ми треба станче" without a marker stays UNKNOWN — discovery asks intent, never claims buy', () => {
  const s = extractSlots('ZDRAVO, MI TREBA MALO STANCE VO CENTAR ILI KISELA VODA');
  assert.equal(s.service, undefined); // no buy assumption
  assert.equal(s.bedrooms, 1);
  const ev = buildEvent('idle', { ...s, location: 'Центар' });
  assert.equal(ev.type, 'DETAILS_PROVIDED');
  assert.equal(ev.service, undefined);
  assert.equal(ev.location, 'Центар');
  assert.equal(ev.bedrooms, 1);
  // once the client ANSWERS the intent question and the budget lands, the set
  // is complete -> straight to presentation
  const full = buildEvent('idle', { service: 'buy', location: 'Центар', bedrooms: 1, budget: '50000' });
  assert.equal(full.type, 'SEARCH_REQUESTED');
});

test('detectPropertyInterest: general interest (I like / I am interested) — NOT scheduling or availability', () => {
  // ── POSITIVE: general interest phrases ──
  // Latin
  assert.equal(detectPropertyInterest('mi se svigja 89'), true);
  assert.equal(detectPropertyInterest('MI SE SVIGJA'), true);
  assert.equal(detectPropertyInterest('mi se sviga 89'), true);
  assert.equal(detectPropertyInterest('MI SE SVIDUVA STANOT'), true);
  assert.equal(detectPropertyInterest('zaInteresiran sum za 89'), true);
  assert.equal(detectPropertyInterest('ZAINTERESIRAN SUM ZA 78'), true);
  assert.equal(detectPropertyInterest('zainteresiran sum'), true);
  assert.equal(detectPropertyInterest('zaInteresirana e'), true);
  assert.equal(detectPropertyInterest('zaInteresirano e'), true);
  assert.equal(detectPropertyInterest('go sakam ovaj stan'), true);
  assert.equal(detectPropertyInterest('GO SAKAM'), true);
  assert.equal(detectPropertyInterest('go sakaam stanot'), true);
  assert.equal(detectPropertyInterest('ke zemam'), true);
  assert.equal(detectPropertyInterest('ЌЕ ЗЕМАМ'), true);
  // Cyrillic
  assert.equal(detectPropertyInterest('ми се свиѓа 89'), true);
  assert.equal(detectPropertyInterest('МИ СЕ СВИЃА'), true);
  assert.equal(detectPropertyInterest('ми се допаѓа'), true);
  assert.equal(detectPropertyInterest('ми се допага'), true);
  assert.equal(detectPropertyInterest('заинтересиран сум за 89'), true);
  assert.equal(detectPropertyInterest('ЗАИНТЕРЕСИРАН СУМ ЗА 78'), true);
  assert.equal(detectPropertyInterest('заинтересирана сум'), true);
  assert.equal(detectPropertyInterest('заинтересирано е'), true);
  assert.equal(detectPropertyInterest('го сакам овој стан'), true);
  assert.equal(detectPropertyInterest('ГО САКАМ'), true);
  assert.equal(detectPropertyInterest('ќе земам'), true);
  assert.equal(detectPropertyInterest('ЌЕ ЗЕМАМ'), true);
  // Mixed: Cyrillic word + Latin digits
  assert.equal(detectPropertyInterest('заинтересиран сум за 89'), true);
  assert.equal(detectPropertyInterest('ми се свиѓа овој'), true);
  // Lowercase / casual
  // Reversed word order (verb before mi se) is NOT standard — the regex
  // expects the canonical 'mi se svigja' order.
  assert.equal(detectPropertyInterest('svigja mi se'), false);
  assert.equal(detectPropertyInterest('mi se dopaga stanot'), true);
  // Adjective + copula: "ubav e", "dobar stan", "prekrasen"
  assert.equal(detectPropertyInterest('ubav e 89'), true);
  assert.equal(detectPropertyInterest('UBAV E 89'), true);
  assert.equal(detectPropertyInterest('убав е 89'), true);
  assert.equal(detectPropertyInterest('89 e dobar stan'), true);
  assert.equal(detectPropertyInterest('89 е добар стан'), true);
  assert.equal(detectPropertyInterest('89 e prekrasen'), true);
  assert.equal(detectPropertyInterest('89 е прекрасен'), true);
  assert.equal(detectPropertyInterest('najubav mi e'), true);
  assert.equal(detectPropertyInterest('најубав ми е'), true);
  // Copula + adjective: "е убав", "е добар"
  assert.equal(detectPropertyInterest('е убав'), true);
  assert.equal(detectPropertyInterest('е добар'), true);
  assert.equal(detectPropertyInterest('е прекрасен'), true);
  // Subject + copula + adjective: "stanot e ubav", "ова е убав"
  assert.equal(detectPropertyInterest('stanot e ubav'), true);
  assert.equal(detectPropertyInterest('станот е убав'), true);
  assert.equal(detectPropertyInterest('ова е убав'), true);
  assert.equal(detectPropertyInterest('ovoj e dobar'), true);
  // Interessen variant (double-s typo)
  assert.equal(detectPropertyInterest('interessen mi e 89'), true);

  // ── NEGATIVE: NOT property interest ──
  // Explicit visit scheduling → should NOT match (goes to fee funnel)
  assert.equal(detectPropertyInterest('кога може да се погледне'), false);
  assert.equal(detectPropertyInterest('KOGA BI MOZELO DA SE POGLEDNE'), false);
  assert.equal(detectPropertyInterest('dogovori mi za ovoj so broj 89'), false);
  assert.equal(detectPropertyInterest('ДОГОВОРИ МИ'), false);
  assert.equal(detectPropertyInterest('zakazi mi poseta'), false);
  assert.equal(detectPropertyInterest('ЗАКАЖИ МИ ПОСЕТА'), false);
  assert.equal(detectPropertyInterest('organiziraj poseta'), false);
  assert.equal(detectPropertyInterest('ОРГАНИЗИРАЈ ПОСЕТА'), false);
  // Availability → should NOT match (goes to availability ack)
  assert.equal(detectPropertyInterest('дали е достапен?'), false);
  assert.equal(detectPropertyInterest('DALI E DOSTAPEN?'), false);
  assert.equal(detectPropertyInterest('дали е достапна?'), false);
  assert.equal(detectPropertyInterest('daali e dostapen'), false);
  // Negation → should NEVER match
  assert.equal(detectPropertyInterest('не ми се свиѓа'), false);
  assert.equal(detectPropertyInterest('NE MI SE SVIGJA'), false);
  assert.equal(detectPropertyInterest('не ми се допаѓа'), false);
  assert.equal(detectPropertyInterest('ne mi se dopaga'), false);
  assert.equal(detectPropertyInterest('не сум заинтересиран'), false);
  assert.equal(detectPropertyInterest('NE SUM ZAINTERESIRAN'), false);
  assert.equal(detectPropertyInterest('не сум заинтересирана'), false);
  assert.equal(detectPropertyInterest('не сакам да го земам'), false);
  assert.equal(detectPropertyInterest('NE SAKAM DA GO ZEMAM'), false);
  // Unrelated chat
  assert.equal(detectPropertyInterest('zdravo'), false);
  assert.equal(detectPropertyInterest('здраво, како си?'), false);
  assert.equal(detectPropertyInterest('STO IMAS VO KARPOS ?'), false);
  assert.equal(detectPropertyInterest('kade mu e lokacijata'), false);
  assert.equal(detectPropertyInterest('kazi mi kade e'), false);
  assert.equal(detectPropertyInterest('дај ми цена'), false);
  assert.equal(detectPropertyInterest('NE MOZAM'), false);
  assert.equal(detectPropertyInterest('cancel'), false);
});

test('detectOwnerContact: owner phone/contact requests — agency NEVER shares', () => {
  // ── POSITIVE: client wants the owner's phone/contact ──
  // Cyrillic
  assert.equal(detectOwnerContact('контакт од сопственикот'), true);
  assert.equal(detectOwnerContact('може ли контакт од сопственикот?'), true);
  assert.equal(detectOwnerContact('број на сопственик'), true);
  assert.equal(detectOwnerContact('телефон на сопственикот'), true);
  assert.equal(detectOwnerContact('емаил на сопственик'), true);
  assert.equal(detectOwnerContact('сопственикот телефон'), true);
  assert.equal(detectOwnerContact('сопственикот број'), true);
  assert.equal(detectOwnerContact('власник телефон'), true);
  assert.equal(detectOwnerContact('власник контакт'), true);
  assert.equal(detectOwnerContact('дади ми го бројот на сопственикот'), true);
  assert.equal(detectOwnerContact('дадете ми телефонот на власникот'), true);
  assert.equal(detectOwnerContact('сакам да зборувам со сопственикот'), true);
  assert.equal(detectOwnerContact('сакам да контактирам со сопственикот'), true);
  assert.equal(detectOwnerContact('имам ли можност да звам сопственик'), true);
  // Latin
  assert.equal(detectOwnerContact('kontakt od sopstvenikot'), true);
  assert.equal(detectOwnerContact('mozhe li kontakt od sopstvenik?'), true);
  assert.equal(detectOwnerContact('broj na sopstvenik'), true);
  assert.equal(detectOwnerContact('telefon na sopstvenikot'), true);
  assert.equal(detectOwnerContact('dadi mi go brojot na sopstvenikot'), true);
  assert.equal(detectOwnerContact('sakam da razgovaram so sopstvenik'), true);
  assert.equal(detectOwnerContact('sakam da kontaktiram so vlasnik'), true);
  assert.equal(detectOwnerContact('imam li mozhnost da zvam sopstvenik'), true);
  assert.equal(detectOwnerContact('moze li kontakt od vlasnik'), true);
  // Mixed scripts
  assert.equal(detectOwnerContact('контакт od sopstvenikot'), true);
  assert.equal(detectOwnerContact('broj на сопственикот'), true);
  // Edge cases with extra words
  assert.equal(detectOwnerContact('ќе можам ли да добијам контакт од сопственикот?'), true);
  assert.equal(detectOwnerContact('ДАЛИ МОЖЕ КОНТАКТ ОТ ВЛАСНИКОТ'), true);
  assert.equal(detectOwnerContact('INTERESIRA ME TELEFON NA SOPSTVENIK'), true);
  assert.equal(detectOwnerContact('КЕ МОЗЕ ЛИ КОНТАКТ ОД СОПСТВЕНИКОТ'), true);

  // ── NEGATIVE: NOT owner contact requests ──
  // Fee-related
  assert.equal(detectOwnerContact('како е 500 денари?'), false);
  assert.equal(detectOwnerContact('за што е цената?'), false);
  assert.equal(detectOwnerContact('колку чини?'), false);
  // Where-is
  assert.equal(detectOwnerContact('каде се наоѓа?'), false);
  assert.equal(detectOwnerContact('каде е?'), false);
  // Availability
  assert.equal(detectOwnerContact('дали е достапен?'), false);
  // Visit scheduling
  assert.equal(detectOwnerContact('кога може да се погледне?'), false);
  assert.equal(detectOwnerContact('dogovori mi poseta'), false);
  // Property interest
  assert.equal(detectOwnerContact('ми се свиѓа 89'), false);
  assert.equal(detectOwnerContact('заинтересиран сум'), false);
  // Unrelated chat
  assert.equal(detectOwnerContact('zdravo'), false);
  assert.equal(detectOwnerContact('здраво, како си?'), false);
  assert.equal(detectOwnerContact('cancel'), false);
  assert.equal(detectOwnerContact('не можам'), false);
});

test('[22:47] owner-contact hold: a negated contact instruction / "not agreed yet" is a HOLD, not agreement or documents', () => {
  // "NE GO KONTAKTIRAJ USTE" (don't contact him yet) — was read as the
  // "contact me" agreement token AND advanced the funnel.
  assert.equal(detectOwnerContactHold('NE GO KONTAKTIRAJ USTE'), true);
  assert.equal(detectOwnerContactHold('ne go kontaktiraj uste'), true);
  assert.equal(detectOwnerContactHold('nemoj da go kontaktiras'), true);
  assert.equal(detectOwnerContactHold('ne sakam da go kontaktirate'), true);
  assert.equal(detectAgreement('NE GO KONTAKTIRAJ USTE'), false, 'a negated contact instruction is not consent');
  // "contact ME" is still consent (the guard must not over-veto)
  assert.equal(detectAgreement('kontaktiraj me'), true);
  assert.equal(detectOwnerContactHold('kontaktiraj me'), false);

  // "NE SME SE DOGOVORILE" (we haven't agreed) — the bare "договор" arm in the
  // documents regex matched the verb "договориле" and produced a paperwork lecture.
  assert.equal(detectOwnerContactHold('NE SME SE DOGOVORILE'), true);
  assert.equal(detectOwnerContactHold('nismo se dogovorile'), true);
  assert.equal(detectDocumentsAsk('NE SME SE DOGOVORILE'), false, 'agreement verb is never a documents ask');
  assert.equal(detectDocumentsAsk('не сме се договориле'), false);
  // a real documents question still fires
  assert.equal(detectDocumentsAsk('kakvi dokumenti trebaat za kupuvanje'), true);
  assert.equal(detectDocumentsAsk('кои документи ми требаат'), true);
  // unrelated negatives are not holds
  assert.equal(detectOwnerContactHold('не сум сигурен'), false);
  assert.equal(detectOwnerContactHold('не ми се допаѓа станот'), false);
});

test('[22:41] extractPoiWish: a POI anchor inside a SEARCH phrase is captured', () => {
  assert.equal(extractPoiWish('OKOLU KAPITOL BISER'), 'капитол бисер');
  assert.equal(extractPoiWish('okolucinar'), undefined, 'no proximity preposition → no wish');
  // The tail is a CANDIDATE: the caller verifies it against the POI map, and
  // that verification must be a NAME check — an area the map also holds as a
  // place ("Автокоманда") is a legitimate anchor, a business whose name merely
  // CONTAINS the area ("ELS Novo Lisice") is not (InboundHandler.resolvePlace).
  assert.equal(extractPoiWish('vo blizina na centar'), 'центар');
  assert.equal(extractPoiWish('SAKAM STAN OKOLU KAPITOL BISER DO 100000'), undefined, 'a priced wish is not a bare POI tail');
  assert.equal(extractPoiWish('OKOLU KAPITOL BISER ?'), 'капитол бисер');
});

test('[13:28] extractPoiWish: the LISTING anchor ("PISUVASE DO BROZ KAFE")', () => {
  // "до/do" is how an ad names the place the property sits at.
  assert.equal(extractPoiWish('PISUVASE DO BROZ KAFE'), 'BROZ KAFE');
  assert.equal(extractPoiWish('пишуваше до Броз кафе'), 'Броз кафе');
  // …without ever reading a budget as a place.
  assert.equal(extractPoiWish('do 250 evra'), undefined);
  assert.equal(extractPoiWish('baram stan do 60000'), undefined);
  assert.equal(extractPoiWish('do 60 kvadrati'), undefined);
  // The locate lane reads the wish WITH the criteria in the same message —
  // the client names the place and the price in one breath; the TAIL-scoped
  // veto still keeps a bare budget from becoming a place.
  assert.equal(extractPoiWish('PISUVASE DO BROZ KAFE. BESE OKOLU 200 000 EVRA', { withCriteria: true }) !== undefined, true);
  assert.equal(extractPoiWish('okolu 200 000 evra', { withCriteria: true }), undefined);
});

test('[10:28] extractPoiWish: the GRAMMAR bridge is trimmed, never the place', () => {
  // "gledav eden stan kaj vas vo novo lisice" — the client named WHERE the flat
  // was. The greedy capture used to swallow the grammar and hand "вас во ново
  // лисице" to the POI lookup, which fuzzed it onto the post office "ELS Novo
  // Lisice" (the phantom landmark; the NAME guard that refuses it lives in
  // InboundHandler.resolvePlace and is covered end-to-end in
  // tests/locate-landmark.test.ts).
  assert.equal(extractPoiWish('gledav eden stan kaj vas vo novo lisice', { withCriteria: true }), 'ново лисице');
  assert.equal(extractPoiWish('gledav eden stan kaj vas vo novo lisice'), 'ново лисице');
  // The grammar bridge goes, the name stays — in both scripts.
  assert.equal(extractPoiWish('bese do vas vo broz kafe'), 'broz kafe');
  assert.equal(extractPoiWish('bese kaj vas vo broz kafe'), 'броз кафе');
  assert.equal(extractPoiWish('PISUVASE DO BROZ KAFE', { withCriteria: true }), 'BROZ KAFE');
  assert.equal(extractPoiWish('PISUVASE DO TRGOVSKI LISICE', { withCriteria: true }), 'TRGOVSKI LISICE');
});

test('[22:03] detectNearestOfShown: “koj e najblisku do …” is a comparison, not a location nag', () => {
  // The client compares the flats already on the table by how close they are to
  // the place he names — both spellings of the comparative (-zu / -sku).
  for (const t of [
    'KOJ E NAJBLISKU DO KAFICOT ?',
    'KOJ OD OVIE E NAJBLIZU DO BROZ KAFE ?',
    'кој е најблиску до кафичот?',
    'КОЈА Е НАЈБЛИЗУ ДО БРОЗ КАФЕ?',
    'A KOJ E NAJBLIZOK OD CENTAR ?',
  ]) {
    assert.equal(detectNearestOfShown(t), true, `must fire: ${t}`);
  }
  // The nag detector must not claim it — „најблиску“ CONTAINS „блиску“, and
  // matching inside the superlative answered the comparison with the last
  // flat's nearby landmark (the [22:03] capture).
  for (const t of ['KOJ E NAJBLISKU DO KAFICOT ?', 'кој е најблизу до кафичот?']) {
    assert.equal(detectLocationNag(t), false, `must not be a nag: ${t}`);
  }
  // A plain proximity nag keeps its lane.
  assert.equal(detectLocationNag('blisku do centar'), true);
  // A SHOP HUNT (no copula or preposition after the superlative) is not the
  // comparison — it asks for a place to be found, not for a ranking.
  assert.equal(detectNearestOfShown('која е најблизата аптека?'), false);
  assert.equal(detectNearestOfShown('KOJ E NAJBLISKU MARKET ?'), false);
  // A statement about one flat is neither.
  assert.equal(detectNearestOfShown('blizu e do kaficot'), false);
});

// THE [20:17] CAPTURE: three flats near Броз Кафе were listed, the client
// pointed back at them — «OVA BESE BLISKU» — and the funnel answered with the
// recall ask ("во која населба е, колку квадрати има и по која цена беше?").
test('[20:17] detectCloseRemarkToBatch: a deictic “this one was close” about the batch', () => {
  for (const t of [
    'OVA BESE BLISKU',
    'ova bese blisku',
    'оваа беше блиску',
    'ОВА Е БЛИЗУ',
    'ovie se poblisku do kafeto',
  ]) {
    assert.equal(detectCloseRemarkToBatch(t), true, `must fire: ${t}`);
  }
  // Not a remark about the batch: a SEARCH need (no deictic), a plain answer,
  // and the explicit ranking question (which ranks every row instead).
  assert.equal(detectCloseRemarkToBatch('SAKAM STAN BLISKU DO ZELEZNICKA'), false);
  assert.equal(detectCloseRemarkToBatch('DALI E USTE AKTIVEN ?'), false);
  assert.equal(detectCloseRemarkToBatch('ova e 204 000 evra'), false);
  assert.equal(detectCloseRemarkToBatch('KOJ E NAJBLISKU DO KAFICOT ?'), false);
  assert.equal(detectCloseRemarkToBatch('која е најблизу до кафичот?'), false);
});

test('[20:24] extractPoiWish: the SECOND proximity phrase carries the place', () => {
  // "ZDRAVO GLEDAV KAJ VAS NA SAJT STAN KAJ BROZ KAFE. DALI USTE E NA PRODAZBA ?"
  // — «кај вас на сајт» is the grammar of "on your website"; the flat is the
  // one «кај Броз кафе». The greedy capture ran over BOTH openers and the trims
  // only shortened it from the right, so «броз кафе» was never a candidate: the
  // turn fell through to the mentioned-set bind and answered about an ad in
  // Кисела Вода, 5 km away.
  const msg = 'ZDRAVO GLEDAV KAJ VAS NA SAJT STAN KAJ BROZ KAFE. DALI USTE E NA PRODAZBA ?';
  const cands = extractPoiWishCandidates(msg, { withCriteria: true });
  assert.ok(cands.some(c => /^броз кафе$/u.test(c)),
    `the second phrase must be its own candidate: ${JSON.stringify(cands)}`);
  // The first phrase stops at the second opener — the grammar never runs over
  // the place and comes back as a "place" of its own.
  assert.ok(cands.every(c => !/кај броз/u.test(c)),
    `the grammar tail must not swallow the place: ${JSON.stringify(cands)}`);
  // Same words, no second clause — unchanged behaviour.
  assert.equal(extractPoiWish('STAN KAJ BROZ KAFE', { withCriteria: true }), 'броз кафе');
  assert.ok(extractPoiWishCandidates('GLEDAV KAJ VAS NA SAJT STAN KAJ BROZ KAFE', { withCriteria: true })
    .includes('броз кафе'));
});

// ── [22:3x] EB-PRICE ASSERTION CAPTURE (pinned regression) ────────────
// The three field faults: (1) a money figure naming the PROPERTY's price was
// slotted as the client's budget; (2) the funnel then answered the
// criteria-miss for a house whose own price IS that figure; (3) the client
// repeated the fact and the shape regex missed the bare copula. These pins
// guard the whole chain at detector level.
test('[22:33] EB price assertion: the BARE copula form is recognized', () => {
  // The exact capture wording — no «му е», no «цената е», just "44 e …":
  assert.equal(detectEbPriceAssertion('44 e 130000 evra kaj vas na stranicata'), true);
  const hit = extractEbPriceAssertion('44 e 130000 evra kaj vas na stranicata');
  assert.equal(hit?.eb, 44);
  assert.equal(hit?.amount, 130000);
  // The «му е» /Latin «mu e» variants the older family covered stay true —
  // note the EB digit is REQUIRED: an assertion without a named property
  // ("mu e 130000 evra na stranicata") is out of scale by design.
  assert.equal(detectEbPriceAssertion('44 mu e 130000 evra na stranicata'), true);
  assert.equal(detectEbPriceAssertion('44 му е 130.000 evra, gledav na sajtot'), true);
  // No named EB → no assertion (the EB digit is a required subject).
  assert.equal(detectEbPriceAssertion('mu e 130000 evra na stranicata'), false);
  // The (?<![\p{L}\p{N}]) guard: digits GLUED to a word ("eb4400") never
  // become the asserted EB — the lookbehind refuses a letter/digit neighbor.
  assert.equal(detectEbPriceAssertion('eb4400 e 130000 evra na sajtot'), false);
});

test('[22:32] EB price assertion: the asserted money is NEVER a budget', () => {
  // The money figure names the EB's price — the budget read must veto it
  // (the standing 170000 budget is untouched by the funnel, handler side).
  assert.equal(detectBudget('44 e 130000 evra kaj vas na stranicata'), undefined);
  // A REAL budget in the same breath still flows (the veto is assertion-scoped):
  assert.notEqual(detectBudget('baram kukja do 170000 evra'), undefined);
});

test('[22:32] digit-EB price ask reaches the price lane ("cenata za 44 ?")', () => {
  // The noun-tail arm requires a WORD after за/na — a bare digit fell through
  // to the search machinery, which then answered a price question with the
  // typed criteria-miss line although the named house fit the standing budget.
  assert.equal(detectPriceAsk('cenata za 44 ?'), true);
  assert.equal(detectPriceAsk('cena za 44'), true);
});
