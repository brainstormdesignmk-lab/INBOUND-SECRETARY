/** MORE-INFORMATION / PROPERTY-DETAILS CLASS (the 10:37 class).
 *
 * A non-fee request for more about the property on the table ("КАЖИ МИ НЕШТО
 * ПОИШЕ", "КАЖИ МИ ПОВЕЌЕ", "повеќе", "поише", "што уште", "какви се
 * деталите", "покажи ми повеќе", "дај ми повеќе информации", "има
 * фотографии", "кој кат е", "каква е состојбата", "која е локацијата",
 * "Дали има уште детали", "tell me more", "more", "what else", "more
 * details", "show me more", "give me more info", "are there photos", "which
 * floor", "what is the condition", "what is the location", "are there more
 * details") is a DETAILS ask, not fee resistance. The responder's closing
 * fallback used to serve the fee ladder on state alone; this grammar detects
 * the class and builds the property-details answer from the row itself.
 */
import type { Property } from '../data/properties';
import { normalizeMc } from './normalize';
import { buildPropertyCard } from './prompts';

export interface MoreInfoRequest {
  facets: Array<'more' | 'photos' | 'floor' | 'condition' | 'location' | 'lease' | 'ownership' | 'details'>;
}

const MORE_STEM_RE = /(?<![\p{L}])(?:повеќе|повеке|поише|поисе|поиши|детаљи|детали|детаљ|информации|информација|инфо|слики|слика|фотографии|фотографија|фотки|more|details?|info|information|photos?|pictures?|images?|else)(?![\p{L}])/iu;
const MORE_PHRASE_RE = /(?:што\s+уште|сто\s+уште|што\s+друго|покажи\s+ми\s+уште|дај\s+ми\s+уште|кажи\s+ми\s+уште|уште\s+детаљи|уште\s+детали|уште\s+информации|уште\s+фотографии|има\s+уште\s+детаљи|има\s+уште\s+детали|what\s+else|more\s+details|more\s+info|are\s+there\s+more)/iu;
const MORE_COMPACT_RE = /(?:повеќе|повеке|поише|поисе|поиши|повике|поvike|поvеќе|повeќе|поvеке|повeке|детаљи|детали|информации|информаци|инфо(?!рм)|слики|фотографии|фотки|штоуште|стоуште|штоутше|штоусте|штодруго|стодруго|stodrugo|покажимиуште|кажимипоише|кажимиповеќе|дајмиповеќе|дајмиинформации|дајмидетали|имауштедетали|далиимауштедетали|tellme[а-яa-z]*more|tellmemore|showmemore|givememore|moreinfo|moredetails|whatelse|anythingelse|photos|pictures)/iu;
const MORE_SCAFFOLD_RE = /(?:какви\s+се\s+детаљи|какви\s+се\s+детали|дали\s+има\s+уште\s+детаљи|дали\s+има\s+уште\s+детали|што\s+уште\s+можеш|што\s+уште\s+има)/iu;
const MORE_BARE_RE = /^(?:повеќе|повеке|поише|поисе|more|what\s+else|more\s+details|more\s+info|show\s+more)[\s?!.,]*$/iu;

