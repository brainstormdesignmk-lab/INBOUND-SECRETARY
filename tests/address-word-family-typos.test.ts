/**
 * THE ADDRESS WORD FAMILY + TYPO GRID (the 11:57 class fix).
 *
 * The captured turn «ТОЧНАТА АДРЕСА АКО МОЖЕ» must not be the only spelling
 * that works. Every noun inflection (адреса/улица/локација), exactness word
 * (точна/прецизна/целосна), polite request wrapper (ако може/ве молам), Latin
 * and English form, and the generated one-letter typo rows all reach the exact
 * address reader — while ordinary statements about an address stay out.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectExactAddressAsk, detectWhereIs, isDistanceQuestion, extractDistancePlaces,
  isPoiConfirmQuestion, detectLocationConfirm,
} from '../src/llm/deterministic';
import { loadTypoFile, tableRows } from './class-table-harness';

test('address word family: nouns × exactness × polite wrappers, both scripts + English', () => {
  const demands = [
    'ТОЧНАТА АДРЕСА АКО МОЖЕ',
    'АДРЕСАТА АКО МОЖЕ',
    'АДРЕСАТА ВЕ МОЛАМ',
    'УЛИЦАТА АКО МОЖЕ',
    'УЛИЦА И БРОЈ',
    'УЛИЦАТА И БРОЈОТ',
    'ЛОКАЦИЈАТА АКО МОЖЕ',
    'ТОЧНАТА ЛОКАЦИЈА',
    'ПРЕЦИЗНА АДРЕСА',
    'ЦЕЛОСНАТА АДРЕСА',
    'ДАЈ МИ ЈА ТОЧНАТА АДРЕСА',
    'КАЖИ МИ ЈА АДРЕСАТА',
    'ПРАТИ МИ ЈА АДРЕСАТА',
    'САКАМ ДА ЈА ЗНАМ АДРЕСАТА',
    'МОРАМ ДА ЈА ЗНАМ ЛОКАЦИЈАТА',
    'НА КОЈА УЛИЦА Е',
    'НА КОЈА АДРЕСА СЕ НАОЃА',
    // Latin + ambiguous transliteration
    'tocnata adresa ako moze',
    'adresata ako moze',
    'ulicata ve molam',
    'precizna adresa',
    'daj mi ja tocnata adresa',
    'kazi mi ja adresata',
    'na koja ulica e',
    'adresata na nedviznosta',
    // English
    'what is the exact address',
    'exact address please',
    'can i get the full address',
    'what is the street and number',
    'give me the exact location',
    'give me the address',
    'can you give me the exact address',
    'givemetheaddress',
    'address please',
  ];
  for (const d of demands) {
    assert.equal(detectExactAddressAsk(d), true, `address demand must be read: ${d}`);
  }
});

test('address word family: one-letter typos still reach the exact-address reader', () => {
  const typos = [
    'ТОЧНАТ АДРЕСА АКО МОЖЕ',
    'ТОЧНАТА АДРЕСТА АКО МОЖЕ',
    'АДРЕСАТ АКО МОЖЕ',
    'АДРЕСАТА АКО МОЖЕТ',
    'ТОЧНАТА УЛИЦТА АКО МОЖЕ',
    'ЛОКАЦИЈТА АКО МОЖЕ',
    'ПРЕЦИЗНА АДРЕСА',
    'tocnat adresa ako moze',
    'adresat ako moze',
    'precizn adresa',
    'exact adress please',
    'what is the exact adres',
  ];
  for (const t of typos) {
    assert.equal(detectExactAddressAsk(t), true, `typo must still be read as an address demand: ${t}`);
  }
});

test('address word family: ordinary statements do not become address demands', () => {
  const negatives = [
    'станот има адреса во Центар',
    'адресата е тајна',
    'каде е Палома Бјанка?',
    'kade e pozicijata?',
    'КОЛКУ МОЖЕ ДА БИДЕ КИРИЈАТА ?',
    'ДАЛИ МОЖЕ ДА ЈА ЗАКАЖЕМЕ ПОСЕТАТА ?',
    'ГЛЕДАВ ЕДЕН СТАН',
    'dali e vo skopjanka?',
  ];
  for (const n of negatives) {
    assert.equal(detectExactAddressAsk(n), false, `not an exact-address demand: ${n}`);
  }
  // A «каде» address question stays in the where-is lane.
  assert.ok(detectWhereIs('каде е адресата'), 'каде + адресата is a where-is question');
});

test('area-confirm + location and English where-is family stay in their own lanes', () => {
  for (const t of [
    'во Маџар Маало ли е\nќе може ли локација',
    'во Маџар Маало е? кажи ми ја локацијата',
    'воМаџарМаалое?кажимијалокацијата',
    'is it in Madjar Maalo? give me the location',
    'is the flat in Madjar Maalo? can i get the location',
  ]) {
    assert.equal(detectExactAddressAsk(t), false, `area-confirm is not an exact-address demand: ${t}`);
  }
  for (const t of [
    'can you tell me where the flat is',
    'where exactly is the flat',
    'canyoutellmewheretheflatis',
    'whereexactlyistheflat',
  ]) {
    const w = detectWhereIs(t);
    assert.ok(w && w.generic && w.place === '', `English where-is family reaches the nearby lane: ${t}`);
  }
  // The area-confirmation predicate must claim the embedded-question and
  // English located forms too, or the locate/property-match lanes steal them.
  for (const t of [
    'во Маџар Маало е? кажи ми ја локацијата',
    'воМаџарМаалое?кажимијалокацијата',
    'во Маџар Маало ли е станот? покажи ми локација',
    'is it located in Madjar Maalo? show me the location',
    'isitlocatedinMadjarMaalo?showmethelocation',
  ]) {
    assert.equal(isPoiConfirmQuestion(t), true, `area-confirm question must be read: ${t}`);
  }
  assert.equal(detectLocationConfirm('во Маџар Маало е? кажи ми ја локацијата'), true);
  const named = detectWhereIs('where is Katolichka');
  assert.ok(named && !named.generic && /Katolichka/i.test(named.place), 'named-place English where-is keeps extraction');
});

test('distance family: distance nouns, кој/која question, English far/meters forms still measure', () => {
  for (const t of [
    'која е оддалеченоста од Вип пошта',
    'оддалеченост од Вип пошта',
    'дали е далеку од Вип пошта',
    'колку е оддалечено од Вип пошта',
    'is Vip Posta far from the property',
    'how many meters is Vip Posta from the flat',
    'how far away is Vip Posta',
    'колку е далеку Вип пошта од станот',
    'на кое растојание се наоѓа Вип пошта',
    'колкуеоддалеченоодВиппошта',
    'koja e oddalechenosta od Vip posta',
    'kolkueoddalecenoodVipposta',
    'isVipPostafarfromtheproperty',
    'howmanymetersisVipPostafromtheflat',
  ]) {
    assert.equal(isDistanceQuestion(t), true, `distance family must measure: ${t}`);
  }
  for (const t of [
    'колку е далеку Вип пошта од станот',
    'на кое растојание се наоѓа Вип пошта',
    'колкуеоддалеченоодВиппошта',
    'колкуедалекуВиппоштаодстанот',
    'how far is Vip Posta from the flat',
    'how far is the property from Vip Posta',
    'is Vip Posta far from the property',
    'how many meters is Vip Posta from the flat',
    'how far away is Vip Posta',
    'how far is Vip Posta from the flat?',
    'howfarisVipPosta',
    'isVipPostafarfromtheproperty',
    'howmanymetersisVipPostafromtheflat',
    'howfaristhepropertyfromVipPosta',
    'howfarawayisVipPosta',
  ]) {
    const places = extractDistancePlaces(t);
    assert.ok(places.length > 0 && /(?:vip|вип)\s*(?:posta|пошта)/iu.test(places[0]!), `destination extracted: ${t} → ${JSON.stringify(places)}`);
  }
  for (const t of ['станот има адреса во Центар', 'адресата е тајна', 'it is not far']) {
    assert.equal(isDistanceQuestion(t), false, `not a distance question: ${t}`);
  }
});

test('landmark-protocol class typo table: every area_confirm_location_ask row is a POI-confirm question, not an address demand', () => {
  const rows = tableRows(loadTypoFile('landmark-protocol')).filter(r => r.form === 'area_confirm_location_ask');
  assert.ok(rows.length >= 100, `the area-confirm typo grid must be expanded (got ${rows.length})`);
  const missed = rows.filter(r => !isPoiConfirmQuestion(r.variant));
  assert.equal(missed.length, 0, `${missed.length} area_confirm typo rows missed isPoiConfirmQuestion:\n${missed.slice(0, 12).map(r => r.variant).join('\n')}`);
  const hijacked = rows.filter(r => detectExactAddressAsk(r.variant));
  assert.equal(hijacked.length, 0, `${hijacked.length} area_confirm rows read as exact-address demands:\n${hijacked.slice(0, 12).map(r => r.variant).join('\n')}`);
});

test('landmark-protocol class typo table: every address_ask row (including typos) is an exact-address demand', () => {
  const rows = tableRows(loadTypoFile('landmark-protocol')).filter(r => r.form === 'address_ask');
  assert.ok(rows.length >= 300, `the address_ask typo grid must be expanded (got ${rows.length})`);
  const missed = rows.filter(r => !detectExactAddressAsk(r.variant)).map(r => r.variant);
  assert.equal(missed.length, 0, `${missed.length} address_ask typo rows missed:\n${missed.slice(0, 12).join('\n')}`);
});