function hasPhotos(t: string): boolean { return /фотограф|фотки|слик|photo|picture|image/iu.test(t) || /фотограф|фотк|слик|фото|photo|picture|image/u.test(t.replace(/\s+/gu, '')); }
function hasFloor(t: string): boolean { return /(?:^|[\s,.;:!?])(?:кој|на\s+кој|колку)\s*кат|кат(?:от)?(?=\s*[?!.,]|$)|which\s+floor|what\s+floor|floor\s*\?/iu.test(t) || /којкат|накојкат|колкуката|whichfloor|whatfloor/u.test(t.replace(/\s+/gu, '')); }
function hasCondition(t: string): boolean { return /(?:каква\s+е\s+состојба|каква\s+е\s+состоиба|дали\s+е\s+во\s+добра\s+состојба|состојбата\s*[?]|what\s+is\s+the\s+condition|condition\s*\?)/iu.test(t) || /(?:какваесостојб|какваесостоиба|далиев[а-яa-z]*состојб|whatisthecondition|condition\?)/u.test(t.replace(/\s+/gu, '')); }
function hasLocation(t: string): boolean { return /(?:која\s+е\s+(?:точната\s+)?локација|каде\s+се\s+наоѓа|каде\s+е\b|kade\s+se\s+naogja|kade\s+e\b|what\s+is\s+the\s+location|where\s+is|location\s*\?)/iu.test(t) || /(?:којае[а-яa-z]*локаци|којаеloc|локацијата|кадесе|кадее|kadese|whatisthelocation|whereis|location\?)/u.test(t.replace(/\s+/gu, '')); }
function hasLease(t: string): boolean { return /(?:услови\s+(?:за|на)\s+(?:изнајмување|посета|кирија|продажба|стан)|lease\s+terms|terms\s+of\s+(?:lease|rent)|депозит|deposit|престој|минимален\s+престој)/iu.test(t) || /(?:условизаизнајм|условизапосет|депозит|deposit|престој|leaseterms)/u.test(t.replace(/\s+/gu, '')); }
function hasOwnership(t: string): boolean { return /сопствен|ownership|owner/iu.test(t) || /сопствен|ownership|owner/u.test(t.replace(/\s+/gu, '')); }
export function detectMoreInfoAsk(text: string): MoreInfoRequest | undefined {
  const raw = String(text ?? '').replace(/[’']/g, '').trim();
  if (!raw) return undefined;
  const t = normalizeMc(raw);
  const compact = t.replace(/[^\p{L}\p{N}]+/gu, '');
  const compactRaw = raw.replace(/[^\p{L}\p{N}]+/gu, '');
  const stemHit = MORE_STEM_RE.test(t) || MORE_STEM_RE.test(raw) || MORE_PHRASE_RE.test(t) || MORE_PHRASE_RE.test(raw);
  const compactHit = MORE_COMPACT_RE.test(compact) || MORE_COMPACT_RE.test(compactRaw);
  const scaffoldHit = MORE_SCAFFOLD_RE.test(t) || MORE_SCAFFOLD_RE.test(raw);
  const facetHit = hasPhotos(t) || hasPhotos(raw) || hasFloor(t) || hasFloor(raw)
    || hasCondition(t) || hasCondition(raw) || hasLocation(t) || hasLocation(raw)
    || hasLease(t) || hasLease(raw) || hasOwnership(t) || hasOwnership(raw);
  const general = stemHit || compactHit || scaffoldHit || facetHit || MORE_BARE_RE.test(t) || MORE_BARE_RE.test(raw);
  if (!general) return undefined;
  // A fee/commission sentence is never a details ask (the fee lanes own it).
  if (/(?<![\p{L}])(?:надомест|надомес|провизи|комиси|денари|денар|плаќ|plakj|наплат|naplat|цена\s+за\s+посета)(?![\p{L}])/iu.test(t)) return undefined;
  // A NEGATED DETAILS ASK IS NOT A DETAILS ASK (the [09:53] capture):
  // «NE SAKAM DETALI, SAKAM POSETA DA SE ZAKAZE» rejects details and asks
  // for the visit; the fee/visit lanes own it.
  if (/(?:не|ne)\s*(?:сакам|сакаме|ми\s*треба\w*|sakam|sakame|mi\s*treba\w*)\s*(?:детал|detal|инфо|informac|фотограф|foto|слик|slik)/iu.test(t)) return undefined;
  const facets: MoreInfoRequest['facets'] = [];
  if (hasPhotos(t) || hasPhotos(raw)) facets.push('photos');
  if (hasFloor(t) || hasFloor(raw)) facets.push('floor');
  if (hasCondition(t) || hasCondition(raw)) facets.push('condition');
  if (hasLocation(t) || hasLocation(raw)) facets.push('location');
  if (hasLease(t) || hasLease(raw)) facets.push('lease');
  if (hasOwnership(t) || hasOwnership(raw)) facets.push('ownership');
  if (facets.length === 0) facets.push('more');
  if (/(?:детали|details?|информации|info)/iu.test(t) && !facets.includes('details')) facets.push('details');
  return { facets };
}

function floorSentence(p: Property): string {
  const f = p.floor;
  if (f === undefined) return 'Немам запишан кат во базата — ќе го прашам сопственикот и ќе Ви потврдам.';
  if (f === -2) return 'Се наоѓа во поткровје.';
  if (f < 0) return 'Се наоѓа во сутерен.';
  if (f === 0) return 'Се наоѓа во приземје.';
  const total = p.totalFloors && p.totalFloors > f ? ` од ${p.totalFloors}` : '';
  return `Се наоѓа на ${f}${total} кат.`;
}

export function buildMoreInfoAnswer(p: Property, req: MoreInfoRequest): string {
  const parts: string[] = [buildPropertyCard(p)];
  const all = req.facets.includes('more') || req.facets.includes('details');
  if (all || req.facets.includes('floor')) parts.push(floorSentence(p));
  if (all || req.facets.includes('condition')) {
    const d = (p.details ?? '').trim();
    if (/состојб|реновир|добра|одлична/iu.test(d)) parts.push(`Состојбата: ${d}`);
    else if (d) parts.push(`Од огласот: ${d}`);
    else parts.push('Немам посебен податок за состојбата — ќе го прашам сопственикот и ќе Ви потврдам.');
  }
  if (all || req.facets.includes('location')) {
    const loc = p.location?.replace(/\s*\([^)]*\)\s*$/, '') ?? '';
    const landmark = p.landmark ? `, во близина на ${p.landmark}` : '';
    parts.push(loc ? `Локацијата е во ${loc}${landmark}.` : `Локацијата е во околината${landmark}.`);
  }
  if (all || req.facets.includes('lease')) {
    if ((p.service ?? '') === 'rent') parts.push('За изнајмување: една месечна кирија однапред и депозит, а минималниот престој е една година.');
    else parts.push(`За купување: цената е ${(p.price ?? 0).toLocaleString('mk-MK')} евра.`);
  }
  if (all || req.facets.includes('ownership')) {
    parts.push('Недвижноста ја нуди сопственикот преку агенцијата Метрополис.');
  }
  if (all || req.facets.includes('photos')) {
    const raw = p.raw ? JSON.stringify(p.raw) : '';
    const photos = /photos?|images?|слики|фотограф/iu.test(raw) && !/photos?"?\s*:\s*\[\s*\]/iu.test(raw);
    parts.push(photos ? 'Огласот има прикачени фотографии.' : 'Немам зачувани фотографии за оваа недвижност.');
  }
  if (all || req.facets.includes('details')) {
    const feats = (p.features ?? []).filter(Boolean);
    if (feats.length > 0) parts.push(`Карактеристики: ${feats.join(', ')}.`);
    if (p.yearBuilt) parts.push(`Изградена е во ${p.yearBuilt} година.`);
  }
  return parts.join(' ');
}
