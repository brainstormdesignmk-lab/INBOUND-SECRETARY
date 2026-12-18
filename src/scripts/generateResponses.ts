// LLM-assisted bulk generation of Lina's response variants.
//
// GEMINI ONLY — this script must NEVER use Groq (the Groq daily TPD is shared
// with production traffic and the variants are meant to come from one voice).
// When every Gemini key is exhausted it fails with a clear message; the
// code-built fallbacks in the runtime keep working meanwhile. Run again later.
//
// The funnel logic stays code-built and deterministic; these variants are
// DECORATIVE — they only change wording, never behavior. Each key names a
// situation the FSM already reaches, the "source of truth" sentence(s) the
// runtime uses today, and the constraints that keep generated variants
// meaning-equivalent and safe. The persona's own voice rules (first person,
// formal Вие, Macedonian-only, banned flourishes) are re-applied here so the
// generator speaks the same register the runtime already enforces.
//
// Usage: npm run responses:generate   (reads ~/.lina/lina.env via loadConfig)
// Output: src/data/responses.ts  — GENERATED FILE, do not hand-edit. A human
// review pass is expected after each regeneration (the script prints the bank
// and any rejections for exactly that purpose).
//
// Adding a new key later = one entry in SPEC below + rerun.

import '../compat/node16';

import * as fs from 'fs';
import * as path from 'path';
import { loadConfig } from '../config';
import { createLlm } from '../llm/factory';
import { LlmClient, CompleteOpts } from '../llm/types';
import { INITIAL_GREETINGS } from '../data/greetings';
import { FALLBACKS, PATIENCE_LINE, buildFeeAsk, feePersuasion, PRESENTATION_CLOSERS, PROPERTY_QUERY_CLOSERS, OFFTOPIC_REDIRECT, FOLLOWUP_DEFER, PRICE_NEGOTIATE, PROVISION_ANSWER, SCHED_FLEX_ANSWER, ESCALATION_ANSWER, DOCUMENTS_ANSWER, MORTGAGE_ANSWER, NEIGHBORHOOD_ANSWER, COMPARISON_ANSWER, FEATURE_ANSWER, BYE_GRACEFUL, BYE_AGAIN, SOFT_REFUSAL_CLOSE, VISIT_CONFIRM_ASK, EXIT_CRITERIA_CHECK, EXIT_CRITERIA_CHECK_2, EXIT_CRITERIA_CHECK_3, buildProvisionPersuasion, buildProvisionRule, buildProvisionDecision } from '../llm/prompts';
import { OFFENSE_WARNINGS, STRIKE_1_RESPONSES, STRIKE_2_RESPONSES } from '../antiabuse/strikes';

interface GenerationKey {
  /** Bank key — matches the situation name the picker will use (see src/data/responses.ts). */
  key: string;
  /** The code-built sentence(s) this key replaces. Meaning is anchored to these. */
  sources: string[];
  /** How many variants to ask for per generation call. */
  count: number;
  /** Key-specific instructions: what meaning must be preserved, what must not appear. */
  instructions: string;
  /** Every accepted variant must match ALL of these (meaning anchors — e.g. the
   *  fee amounts and the "Дали се согласувате" question must never be lost). */
  required: RegExp | RegExp[];
  /** Additional per-key banned tokens on top of the global BANNED list. */
  banned?: RegExp[];
  /** Variants must end with '?'. */
  question: boolean;
  /** Placeholders the key uses, e.g. ['location'] for "{location}" — each must
   *  appear exactly once and no other placeholder is allowed. */
  placeholders?: string[];
  /** Per-key max length override (default 400) — rationale answers with a
   *  confirm + bind-both-sides + close read naturally longer. */
  maxLen?: number;
  /** Keep the source sentences IN the bank (after the generated variants).
   *  For keys whose sources are USER-DICTATED wordings that must stay
   *  servable verbatim — generation only extends the pool, never replaces
   *  the approved lines. */
  keepSources?: boolean;
}

// --- The persona's voice, restated for the generator -------------------------
const VOICE_SYSTEM = `
Ти генерираш варијанти на пораки за Лина, продажен асистент во агенцијата за недвижности Metropolis.

ГЛАС (СТРОГО):
- САМО прво лице — „Јас“. Никогаш трето лице („Лина ќе...“, „таа ќе...“).
- Секогаш формално обраќање „Вие“ со голема буква: „Вие“, „Ваш“, „Ви“, „Ве“, „Вас“. НИКОГАШ неформално „ти“/„тебе“/„твој“/„твое“.
- ИСКЛУЧИВО македонски јазик — оригинален, точен, без туѓи зборови (не руски, не српски, не бугарски, не англиски), без мешање кирилица и латиница во ист збор.
- Природен, разговорен тон во целосни реченици — без роботски листи, без загради-објаснувања.

ЗАБРАНИ:
- Никогаш не започнувај со „Почит“ или „Почитувани“.
- Никогаш не користи „Супер. Уште неколку прашања.“ или „Одлично, уште последниве информации и завршуваме.“
- Никогаш линкови, никогаш „ID“/„ИД“.
- Никакви факти за недвижности, цени или надомести — не измислувај податоци.
- Зборот „имот“ НЕ се користи — за секој имот/стан/простор во одговорот секогаш пиши „недвижност“ („имот“ значи плац/земјиште).

ИЗЛЕЗ:
- Одговори ИСКЛУЧИВО со JSON низа од стрингови — без markdown, без коментар, без објаснувања.
- Секоја варијанта: исто значење, иста формалност, природна варијација (различен почеток, различен редослед на зборови, различни синоними). Не заменувај само еден збор во иста реченица.
`.trim();

// First batch: greeting + patience + no-match (both the location and plain form).
// More keys come in later batches — one entry each, then rerun.
const SPEC: GenerationKey[] = [
  {
    key: 'greeting',
    sources: INITIAL_GREETINGS,
    count: 20,
    instructions: 'Поздрав + претставување (Јас сум Лина) + прашање дали клиентот бара купување или изнајмување.',
    required: /(?:куп|изнајм|кириј)/iu,
    question: true,
  },
  {
    key: 'patience.line',
    sources: [PATIENCE_LINE],
    count: 15,
    instructions: 'Клиентот пишува додека Лина го проверува сопственикот — кратко, трпеливо соопштение дека го контактира сопственикот и ќе извести штом добие одговор. БЕЗ прашање, БЕЗ ветување на посета, БЕЗ спомнување на надомест.',
    required: /(?:сопственик|достапност|известам|одговор|контактирам)/iu,
    question: false,
  },
  // availability.ack WAS generated here. The family is retired: availability
  // is the feed column `dostapno_od`, so the sentence is composed in code
  // (src/llm/prompts.ts, buildAvailabilityClaim) and must never hedge "it is in
  // our base" over a row the feed marks as available — the [12:35] capture.
  // Regenerating this file must not bring the pool back.
  // property.liked: enthusiasm + visit offer — the client expressed interest
  // in a SPECIFIC property ("mi se svigja 89", "mi fati oko 94", "go sakam")
  // or asked about it by EB. Acknowledge the choice, OFFER a visit. The fee
  // comes LATER (after 'да') — never here.
  {
    key: 'property.liked',
    sources: [
      'Одличен избор! Дали би сакале да организирам посета, за да го погледнете во живо?',
      'Мило ми е што Ви се допаѓа! Дали би сакале да закажеме термин за разгледување?',
    ],
    count: 12,
    instructions: 'Клиентот покажа интерес за КОНКРЕТЕН недвижност (им го дал Евидентениот број или кажа дека му се допаѓа / го забележал од огласот). ПОТВРДИ го изборот позитивно (Одличен избор / Мило ми е што Ви се допаѓа / Супер избор), па ПРАШАЈ дали сакаат да организираш посета / закажеш термин за разгледување. Мора да заврши со ПРАШАЊЕ. БЕЗ износи, БЕЗ надомест, БЕЗ детали за недвижноста (квадрати/кат/населба), БЕЗ Евидентен броеви. Топол, ентузијастички но професионален тон.',
    required: [/(?:посета|разгледување|термин|погледнете|видите)/iu, /\?$/u],
    banned: [/\d/, /евра|денари/, /надомест/, /провизи/],
    question: true,
  },
  // property.which.anchor — the client asks WHICH flat is being discussed
  // ("ZA KOJ STAN STANUVA ZBOR ?", "koj stan go odbravme", "za stanot sto go
  // odbravte"). The answer NAMES the anchored property (EB + neighbourhood +
  // price) and asks whether the choice stands. It must never re-disclose the
  // fee or offer another batch.
  {
    key: 'property.which.anchor',
    sources: [
      'За станот што го одбравте — Евидентен број {eb} во {location}, {price} евра. Дали останува Вашиот избор?',
      'Зборуваме за Евидентен број {eb} во {location}, со цена од {price} евра — тоа е станот што го избравте. Дали изборот останува ист?',
    ],
    count: 10,
    instructions: 'Клиентот прашува ЗА КОЈ СТАН зборуваме (по претходно избрана недвижност од понудената листа). Одговори со Евидентен број {eb}, населбата {location} и цената {price} евра — тоа е станот што го одбрал. Мора да ги содржи {eb}, {location} и {price} и да заврши со ПРАШАЊЕ дали изборот останува (Дали останува Вашиот избор? / Дали остануваме на него? / Дали одлуката е иста?). БЕЗ надомест, БЕЗ провизија, БЕЗ денари, БЕЗ нови недвижности. Варирај го воведот (За станот што го одбравте / Зборуваме за / Станува збор за) и прашањето, но држи го Евидентен број природно вметнат.',
    required: [/\{eb\}/, /\{location\}/, /\{price\}/, /\?$/u],
    banned: [/\d+\s*(?:денари|ден|den)/iu, /надомест/, /провизи/],
    question: true,
    placeholders: ['eb', 'location', 'price'],
  },
  // property.which.none — the WHICH question arrived with NO anchor (nothing
  // shown or bound yet). Ask for the Евидентен број; never guess a property.
  {
    key: 'property.which.none',
    sources: [
      'Не можам да одредам за кој стан зборувате — кажете ми го Евидентен број (на пр. „станот со број 88“) и веднаш ќе Ви кажам детали.',
      'За да бидам прецизна, кажете ми го Евидентен број на станот за кој зборуваме (на пример „88“).',
    ],
    count: 8,
    instructions: 'Клиентот прашува за кој стан зборуваме, но во сесијата нема врзан недвижност. Кажи ѝ дека не можеш да одредиш и ПОБАРАЈ Евидентен број (пример „88“). Мора да заврши со ПРАШАЊЕ и да содржи „Евидентен број“. БЕЗ измислен број како вистински недвижност, БЕЗ цени, БЕЗ надомест, БЕЗ понуда на опции.',
    required: [/Евидентен број/iu, /\?$/u],
    banned: [/\d{2,}\s*евра/iu, /надомест/, /провизи/],
    question: true,
  },
  // address.exact: the client asks for the EXACT street/address ("потoчно која
  // улица?", "точно која адреса?", "на која адреса е?") — address PRIVACY is
  // absolute: the exact address is revealed ONLY 2 hours before the arranged
  // visit (the system sends it), never in chat. Answer WITHOUT the street,
  // WITHOUT a question, WITHOUT a promise of "сега" — just the reveal time.
  {
    key: 'address.exact',
    sources: [
      'Точната адреса ќе ја добиете 2 часа пред посетата.',
      'Точната локација ќе ја дознаете на денот на посетата.',
      'Системот на откривање на точната локација на денот на посетата е правило по кое функционира Агенцијата.',
    ],
    count: 10,
    instructions: 'Клиентот ја бара ТОЧНАТА адреса/улица на недвижноста — адресата е тајна: откриј САМО кога ќе ја добие (2 часа пред посетата / на денот на посетата / непосредно пред самата посета). Клиентот може да биде упорен ("moram da znam kade e", "moram da znam za da se odlucam") — тогаш објасни дека тоа е ПРАВИЛО НА АГЕНЦИЈАТА. БЕЗ улица, БЕЗ број, БЕЗ населба, БЕЗ прашање, БЕЗ извинување. Варирај го воведот (Точната адреса / Адресата / Прецизната локација / Точната локација / Системот) и изразот (ќе ја добиете / ќе ја дознаете / ќе Ви ја испратам / ќе ја споделам / е правило по кое функционира Агенцијата).',
    required: /(?:адреса|локаци|ulica)/iu,
    banned: [/(?:улица\s+[А-ЯA-Z]|ул\.)/iu, /\d{1,3}\s*[а-яА-Я]?\s*(?:бр|број)/iu, /прашање|дали/i],
    question: false,
  },
  // address.why: the follow-up AFTER the protocol ("зошто?", "za sto?",
  // "dali e regularno?") — explain WHY the address is secret: agency rule,
  // owner protection, serious-buyer filter. Same privacy wall: no street,
  // no number, no question back.
  {
    key: 'address.why',
    sources: [
      'Затоа што тоа се правилата на Агенцијата кои сите ги почитуваме.',
      'Причината е заштита на сопственикот — адресата се открива само на сериозен заинтересиран на денот на посетата.',
    ],
    count: 8,
    instructions: 'Клиентот прашува ЗАШТО адресата е тајна ("зошто", "za sto", "dali e regularno") — објасни ПРАВИЛОТО на Агенцијата како причина (заштита на сопственикот, филтрирање сериозен интерес, стандардна постапка). БЕЗ улица, БЕЗ број, БЕЗ прашање. Тон: јасен, професионален.',
    required: /(?:правило|правила|заштит|постапк|политик)/iu,
    banned: [/(?:улица\s+[А-ЯA-Z]|ул\.)/iu, /прашање|дали/i],
    question: false,
  },
  {
    key: 'no.match.location',
    sources: ['За жал, моментално немам слободни недвижности во {location} што одговараат на Вашите критериуми. Дали сте отворени за други локации?'],
    count: 15,
    instructions: 'Нема слободни недвижности во бараната населба — извинување + прашање дали е отворен за други локации. Задржи го {location} буквално, на истото место во реченицата.',
    required: /(?:жал|немам|слободни)/iu,
    question: true,
    placeholders: ['location'],
  },
  {
    key: 'no.match.plain',
    sources: ['За жал, моментално немам слободни недвижности што одговараат на Вашите критериуми. Дали би сакале да разгледаме други опции?'],
    count: 15,
    instructions: 'Нема слободни недвижности што одговараат на критериумите — извинување + прашање дали би сакале да разгледаме други опции.',
    required: /(?:жал|немам|слободни)/iu,
    question: true,
  },
  // --- batch 2: more fallback states + fee/closers/warnings -----------------
  {
    key: 'fallback.discovery',
    sources: [FALLBACKS.discovery],
    count: 12,
    instructions: 'Клиентот е во фаза на разјаснување — прашај ги критериумите што недостасуваат (дел од градот, спални соби, буџет). БЕЗ цени, БЕЗ надомест, БЕЗ недвижност.',
    required: /(?:кој дел|спални|цена|буџет|локаци)/iu,
    question: true,
  },
  {
    key: 'fallback.presentation',
    sources: [FALLBACKS.presentation],
    count: 12,
    instructions: 'Подготвени се предлози што одговараат на критериумите — прашај дали би сакале посета на некој од нив. БЕЗ цени, БЕЗ надомест, БЕЗ конкретни Евидентен броеви.',
    required: /(?:посета|предлози|организираме|одговара)/iu,
    question: true,
  },
  // choice.congrats — THE PROTOCOL OPENING (owner-dictated, the [10:06]
  // capture): when the client COMMITS to a property («го избрав станот 63»,
  // «се одлучив за станот», «тој е мојот избор») the turn opens with «Ви
  // честитам на изборот» and then serves the visit-fee explanation — the fee
  // line is `fee.ask.<service>`, appended by the handler. This pool carries
  // ONLY the congratulation: no figures (the fee pool holds the sanctioned
  // ones), no question (the fee ask ends the turn with its consent question).
  {
    key: 'choice.congrats',
    sources: [
      'Ви честитам на изборот! Тоа беше вистинска одлука — горд сум што Ве водам низ овој процес.',
      'Ви честитам на изборот — оваа недвижност е навистина за Вас.',
    ],
    count: 4,
    instructions: 'Клиентот ГО ИЗБРА недвижноста (рекол «го избрав», «се одлучив», «тој е мојот избор»). Честитај на изборот — топло и професионално. БЕЗ прашање, БЕЗ износи, БЕЗ надомест (тој доаѓа во следната реченица), БЕЗ Евидентен броеви.',
    required: /честит/iu,
    banned: [/\d/, /надомест/, /денари|евра/, /провизи/, /\?$/u],
    question: false,
  },
  {
    key: 'fee.ask.buy',
    sources: [buildFeeAsk('buy')],
    count: 12,
    instructions: 'Купување — откриј го надоместот за разгледување: 500 денари (10 евра), нагласи дека купувачот НЕ плаќа провизија (0%), и прашај дали се согласува. Задржи ги ТОЧНИТЕ износи.',
    required: [/500\s*денари/i, /(?:не плаќате|0\s*%|провизиј)/i, /Дали се согласувате/],
    question: true,
  },
  {
    key: 'fee.ask.rent',
    sources: [buildFeeAsk('rent')],
    count: 12,
    instructions: 'Изнајмување — откриј го надоместот за разгледување: 300 денари (5 евра), и прашај дали се согласува. Задржи ги ТОЧНИТЕ износи.',
    required: [/300\s*денари/i, /Дали се согласувате/],
    question: true,
  },
  {
    key: 'fee.persuade.1.buy',
    sources: [feePersuasion('buy', 1)],
    count: 10,
    instructions: 'Клиентот го одби надоместот прв пат (купување) — убеди со вредност: 500 денари (10 евра) е единствениот трошок, купувачот НЕ плаќа провизија (0%). Задржи ги ТОЧНИТЕ износи.',
    required: [/500\s*денари/i, /(?:не плаќате|0\s*%|провизиј)/i, /(?:размислите|би можеле|вредност)/i],
    question: true,
  },
  {
    key: 'fee.persuade.1.rent',
    sources: [feePersuasion('rent', 1)],
    count: 10,
    instructions: 'Клиентот го одби надоместот прв пат (изнајмување) — убеди со вредност: 300 денари (5 евра) е симболичен. Задржи ги ТОЧНИТЕ износи.',
    required: [/300\s*денари/i, /(?:размислите|би можеле|вредност)/i],
    question: true,
  },
  {
    key: 'fee.persuade.2.buy',
    sources: [feePersuasion('buy', 2)],
    count: 10,
    instructions: 'Клиентот го одби надоместот ВТОР пат (купување) — престани со продажба, прашај што го загрижува околу 500 денари, потсети на 0% провизија, понуди решение заедно.',
    required: [/500\s*денари/i, /загрижува/, /(?:не плаќате|0\s*%|провизиј)/i],
    question: true,
  },
  {
    key: 'fee.persuade.2.rent',
    sources: [feePersuasion('rent', 2)],
    count: 10,
    instructions: 'Клиентот го одби надоместот ВТОР пат (изнајмување) — престани со продажба, прашај што го загрижува околу 300 денари, понуди решение заедно.',
    required: [/300\s*денари/i, /загрижува/],
    question: true,
  },
  // fee.why: the client asks WHY the visit fee exists ("зошто наплаќате
  // посета?", "зошто надомест?", "никој не го прави тоа") in closing — a
  // QUESTION, not a refusal. Lina ANSWERS with the agency's rationale: the
  // fee is the agency's FILTER that recognizes REAL clients; for a serious
  // client it is symbolic; it enables quality and selective service for
  // genuinely interested clients. Ends with the agreement question so the
  // funnel keeps moving. Deliberately service-agnostic and amount-free: the
  // exact sum (500/300 денари) was already disclosed in the fee.ask — this
  // line explains the WHY, it never re-states the price or the 0% commission.
  {
    key: 'fee.why',
    sources: [
      'Надоместот за посета е филтер на агенцијата со кој ги препознаваме вистинските клиенти. За сериозен клиент тој е симболичен — вака функционира нашата агенција: симболична цена со која се овозможува квалитетна и селективна услуга за навистина заинтересираните клиенти. Дали се согласувате со овој услов за да продолжиме?',
      'Посетата ја наплаќаме затоа што надоместот е филтер со кој ги препознаваме вистинските клиенти. За сериозен клиент тој е чисто симболичен и обезбедува квалитетна, селективна услуга за навистина заинтересираните. Дали се согласувате со овој услов?',
    ],
    count: 10,
    // [09:0x] family widened: the WHY question now includes the universal-nobody
    // and you-charge-policy frames ("никoj не зема пари за посета", "само вие
    // работите така", "ако гледам 10 стана тоа се 5000 од мој џеб") — the
    // answer stays the FILTER rationale; it never confirms a market and never
    // names the buy script unless the client declared it.
    instructions: 'Клиентот прашува ЗОШТО се наплаќа посетата („зошто наплаќате посета?“, „зошто надомест?“, „никој не го прави тоа“, „никoj не зема пари за посета“, „само вие таква работа правите“) — одговори со образложение: надоместот е филтер на агенцијата со кој се препознаваат вистинските клиенти; за сериозен клиент е симболичен и овозможува квалитетна и селективна услуга за навистина заинтересираните клиенти. Природен, уверлив, неодбранбен тон. Заврши со прашање дали се согласува. БЕЗ износи, БЕЗ провизија, БЕЗ спомнување на стан/куќа/деловен простор, БЕЗ Евидентен броеви.',
    required: [/(?:филтер|филтрираме|филтрира|препознава|препознаеме|препознаваат|препознаваме|издвојуваме|одвојуваме|избираме|одбираме|разликуваме)/iu, /(?:симболич)/iu, /(?:квалитетн|квалитет|селективн|селекци)/iu, /(?:Дали се согласувате|Дали го прифаќате|Дали би прифатиле|Дали ова Ви одговара|Дали Ви одговара|Дали може да се согласиме|Дали сте согласни|Дали се согласуваме)/],
    banned: [/\d/, /евра|денари/, /провизиј/, /купувач|кираџи|станар/, /0\s*%/, /адвокат|нотар/, /Евидентен|ID|ИД/],
    question: true,
  },
  // fee.rules: the client files the visit fee under "just your agency's
  // policy" ("тоа се правилата на агенцијата кои важат и за мене и за Вас",
  // "тоа се Вашите правила", "вашата политика е таква") — the [12:40] live
  // serve. Lina CONFIRMS it is agency policy AND shows it binds both sides:
  // the same rules for clients and agency (equal fee for everyone, the
  // commission is the owner's, decisions follow criteria — not mood). Ends
  // with the agreement ask. Amount-free (the sum was already disclosed).
  {
    key: 'fee.rules',
    sources: [
      'Точно — ова се правилата на нашата агенција, и важат подеднакво за Вас и за нас. Никој кај нас не е над правилата: сите клиенти го плаќаат истиот симболичен надомест за посета, а провизијата е на сопственикот. Сè зависи од Вашите критериуми, не од расположението — затоа побаруваме истиот услов од секого. Дали се согласувате со овој услов за да продолжиме?',
    ],
    count: 10,
    instructions: 'Клиентот го става надоместот за посета под „тоа се само правилата на Вашата агенција“ („тоа се правилата на агенцијата кои важат и за мене и за Вас“, „тоа се Вашите правила“, „вашата политика е таква“) — ПОТВРДИ дека е точно, ова се правилата на агенцијата, И покажи дека правилата важат ЗА ДВЕТЕ СТРАНИ подеднакво: сите клиенти го плаќаат истиот симболичен надомест, никој не е над правилата, сè зависи од критериумите а не од расположение. Природен, топол, уверен тон без одбранбеност. Заврши со прашање дали се согласува. БЕЗ износи, БЕЗ провизија (само „провизијата е на сопственикот“ ако е потребно), БЕЗ Евидентен броеви.',
    required: [/(?:правил|политик|деловник)/iu, /(?:Вас и за нас|нас и за Вас|двете странки|подеднакво|сите клиенти|никој не е над|ист[ио]т[оа] (?:правило|услов)|еднакво)/iu, /(?:Дали се согласувате|Дали го прифаќате|Дали би прифатиле|Дали ова Ви одговара|Дали Ви одговара|Дали сте согласни|Дали се согласуваме|се согласувате ли|можеме ли да се договориме)/],
    banned: [/\d/, /евра|денари/, /0\s*%/, /адвокат|нотар/, /Евидентен|ID|ИД/],
    question: true,
    maxLen: 480,
  },
  // fee.rule.hold: the SECOND resistance rung (see feeLadder in prompts.ts).
  // One persuasion is the whole budget — from here Lina stops selling and
  // states the fact the client argues with: the visit fee is the agency's
  // published rule (in our ценовник, on every offer), the same for every
  // client, never her personal decision. Amount-free (the sum was disclosed
  // in the fee.ask) and ending with the agreement ask.
  {
    key: 'fee.rule.hold',
    sources: [
      'Ова е востановено правило на Агенцијата и се применува за секој клиент без исклучок — надоместот за посета е дел од нашиот официјален ценовник, ист за сите, а не моја лична одлука. Дали се согласувате со овој услов за да продолжиме?',
    ],
    count: 10,
    instructions: 'Клиентот се противи на надоместот ВТОР пат — не убедувај повеќе, туку соопшти го ФАКТОТ: надоместот за посета е востановено правило на Агенцијата, запишано во нашиот официјален ценовник и исто за секој клиент, без исклучоци; тоа не е лична одлука на агентката. Смирен, професионален, ненаметлив тон. Заврши со прашање дали се согласува. БЕЗ износи, БЕЗ провизија, БЕЗ 0%, БЕЗ Евидентен броеви, БЕЗ нови аргументи за вредност.',
    required: [/(?:правил|политик|ценовник|деловник)/iu, /(?:секој клиент|сите клиенти|без исклучок|ист за сите|подеднакво)/iu, /(?:Дали се согласувате|Дали го прифаќате|Дали Ви одговара|Дали сте согласни|Дали се согласуваме)/],
    banned: [/\d/, /евра|денари/, /провизиј/, /0\s*%/, /адвокат|нотар/, /Евидентен|ID|ИД/],
    question: true,
    maxLen: 480,
  },
  // fee.decide: the FINAL rung. The client kept pushing after the value
  // (rung 1) and the agency rule (rung 2) — nothing left to persuade. Lina
  // asks for the DECISION: book the visit under the stated conditions, or
  // not. The answer drives the funnel (yes → contact collection, no → the
  // graceful close). Owner-specified wording, no new arguments, no figures.
  {
    key: 'fee.decide',
    sources: ['Да го решиме ова едноставно: дали да ја закажам посетата по наведените услови или не? Одлуката е Ваша.'],
    count: 8,
    instructions: 'Клиентот продолжува да се противи на надоместот откако веќе ја слушнал вредноста и правилото на Агенцијата — престани со убедување и побарај ЈАСНА ОДЛУКА: дали да се закаже посетата по наведените услови или не, нагласувајќи дека одлуката е негова. Кратко, смирено, без нови аргументи. Заврши со прашањето за одлуката. БЕЗ износи, БЕЗ провизија, БЕЗ Евидентен броеви.',
    required: [/дали\s+да\s+(?:ја\s+)?закажам/iu, /(?:Одлуката е Ваша|одлуката е ваша|Вие одлучувате|Ваша е одлуката|решението е Ваше)/iu],
    banned: [/\d/, /евра|денари/, /провизиј/, /0\s*%/, /адвокат|нотар/, /Евидентен|ID|ИД/],
    question: true,
    maxLen: 300,
  },
  // fee.pivot.neighborhood: the client pushes back on the viewing fee
  // ("зошто наплаќате посета?", "никoj не го прави тоа", "не сакам да
  // платам") — instead of pushing the fee, Lina OFFERS the remaining
  // properties in OTHER neighborhoods ("if available"). This is a DECLARATIVE
  // lead-in: it acknowledges the pushback and offers alternatives — the
  // property cards and the pick-closer follow in the NEXT lines (code-built,
  // like every presentation). No question mark (the closer asks), no amounts,
  // no fee rationale, no concrete properties or neighborhoods (the cards
  // carry those).
  {
    key: 'fee.pivot.neighborhood',
    sources: [
      'Разбирам. Доколку сакате, можам да Ви понудам и други недвижности во други населби — еве што имам:',
      'Во ред, целосно Ве разбирам. Можам да Ви покажам и други опции во други делови од градот:',
    ],
    count: 10,
    instructions: 'Клиентот се противи на надоместот за посета („зошто наплаќате посета?“, „никој не го прави тоа“) — наместо да инсистираш на надоместот, понуди му други недвижности во ДРУГИ населби (самите алтернативи следат во следната порака, НЕ ги именувај тука). Соопштение кое најпрво покажува разбирање (Разбирам / Во ред / Се извинете / Јас Ве разбирам...), па понуда да погледне други опции во друга населба / друг дел од градот. Природен, ненаметлив, топол тон. БЕЗ прашалник — линијата завршува со две точки (:). БЕЗ износи, БЕЗ зборот надомест, БЕЗ провизија, БЕЗ Евидентен броеви, БЕЗ имиња на конкретни населби, БЕЗ конкретни недвижности, БЕЗ спомнување на стан/куќа/деловен простор.',
    required: [/(?:друга населба|други населби|друг дел од градот|други делови од градот|друга локаци|други опции|други недвижности|други понуди|останатите делови|останати делови|останати населби)/iu, /(?:понудам|покажам|предложам|погледнеме|разгледаме|издвоив|издвојам|подготвив|подготвам|понудив|сподел)/iu],
    banned: [/\d/, /евра|денари/, /надомест/, /провизиј/, /Евидентен|ID|ИД/, /улиц|булевар|бул\./],
    question: false,
  },
  // bye.graceful: the client says goodbye ("cao", "ne fala ti cao", "се
  // гледаме") — the [13:2x] ending. She helped enough; the farewell is SHORT,
  // warm, thanks for the time, and ends with „Се најдобро!" — NEVER a
  // question, NEVER an offer of further help (the exact anti-pattern the
  // client complained about).
  // bye.again: a SECOND goodbye in the SAME session ("Ne fala" → "Cao") —
  // every bye.graceful variant shares the thank-you-for-your-time skeleton,
  // so the repeat sounded robotic. The repeat serve is a SHORT parting with
  // NO thank-you: no skeleton, no repeat, no question, no help-offer.
  {
    key: 'bye.again',
    sources: [BYE_AGAIN],
    count: 6,
    instructions: 'Клиентот се проштава ВТОР ПАТ во истиот разговор („не фала“ па „чао“) — благодарноста веќе е кажана. МНОГУ КРАТКА проштална фраза БЕЗ благодарност: „Пријатно“, „До нареден пат“, „Поздрав“ или комбинација. Ова е ВИБЕР чет — без гледање/слушање: ЗАБРАНЕТО „се гледаме“ и „се чуеме“. ЗАБРАНЕТО уште: зборот благодарност (благодарам/фала/заблагодарам), прашање, понуда за помош, спомнување на недвижности/критериуми. Максимум 8 зборови, завршува со извичник.',
    required: [/(?:пријатно|поздрав|нареден пат)/iu, /!\s*$/u],
    banned: [/\?/, /благодарам|заблагодарам|фала\b|издвоен|одвоен|помогнам|доколку Ви затреба|туку сум/, /се\s+гледаме|се\s+чуеме|гледање|слушање/, /критериум|сопственик|имот|недвижност|стан/, /\d/],
    question: false,
    maxLen: 60,
  },
  {
    key: 'bye.graceful',
    sources: [BYE_GRACEFUL],
    count: 10,
    instructions: 'Клиентот се разбира („чао“, „не фала ти чао“, „до гледање“, „се гледаме“). КРАТКА топла проштална реченица: благодари за издвоеното време и завршува со „Се најдобро!“. ЗАБРАНЕТО: прашање на крајот, понуда за понатамошна помош („доколку Ви затреба… туку сум“, „можам ли да Ви помогнам“), спомнување на недвижности/критериуми/сопственици. Само проштај, топло и кратко (максимум две реченици).',
    required: [/(?:благодарам|фала|Ви посакувам|се гледаме)/iu, /Се најдобро|најдобро!/iu],
    banned: [/\?/, /доколку Ви затреба|доколку во иднина|туку сум|можам ли да Ви помогнам|помогнам со уште нешто|критериум|сопственик|недвижност|стан|кириј|надомест|Евидентен|ID|ИД/, /\d/],
    question: false,
    maxLen: 160,
  },
  // soft.refusal.close: a BARE decline ("ne sakam", "не фала") right after an
  // answer — the client is done with this topic. She respects the decision,
  // notes the criteria stay registered (contact comes to HIM), and closes
  // with „Се најдобро!" — no question, no re-offer ask.
  {
    key: 'soft.refusal.close',
    sources: [SOFT_REFUSAL_CLOSE],
    count: 10,
    instructions: 'Клиентот одбива со кратка реченица („не сакам“, „не фала“, „не, благодарам“) веднаш по одговорот — готов е со темата. ПОЧИТУВАЈ ја одлуката без убедување: спомни дека критериумите остануваат забележани и дека ако се појави нешто соодветно ВИЕ ќе го контактирате. Заврши со „Се најдобро!“. ЗАБРАНЕТО: прашање на крајот, повторна понуда/убедување, спомнување на конкретни недвижности или износи.',
    required: [/(?:разбирам|почитувам|Ваша одлука|Вашата одлука|Вашиот став|одлуката)/iu, /(?:ќе Ве контактирам|ќе Ве известам|ќе Ве побарам|ќе Ви се јавам|повторно ќе Ве побарам)/iu, /Се најдобро|најдобро!/iu],
    banned: [/\?/, /доколку Ви затреба|доколку во иднина|туку сум|можам ли да Ви помогнам|помогнам со уште нешто/, /\d/, /евра|денари/, /Евидентен|ID|ИД/],
    question: false,
    maxLen: 260,
  },
  // visit.confirm.ask: the [19:56] funnel-order rule. A visit-timing
  // QUESTION ("koga bi mozelo da se poseti") gets the owner-contact confirm
  // ask FIRST — the fee is disclosed only after the client agrees. Every
  // variant MUST end with the confirm question and MUST NOT name any fee
  // amount (the fee comes later, from fee.ask.rent/buy).
  // exit.criteria.check: the client WANTS to end the conversation ("se
  // predomisliv", "ke si piseme drugoat", "moram da prekina") — BEFORE the
  // farewell Lina asks the one last-chance question: does any offered option
  // have a chance? The first two sources are the owner-dictated wordings (the
  // exact lines from the V16K11 capture — meaning anchors); the third anchors
  // the generated variations. ONE question, no farewell inside (the farewell
  // comes after the client's answer), amount-free, EB-free, property-free.
  {
    key: 'exit.criteria.check',
    sources: [EXIT_CRITERIA_CHECK, EXIT_CRITERIA_CHECK_2, EXIT_CRITERIA_CHECK_3],
    count: 6,
    instructions: 'Клиентот сака да ја заврши разговорот („се предомислив“, „ќе си пишеме другпат“, „морам да прекинам“) — ПРЕД да се поздравите, прашајте го ЕДНО последно прашање: дали НЕКОЈА од понудените опции има шанса кај него / ги задоволува неговите критериуми. ТОЧНО ЕДНО прашање на крајот (завршува со „?“), кратко (1–2 реченици), топло и ненаметливо. ЗАБРАНЕТО: проштална фраза (пријатно/поздрав/се гледаме/чао), било каков износ или валута, Евидентен број, адреса, населба, спомнување на конкретна недвижност, понуда на нови недвижности, надомест/провизија, „доколку Ви затреба… туку сум“.',
    required: [/(?:пред\s+да|уште\s+еднаш|последен\s+пат)/iu, /(?:понуден|предложен|издвоен)/iu, /(?:шанса|критериум|одговара|допага)/iu, /\?\s*$/u],
    banned: [/пријатно|поздрав|се\s+гледаме|се\s+чуеме|чао|doviduvanje/, /\d/, /евр|денар|€|nadomest|надомест|провизиј/, /Евидентен|ID|ИД/, /стан\b|куќ\b|двособен|трисобен|населб/, /туку\s+сум|помогнам\s+со\s+уште/],
    question: true,
    maxLen: 200,
    keepSources: true,
  },
  {
    key: 'visit.confirm.ask',
    sources: [VISIT_CONFIRM_ASK],
    count: 10,
    instructions: 'Клиентот праша кога би можело да се посети недвижноста. Одговори со план во две-три реченици: ќе го контактираш СОПСТВЕНИКОТ за да ја провериш моменталната ДОСТАПНОСТ и ЦЕНА, и ако е сè во ред, ќе го договорите терминот за посета. ЗАДОЛЖИТЕЛНО заврши со прашање за согласност („Дали е тоа во ред со Вас?“ / „Дали сте согласни со тоа?“ / „Дали би сакале да го направам тоа?“). ЗАБРАНЕТО: било каков износ или валута (надоместот се соопштува ПОДОЦНА, по согласноста), спомнување на Евидентен број, адреса или конкретна недвижност.',
    required: [/сопствени/iu, /доступн/iu, /цена|цената/iu, /термин/iu, /\?\s*$/u],
    banned: [/\d/, /евр|денар|denar|evr|€|надомест|nadomest|такса|provizij|провизи|Евидентен|ID|ИД/],
    question: true,
    maxLen: 260,
  },
  // presentation.open: the LLM-free path's property cards need the SAME
  // descriptive framing the LLM gives ("За Вас ги издвоив…") — a short opener
  // in front of the cards, bank-backed so it varies. Generic on purpose: it
  // must work for ANY batch (the alternatives may span areas), so no
  // {location} and no property facts.
  {
    key: 'presentation.open',
    sources: [
      'За Вас ги издвоив следните опции што би можеле да Ви одговараат:',
      'Ви подготвив неколку предлози кои одговараат на Вашите критериуми:',
    ],
    count: 15,
    instructions: 'КРАТОК вовед во една реченица пред презентацијата на предлози — најави дека си издвоила/подготвила опции што би можеле да одговараат на неговите барања. БЕЗ цени, БЕЗ Евидентен броеви, БЕЗ надомест, БЕЗ имиња на населби, БЕЗ спомнување на стан/куќа/деловен простор. Природен, течен вовед.',
    required: /(?:издвоив|подготвив|понудив|предложив|опции|предлози|понуда)/iu,
    banned: [/\d/, /Евидентен|ID|ИД/, /евра|денари/, /стан|куќ|деловен|апартман/],
    question: false,
  },
  // presentation.open.anywhere: the client searched "било каде" (anywhere)
  // with a budget — the city-wide presentation needs a DESCRIPTIVE opener
  // naming the budget ({budget} placeholder) and the popular-neighborhood
  // ordering, so the LLM-free path reads like a real offering, not a bare
  // card list. The cards and the pick-closer follow in the NEXT lines.
  {
    key: 'presentation.open.anywhere',
    sources: [
      'Еве избор на станови до {budget} евра, почнувајќи од најбараните населби:',
      'Подготвив опции до {budget} евра — почнуваме од најпопуларните населби во Скопје:',
    ],
    count: 12,
    instructions: 'Клиентот бара недвижност НАСЕКАДЕ („било каде") со буџет {budget} евра — краток вовед пред презентацијата: најави избор на опции до {budget} евра, почнувајќи од најбараните/најпопуларните населби. Задржи го {budget} буквално, на истото место во реченицата. БЕЗ прашалник, БЕЗ цени, БЕЗ Евидентен броеви, БЕЗ надомест, БЕЗ имиња на конкретни населби, БЕЗ спомнување на стан/куќа/деловен простор, БЕЗ улици. Природен, течен вовед.',
    required: [/{budget}/, /(?:најбарани|најпопуларни|популарни|бараните)/iu, /(?:населб|делови од градот|локации)/iu],
    banned: [/\d{2,}/, /Евидентен|ID|ИД/, /денари/, /надомест/, /стан|куќ|деловен|апартман/, /улиц|булевар|бул\./],
    question: false,
    placeholders: ['budget'],
  },
  {
    key: 'closer.presentation',
    sources: PRESENTATION_CLOSERS,
    count: 15,
    instructions: 'Завршно прашање по презентација на предлози — дали некој им се допаѓа и дали да организираме посета. БЕЗ цени, БЕЗ надомест, БЕЗ Евидентен броеви.',
    required: /(?:посета|организираме|одговара|допаѓа)/iu,
    question: true,
  },
  {
    key: 'closer.property_query',
    sources: PROPERTY_QUERY_CLOSERS,
    count: 12,
    instructions: 'Завршно прашање по опис на конкретна недвижност — дали им одговара и дали да организираме посета. БЕЗ цени, БЕЗ надомест, БЕЗ Евидентен броеви.',
    required: /(?:посета|организираме|одговара|допаѓа|разгледате)/iu,
    question: true,
  },
  {
    key: 'warn.1',
    sources: [...STRIKE_1_RESPONSES, OFFENSE_WARNINGS[1]],
    count: 8,
    instructions: 'ПРВА опомена за навредлив речник — официјален, формален тон, задржи го обраќањето „Господине“ и барањето да останеме професионални/пристојни. БЕЗ прашалник.',
    required: [/господине/i, /(?:професионалн|пристоен|културен|ве молам)/i],
    question: false,
  },
  {
    key: 'warn.2',
    sources: [...STRIKE_2_RESPONSES, OFFENSE_WARNINGS[2]],
    count: 8,
    instructions: 'ВТОРА (последна) опомена — официјален тон, задржи го обраќањето „Господине“, предупреди дека ова е последното предупредување пред прекинување на разговорот. БЕЗ прашалник.',
    required: [/господине/i, /(?:последна опомена|за последен пат|последното предупредување)/i],
    question: false,
  },
  // --- batch 3: deterministic ask builders (discovery intro, contact ask) --
  // greeting.open fires when the client opens with NO criteria at all ("zdravo")
  // — the property type is UNKNOWN, so these must never assume an apartment
  // (banned tokens enforce it) and must not self-introduce.
  {
    key: 'greeting.open',
    sources: [
      'Повелете. Дали Ве интересира купување или изнајмување на недвижност?',
      'Здраво. Ќе купувате нешто, или сакате да изнајмите?',
    ],
    count: 12,
    instructions: 'Клиентот само се поздрави („здраво“) без никакви критериуми — типот на недвижност е НЕПОЗНАТ. Поздрав + прашање дали бара купување или изнајмување. БЕЗ спомнување на стан, куќа, деловен простор или апартман; БЕЗ претставување по име. Почни со Здраво / Повелете / Добар ден / Добредојдовте.',
    required: [/^(?:Здраво|Добар ден|Добредојдовте|Повелете)/, /(?:куп|изнајм|кириј)/iu],
    banned: [/стан/, /куќ/, /деловен/, /апартман/],
    question: true,
  },
  {
    key: 'discovery.intro.house',
    sources: ['Здраво! За да Ви најдам најсоодветна куќа, ве молам кажете ми неколку детали.'],
    count: 10,
    instructions: 'Поздрав-вовед (КУЌА) — не прашувај ништо, најави дека ќе најдеш соодветна куќа и побарај неколку детали. БЕЗ прашалник, БЕЗ прашања.',
    required: /куќ/,
    question: false,
  },
  {
    key: 'discovery.intro.business',
    sources: ['Здраво! За да Ви најдам најсоодветен деловен простор, ве молам кажете ми неколку детали.'],
    count: 10,
    instructions: 'Поздрав-вовед (ДЕЛОВЕН ПРОСТОР) — не прашувај ништо, најави дека ќе најдеш соодветен деловен простор и побарај неколку детали. БЕЗ прашалник, БЕЗ прашања.',
    required: /деловен/,
    question: false,
  },
  // --- batch 4: the DISCOVERY QUESTIONS (no recap — just the missing ask, varied)
  // The recap ("Разбрав — барате …") was removed as robotic repetition; each
  // question now varies from the bank. Per-type keys so the wording always
  // carries the right property word (станот/куќата/деловниот) and never leaks
  // the other type (banned tokens enforce it).
  {
    key: 'discovery.ask.service.stan',
    sources: ['Дали станот го барате за купување или за изнајмување?'],
    count: 10,
    instructions: 'Прашај дали СТАНОТ е за купување или за изнајмување. НИКАКО не спомнувај куќа или деловен простор.',
    required: [/стан/, /(?:куп|изнајм|кириј)/iu],
    banned: [/куќ|деловен/],
    question: true,
  },
  {
    key: 'discovery.ask.service.house',
    sources: ['Дали куќата ја барате за купување или за изнајмување?'],
    count: 10,
    instructions: 'Прашај дали КУЌАТА е за купување или за изнајмување. НИКАКО не спомнувај стан или деловен простор.',
    required: [/куќ/, /(?:куп|изнајм|кириј)/iu],
    banned: [/стан|деловен/],
    question: true,
  },
  // THE TYPE IS UNKNOWN (the [04:17] capture): a flat, a house, a shop and a
  // plot all reach this key, so it may name NO property type at all — only the
  // market question. Same ban list as greeting.open, minus the greeting.
  {
    key: 'discovery.ask.service.any',
    sources: ['Дали Ве интересира купување на недвижност или претпочитате изнајмување?'],
    count: 10,
    instructions: 'Типот на недвижност е НЕПОЗНАТ (клиентот именувал само место). Прашај дали бара купување или изнајмување на НЕДВИЖНОСТ. НИКАКО не спомнувај стан, апартман, куќа, деловен простор или плац; БЕЗ поздрав.',
    required: [/(?:куп|изнајм|кириј)/iu],
    banned: [/стан/, /куќ/, /деловен/, /апартман/, /плац/],
    question: true,
  },
  // …and the location ask for the same unknown-type state: «во кој дел го барате
  // станот?» names a flat nobody said.
  {
    key: 'discovery.ask.location.any',
    sources: ['Во кој дел од градот ја барате недвижноста?'],
    count: 10,
    instructions: 'Типот на недвижност е НЕПОЗНАТ — прашај во кој дел од градот/која населба ја бара НЕДВИЖНОСТА. НИКАКО не спомнувај стан, куќа, деловен простор или плац.',
    required: [/(?:дел од градот|населба|локациј)/iu],
    banned: [/стан/, /куќ/, /деловен/, /плац/],
    question: true,
  },
  {
    key: 'discovery.ask.service.business',
    sources: ['Дали го барате за купување или за изнајмување?'],
    count: 10,
    instructions: 'Прашај дали ДЕЛОВНИОТ ПРОСТОР е за купување или за изнајмување. НИКАКО не спомнувај стан или куќа.',
    required: /(?:куп|изнајм|кириј)/iu,
    banned: [/стан|куќ/],
    question: true,
  },
  // --- ПЛАЦ (the [09:38] expansion): a land-plot client hears «плац», never
  // «стан»/«куќа» — same contract as the business keys right above.
  {
    key: 'discovery.intro.plac',
    sources: ['Здраво! За да Ви најдам најсоодветен плац, ве молам кажете ми неколку детали.'],
    count: 10,
    instructions: 'Поздрав-вовед (ПЛАЦ) — не прашувај ништо, најави дека ќе најдеш соодветен плац и побарај неколку детали. БЕЗ прашалник, БЕЗ прашања.',
    required: /плац/,
    banned: [/стан|куќ|деловен/],
    question: false,
  },
  {
    key: 'discovery.ask.service.plac',
    sources: ['Дали го барате плацот за купување или за изнајмување?'],
    count: 10,
    instructions: 'Прашај дали ПЛАЦОТ е за купување или за изнајмување. НИКАКО не спомнувај стан, куќа или деловен простор.',
    required: [/плац/, /(?:куп|изнајм|кириј)/iu],
    banned: [/стан|куќ|деловен/],
    question: true,
  },
  {
    key: 'discovery.ask.location.plac',
    sources: ['Во кој дел од градот го барате плацот?'],
    count: 10,
    instructions: 'Прашај во кој дел од градот го бара ПЛАЦОТ. НИКАКО не спомнувај стан, куќа или деловен простор.',
    required: [/плац/, /(?:дел од градот|населба|локаци)/iu],
    banned: [/стан|куќ|деловен/],
    question: true,
  },
  {
    key: 'discovery.ask.budget.plac',
    sources: ['До која цена го барате плацот?'],
    count: 10,
    instructions: 'Прашај до која цена го бара ПЛАЦОТ. НИКАКО не спомнувај стан, куќа или деловен простор.',
    required: [/плац/],
    banned: [/стан|куќ|деловен/],
    question: true,
  },
  {
    key: 'discovery.ask.location.stan',
    sources: ['Во кој дел од градот го барате станот?'],
    count: 10,
    instructions: 'Прашај во кој дел од градот го бара СТАНОТ. НИКАКО не спомнувај куќа или деловен простор.',
    required: [/стан/, /(?:дел од градот|населба|локаци)/iu],
    banned: [/куќ|деловен/],
    question: true,
  },
  {
    key: 'discovery.ask.location.house',
    sources: [
      'Во кој дел од градот ја барате куќата?',
      'Дали може да знам во кој дел од градот ја барате куќата?',
      'Кажете ми во кој дел од градот ја барате куќата?',
      'Дали имате дефинирано во која населба да биде куќата?',
    ],
    count: 12,
    instructions: 'Прашај во кој дел од градот / во која населба ја бара КУЌАТА — варирај го воведот (Дали може да знам… / Кажете ми… / Дали имате дефинирано…). НИКАКО не спомнувај стан или деловен простор.',
    required: [/куќ/, /(?:дел од градот|населба|локаци)/iu],
    banned: [/стан|деловен/],
    question: true,
  },
  {
    key: 'discovery.ask.location.business',
    sources: ['Во кој дел од градот го барате?'],
    count: 10,
    instructions: 'Прашај во кој дел од градот го бара ДЕЛОВНИОТ ПРОСТОР. НИКАКО не спомнувај стан или куќа.',
    required: /(?:дел од градот|населба|локаци)/iu,
    banned: [/стан|куќ/],
    question: true,
  },
  {
    key: 'discovery.ask.bedrooms.stan',
    sources: ['Колку спални соби би сакале да има станот?'],
    count: 10,
    instructions: 'Прашај колку спални соби треба да има СТАНОТ. НИКАКО не спомнувај куќа или деловен простор.',
    required: [/спални/, /стан/],
    banned: [/куќ|деловен/],
    question: true,
  },
  {
    key: 'discovery.ask.bedrooms.house',
    sources: ['Колку спални соби би сакале да има куќата?'],
    count: 10,
    instructions: 'Прашај колку спални соби треба да има КУЌАТА. НИКАКО не спомнувај стан или деловен простор.',
    required: [/спални/, /куќ/],
    banned: [/стан|деловен/],
    question: true,
  },
  {
    key: 'discovery.waiver.ack',
    sources: ['Во ред, големината не е проблем.'],
    count: 8,
    instructions: 'Потврди во ЕДНА кратка реченица дека големината/бројот на спални НЕ е проблем. НИКАКВИ објаснувања за начинот на служење, НИКАКВО спомнување на буџет или сума, НИКАКВИ placeholders (забрането е {budget}). Никогаш не спомнувај конкретен број на спални, никогаш не нудеше цена, никогаш не ветувај достапност.',
    required: [/големин|квадратур|спални/],
    banned: [/\{/, /почнувам|редам|најголеми\s+станови\s+во\s+понуда|буџет|\d{2,}\s*евра|спални соби би|достапен е|гарантирам/],
    question: false,
  },
  {
    key: 'discovery.ask.sqm.business',
    sources: ['Која површина (во м²) ја барате?'],
    count: 10,
    instructions: 'Прашај колку квадрати (површина во м²) треба да има ДЕЛОВНИОТ ПРОСТОР. НИКАКО не спомнувај стан или куќа.',
    required: /(?:површина|м²|m²|квадрат)/iu,
    banned: [/стан|куќ|спални/],
    question: true,
  },
  // owner.wholeDayRelay: the owner countered with a WHOLE DAY ("ке морам во
  // сабота, било кое време") — the relay carries the day and asks the CLIENT
  // to precise the clock. {day} = Macedonian day name, exactly once.
  {
    key: 'owner.wholeDayRelay',
    sources: ['Сопственикот не може во предложениот термин, но го нуди {day} во целост — било кое време му одговара. Во колку часот би сакале да дојдете?'],
    count: 10,
    instructions: 'Пренеси на клиентот дека сопственикот не може во предложениот термин, но го нуди целиот {day} (било кое време). Заврши со ПРАШАЊЕ за точниот час. Променливата {day} МОРА да се содржи точно еднаш (именка во еднина, без префикс). Никогаш не измислувај конкретен час, никогаш не спомнувај надомест.',
    required: [/\{day\}/, /\?$/u],
    // {day} must be DECLARED — an undeclared placeholder is rejected outright
    // by validateVariant (all 20 good variants of the first run died on this).
    placeholders: ['day'],
    // Bulgarian ъ leaked through ("възможност") — the persona voice forbids
    // non-Macedonian Cyrillic, so it is banned for this key.
    banned: [/\d{1,2}[:.]\d{2}(?!.*\{day\})/, /надомест|денари/, /ъ/],
    question: true,
  },
  // workdays.question: the client asks whether the AGENCY works a given day
  // ("VO NEDELA RABOTITE?") — answer the hours FIRST (office Mon–Fri 09–17,
  // VISITS until 21:00, weekends closed), then invite a visit in a working day.
  // NEVER a proposed slot. The two numbers are separate on purpose: a visit at
  // 18:00/19:00/20:00 is normal (the owner's 2026-11-11 rule), so a variant that
  // only says 09:00–17:00 tells an after-work client we don't work then.
  {
    key: 'workdays.question',
    sources: ['Работното време е од понеделник до петок, од 09:00 до 17:00 часот, а посетите ги организираме до 21:00 часот. Сабота и недела не работиме.'],
    count: 10,
    instructions: 'Одговори кои се работните денови и часови: понеделник до петок, канцеларијата работи од 09:00 до 17:00 часот, а посетите на недвижностите ги организираме до 21:00 часот. Сабота и недела НЕ се работат. Двата броја мора да стојат одделно — посета во 18:00, 19:00 или 20:00 е нормална. Ако клиентот прашува за сабота/недела, побарај му прошка и предложи работен ден. Кратко, учтиво, без измислени детали.',
    required: [/(?:понеделник|петок)/iu, /09[:.]?00/iu, /21[:.]?00/iu],
    banned: [/сабота\s+и\s+недела\s+(?:работиме|смe)/iu],
    question: false,
  },
  {
    key: 'discovery.ask.budget.stan',
    sources: ['До која цена го барате станот?'],
    count: 10,
    instructions: 'Прашај до која цена го бара СТАНОТ. НИКАКО не спомнувај куќа или деловен простор.',
    required: [/стан/, /(?:цена|евра)/iu],
    banned: [/куќ|деловен/],
    question: true,
  },
  {
    key: 'discovery.ask.budget.house',
    sources: ['До која цена ја барате куќата?'],
    count: 10,
    instructions: 'Прашај до која цена ја бара КУЌАТА. НИКАКО не спомнувај стан или деловен простор.',
    required: [/куќ/, /(?:цена|евра)/iu],
    banned: [/стан|деловен/],
    question: true,
  },
  {
    key: 'discovery.ask.budget.business',
    sources: ['До која цена го барате?'],
    count: 10,
    instructions: 'Прашај до која цена го бара ДЕЛОВНИОТ ПРОСТОР. НИКАКО не спомнувај стан или куќа.',
    required: /(?:цена|евра)/iu,
    banned: [/стан|куќ/],
    question: true,
  },
  {
    key: 'discovery.ask.budget.rent',
    sources: ['До колку евра месечна кирија би Ви одговарала?'],
    count: 10,
    instructions: 'Клиентот бара СТАН ПОД КИРИЈА — прашај до колку евра месечна кирија би му одговарала (месечен износ, не куповна цена). НИКАКО не спомнувај куќа или деловен простор; НИКАКО не прашувај „до која цена" (тоа е за купување).',
    required: [/кириј/, /(?:евра|евро)/iu],
    banned: [/куќ|деловен/, /куп/],
    question: true,
  },
  {
    key: 'discovery.ask.budget.rent.house',
    sources: ['До колку евра месечна кирија би Ви одговарала за куќата?'],
    count: 10,
    instructions: 'Клиентот бара КУЌА ПОД КИРИЈА — прашај до колку евра месечна кирија би му одговарала (месечен износ, не куповна цена). НИКАКО не прашувај „до која цена" (тоа е за купување).',
    required: [/кириј/, /куќ/],
    banned: [/куп/, /до која цена/],
    question: true,
  },
  {
    key: 'discovery.ask.budget.rent.business',
    sources: ['До колку евра месечна кирија би Ви одговарала за деловниот простор?'],
    count: 10,
    instructions: 'Клиентот бара ДЕЛОВЕН ПРОСТОР ПОД КИРИЈА — прашај до колку евра месечна кирија би му одговарала (месечен износ, не куповна цена). НИКАКО не прашувај „до која цена" (тоа е за купување).',
    required: [/кириј/, /деловен/],
    banned: [/куп/, /до која цена/],
    question: true,
  },
  {
    key: 'contact.ask.name',
    sources: ['За да можам веднаш да стапам во контакт со сопственикот, ве молам да ми го кажете Вашето име и презиме.'],
    count: 10,
    instructions: 'Побарај САМО име и презиме (телефонот на клиентот веќе е познат). НИКАКО не спомнувај телефон, тел., број. БЕЗ прашалник.',
    required: [/име и презиме/],
    banned: [/телефон|тел\.|број/],
    question: false,
  },
  {
    key: 'contact.ask.name.phone',
    sources: ['За да можам веднаш да стапам во контакт со сопственикот, ве молам да ми го кажете Вашето име и презиме, како и телефонски број за контакт.'],
    count: 10,
    instructions: 'Побарај име и презиме И телефонски број за контакт. БЕЗ прашалник.',
    required: [/име и презиме/, /телефон/],
    question: false,
  },
  // --- exhausted.ask: the selected area(s) are DRAINED — every matching
  // property was shown, so Lina ASKS whether to look in a DIFFERENT area (or
  // register the criteria). The client's next pure agreement widens the search
  // (the area lock releases). The line must never name concrete properties.
  // Two forms: {location} (the area that was searched) and plain (no area was
  // ever fixed). Semantics anchored: (1) exhausted meaning, (2) the offer to
  // look in another neighborhood, (3) the register-and-contact alternative.
  {
    key: 'exhausted.location',
    sources: ['Ги исцрпивме сите расположливи недвижности што одговараат на Вашите критериуми во {location}. Можам да ги забележам Вашите барања и да Ве контактирам штом се појави соодветна недвижност, или да погледнеме во друга населба?'],
    count: 12,
    instructions: 'Сите недвижности што одговараат на барањата во {location} се веќе прикажани — извести дека ги исцрпивме опциите во таа населба и понуди ДВЕ можности: (1) да ги забележи барањата и да го контактираат штом се појави соодветна недвижност, ИЛИ (2) да погледне во друга населба / друг дел од градот. Задржи го {location} буквално, на истото место во реченицата. Природен, разговорен тон. БЕЗ Евидентен броеви, БЕЗ цени, БЕЗ надомест, БЕЗ имиња на конкретни недвижности, БЕЗ улици, БЕЗ име на населба освен {location}.',
    // The three required tokens are deliberately WIDE: the LLM rephrases
    // naturally ("прегледавме" / "погледнавме" / "искористивме" for the
    // exhausted meaning; "сочувам" / "запишам" / "известам" for the
    // register-and-contact offer) — a narrow list rejects 9/12 good variants.
    required: [/(?:исцрпивме|исцрпени|исцрпани|немаме|нема повеќе|прикажавме|прегледавме|погледнавме|изгледавме|искористивме|искористени|поминавме|покажавме|изложивме|изложени|разгледавме)/iu, /(?:друга населба|друг дел од градот|друга локаци|други населби|некаде на друго место)/iu, /(?:забележам|запишам|зачувам|сочувам|евидентирам|регистрирам|контактирам|известам|бележам)/iu],
    banned: [/\d/, /Евидентен|ID|ИД/, /евра|денари/, /надомест/, /улиц|булевар|бул\./, /стан|куќ|деловен|апартман/],
    question: true,
    placeholders: ['location'],
  },
  // The PLACE form of the same line (the [21:46] capture): when the search was
  // moved onto a place the client named («Дајмонд Мол», «Порта Буњаковец»), the
  // drained line must speak about THAT place, never about the district it
  // happens to sit in — «Во Центар веќе ги погледнавме сите…» answers a place
  // question with a neighborhood the client never asked about.
  {
    key: 'no.match.place',
    sources: ['За жал, во моментов немам соодветна недвижност во близина на {place} што ги исполнува Вашите услови. Дали би размислиле и за некоја друга локација?'],
    count: 8,
    instructions: 'Нема ниту една недвижност во близина на {place} што одговара на барањата — кажи го тоа чесно и понуди да погледнете во друга локација / друг дел од градот. Задржи го {place} буквално со соодветен предлог (во близина на / околу). Природен, разговорен тон. БЕЗ Евидентен броеви, БЕЗ цени, БЕЗ надомест, БЕЗ имиња на конкретни недвижности, БЕЗ улици, БЕЗ име на населба.',
    required: [/(?:немам|нема|не располагам|ги немам)/iu, /(?:друга локаци|друг дел од градот|друга населба|други населби|пошироко|други делови од градот)/iu],
    banned: [/\d/, /Евидентен|ID|ИД/, /евра|денари/, /надомест/, /улиц|булевар|бул\./, /стан|куќ|деловен|апартман/],
    question: true,
    placeholders: ['place'],
  },
  {
    key: 'exhausted.place',
    sources: ['Околу {place} веќе ги погледнавме сите недвижности што одговараат на Вашите барања. Можам да ги забележам Вашите критериуми и да Ве контактирам штом се појави соодветна недвижност, или да погледнеме во друг дел од градот?'],
    count: 8,
    instructions: 'Сите недвижности што одговараат на барањата ОКОЛУ {place} се веќе прикажани — извести дека ги исцрптивме опциите околу тоа место и понуди ДВЕ можности: (1) да ги забележи барањата и да го контактираат штом се појави соодветна недвижност, ИЛИ (2) да погледне во друг дел од градот. Задржи го {place} буквално, на истото место во реченицата, со соодветен предлог (околу / во близина на). Природен, разговорен тон. БЕЗ Евидентен броеви, БЕЗ цени, БЕЗ надомест, БЕЗ имиња на конкретни недвижности, БЕЗ улици, БЕЗ име на населба.',
    required: [/(?:исцрпивме|исцрпени|исцрпани|немаме|нема повеќе|прикажавме|прегледавме|погледнавме|изгледавме|искористивме|искористени|поминавме|покажавме|изложивме|изложени|разгледавме)/iu, /(?:друг дел од градот|друга населба|други населби|некаде на друго место|друга локаци)/iu, /(?:забележам|запишам|зачувам|сочувам|евидентирам|регистрирам|контактирам|известам|бележам)/iu],
    banned: [/\d/, /Евидентен|ID|ИД/, /евра|денари/, /надомест/, /улиц|булевар|бул\./, /стан|куќ|деловен|апартман/],
    question: true,
    placeholders: ['place'],
  },
  {
    key: 'exhausted.plain',
    sources: ['Ги исцрпивме сите расположливи недвижности што одговараат на Вашите критериуми. Можам да ги забележам Вашите барања и да Ве контактирам штом се појави соодветна недвижност, или да погледнеме во друга населба?'],
    count: 12,
    instructions: 'Сите недвижности што одговараат на барањата се веќе прикажани (без спомнување на населба) — извести дека ги исцрпивме опциите и понуди ДВЕ можности: (1) да ги забележи барањата и да го контактираат штом се појави соодветна недвижност, ИЛИ (2) да погледне во друга населба / друг дел од градот. Природен, разговорен тон. БЕЗ Евидентен броеви, БЕЗ цени, БЕЗ надомест, БЕЗ имиња на конкретни недвижности, БЕЗ улици, БЕЗ имиња на населби.',
    required: [/(?:исцрпивме|исцрпени|исцрпани|немаме|нема повеќе|прикажавме|прегледавме|погледнавме|изгледавме|искористивме|искористени|поминавме|покажавме|изложивме|изложени|разгледавме)/iu, /(?:друга населба|друг дел од градот|друга локаци|други населби|некаде на друго место)/iu, /(?:забележам|запишам|зачувам|сочувам|евидентирам|регистрирам|контактирам|известам|бележам)/iu],
    banned: [/\d/, /Евидентен|ID|ИД/, /евра|денари/, /надомест/, /улиц|булевар|бул\./, /стан|куќ|деловен|апартман/],
    question: true,
  },
  // --- batch 5: new scenario responders ----------------------------------------
  {
    key: 'offtopic.redirect',
    sources: [OFFTOPIC_REDIRECT],
    count: 10,
    instructions: 'Клиентот прашува за Лина, за времето, за нешто што НЕ е поврзано со недвижности — пренасочи го кон темата: концентрирана си на недвижности, кажи му дали бара купување или изнајмување. Природен, топол тон. БЕЗ прашалник за „кој си ти?" — одговори и пренасочи.',
    required: [/(?:недвижност|купување|изнајмување|недвижност|помош|а?генци)/iu, /(?:концентри|фокусиран|посветен|сосредоточен|专注于)/iu],
    banned: [/\d/, /Евидентен|ID|ИД/, /евра|денари/, /надомест/],
    question: true,
  },
  {
    key: 'followup.defer',
    sources: [FOLLOWUP_DEFER],
    count: 10,
    instructions: 'Клиентот вели ќе размисли, ќе се јави подоцна, не сега — потврди разбирање и понуди евидентирање на барањата за подоцнежен контакт. Природен, ненаметлив тон. БЕЗ притисок, БЕЗ повторување на понудата.',
    required: [/(?:разбира|разбирам|вас|ќе\s+контактирам|ќе\s+вас|евидентира|запишам|барања)/iu],
    banned: [/\d/, /Евидентен|ID|ИД/, /надомест/, /провизиј/],
    question: false,
  },
  {
    key: 'price.negotiate',
    sources: [PRICE_NEGOTIATE],
    count: 10,
    instructions: 'Клиентот бара помала цена, попуст, пополошка — цената ја одредува сопственикот, понуди да го контактираш за да го пренесеш прашањето. Природен, ненаметлив тон. БЕЗ конкретни бројки, БЕЗ ветување дека ќе намали.',
    required: [/(?:сопственик|одредува|контактирам|прашам|пренесам|проверам)/iu],
    banned: [/\d/, /Евидентен|ID|ИД/, /надомест/, /провизиј/],
    question: true,
  },
  {
    key: 'investment.opinion',
    sources: ['Ве разбирам. Треба да знаете дека цените ги формираат сопствениците на недвижнините, а не агенцијата — ние сме само посредници меѓу нив и Вас.', 'Цените го следат глобалниот тренд на пазарот. Ние сме само посредници меѓу сопствениците и клиентите, па нашата улога е да го поврземе двете страни.', 'Моменталните цени се реалност која мораме да ја прифатиме на глобално ниво.'],
    count: 10,
    instructions: 'Клиентот изразува мислење за цените на пазарот — дека се превисоки, дека не се паметни за инвестирање, дека пазарот е лош. Агенцијата НЕ одредува цени, тие се од сопствениците. Ние сме посредници. Потврди разбирање, објасни ја улогата на агенцијата. БЕЗ конкретни бројки, БЕЗ цени на недвижности, БЕЗ прашалници.',
    required: [/(?:сопственик|одредува|формира|посредник|а?генци|комиси|ренд)/iu],
    banned: [/\d/, /Евидентен|ID|ИД/, /евра|денари/, /надомест/, /\?$/],
    question: false,
  },
  // --- rent.math.check (low tier) + rent.math.check.high: the [00:36]
  // math lane. Numbers are COMPUTED at serve time ({r} rent, {c} agency
  // share, {d} deposit+first month, {t} total at signing) — the variants
  // only vary the WORDING. Low tier (< 1000): agency = half the rent.
  // High tier (>= 1000): agency = the full monthly rent. Owner payload
  // (rent×2 = deposit + first month) is identical in both tiers.
  {
      key: 'rent.math.check',
      sources: [],
      count: 3,
      instructions: 'Клиентот прашува колку би го чинела изнајмувањето — пресметка за кирија ПОД 1.000 евра. Користи ги местата {r} (месечна кирија), {c} (провизија на агенцијата = ПОЛОВИНА од киријата), {d} (депозит + прва кирија за сопственикот = двојно од киријата), {t} (ВКУПНО на денот на потписот = провизија + депозит + прва кирија). Секое место мора веднаш да биде следено од зборот «евра» — износот е паричен и никогаш не стои гол. Не смислувај износи — само вметни ги местата во природна реченица. Спомни дека правилото важи за кирија под 1.000 евра. Без прашање на крајот.',
      required: [/{r}/, /{c}/, /{d}/, /{t}/, /половин|50\s*%|една кирија.*повеќе|1\.000/i],
      // The 1.000-евра TIER is required by the instructions — only fabricated
      // amounts are banned: any 3-digit number NOT part of "1.000"/"1000",
      // and any 4+ digit run (prices like 185.000).
      // A CAPITAL AFTER A COMMA is a broken sentence, not emphasis («…, Вкупно
      // треба да подготвите {t} евра») — the first regeneration served two of
      // them. Banned at the source so no rotation can carry one.
      banned: [/(?<!1\.)(?<![\d.])\d{3}(?![\d.])/, /\d{4,}/, /[,;:]\s+Вкупно\b/],
      question: false,
      placeholders: ['r', 'c', 'd', 't'],
    },
    {
      key: 'rent.math.check.high',
      sources: [],
      count: 3,
      instructions: 'Клиентот прашува колку би го чинела изнајмувањето — пресметка за кирија ОД 1.000 евра И ПОВЕЌЕ. Користи ги местата {r} (месечна кирија), {c} (провизија на агенцијата = ЕДЕНА ЦЕЛОСНА месечна кирија), {d} (депозит + прва кирија за сопственикот = двојно од киријата), {t} (ВКУПНО на денот на потписот = провизија + депозит + прва кирија). Секое место мора веднаш да биде следено од зборот «евра» — износот е паричен и никогаш не стои гол. Не смислувај износи — само вметни ги местата во природна реченица. Спомни дека правилото важи за кирија од 1.000 евра и повеќе. Без прашање на крајот.',
      required: [/{r}/, /{c}/, /{d}/, /{t}/, /целосна|100\s*%|1\.000/i],
      // Same tier-allowance as the low tier (instructions REQUIRE 1.000) and
      // the same mid-sentence-capital ban.
      banned: [/(?<!1\.)(?<![\d.])\d{3}(?![\d.])/, /\d{4,}/, /[,;:]\s+Вкупно\b/],
      question: false,
      placeholders: ['r', 'c', 'd', 't'],
    },
  {
    key: 'provision.ask.buy',
    sources: [PROVISION_ANSWER],
    count: 10,
    instructions: 'Клиентот прашува за провизија при КУПУВАЊЕ — објасни дека провизијата за купувачот е 0%, единствен трошок е 500 денари (10 евра) за посета. Обврските на купувачот: адвокат, нотар и данок во Град Скопје. Провизијата е договорена со сопственикот, а купувачот ја купува недвижноста по објавената цена. Задржи ги ТОЧНИТЕ износи.',
    required: [/0\s*%|нула\s+процент/i, /500\s*денари/i, /адвокат/i, /нотар/i, /данок/i],
    banned: [/Евидентен|ID|ИД/],
    question: false,
  },
  {
    key: 'provision.ask.rent',
    sources: [PROVISION_ANSWER],
    count: 10,
    // COMMISSION TIERS (owner rule): the textual answer states the WHOLE
    // tier rule so it stays correct with or without a rent anchor.
    instructions: 'Клиентот прашува за провизија при ИЗНАЈМУВАЊЕ — објасни ЈАВНО правило со две скали: за недвижности под 1.000 евра месечно провизијата е 50% од месечната кирија; за недвижности од 1.000 евра и повеќе провизијата е една целосна месечна кирија. Сопствениците стандардно бараат: една кирија однапред + депозит — сè се плаќа на ден на потписот на договорот. Минимален престој е една година. Задржи ги ТОЧНИТЕ прагови (1.000 евра) и услови. Секоја варијанта мора да спомне ДВЕТЕ скали.',
    required: [/50\s*%/i, /1\.000|1000/i, /(?:целосн\w*\s+)?месечна кирија|една целосна/i, /депозит/i, /година/i],
    banned: [/Евидентен|ID|ИД/],
    question: false,
  },
  // ── The RENT-COMMISSION ladder (the second money topic) ──────────────────
  // Same four-rung protocol as the fee ladder, its own copy and its own
  // counter (slots.provisionRejections). The tier rule may be restated on rung
  // 1; the 1.000 eur threshold is the only sanctioned figure anywhere here.
  {
    key: 'provision.persuade.1.rent',
    sources: [buildProvisionPersuasion()],
    count: 6,
    instructions: 'Клиентот се спротивставува на провизијата за изнајмување („50% е многу“, „не сакам да плаќам провизија“). Одговори со ЕДНО убедување: провизијата е еднократна и покрива целата работа околу изнајмувањето — проверени недвижности што одговараат на критериумите, координација со сопственикот, правна проверка и договор. Спомни ја скалата ТОЧНО: 50% од една месечна кирија за недвижности под 1.000 евра, една целосна месечна кирија за недвижности од 1.000 евра и повеќе. Заврши со прашање за согласност. Без адвокат/нотар и без други износи.',
    required: [/50\s*%/i, /(?:1\.000|1000)/i],
    banned: [/нотар|адвокат/],
    maxLen: 560,
    question: true,
  },
  {
    key: 'provision.rule.hold',
    sources: [buildProvisionRule()],
    count: 6,
    instructions: 'Клиентот ПОВТОРНО се спротивставува на провизијата за изнајмување — сега кажи го ПРАВИЛОТО: тоа е востановено правило на Агенцијата, дел од нашиот официјален ценовник, исто за секој закупец без исклучок, и не е лична одлука на агентката. Без нови аргументи, без износи. Заврши со прашање за согласност.',
    required: [/(?:правил|ценовник|политик)/i],
    banned: [/\d/],
    question: true,
  },
  {
    key: 'provision.decide',
    sources: [buildProvisionDecision()],
    count: 4,
    instructions: 'Клиентот трет пат се спротивставува на провизијата — служи ја ИСТАТА куќна реченица како кај надоместот за посета, ЗБОР ПО ЗБОР, со различен вовед пред неа: „дали да продолжиме по наведените услови или не? Одлуката е Ваша.“ Менувај ГО САМО воведот (на пр. „Да го решиме ова едноставно:“, „Да не се вртиме во круг:“, „Потребна ми е јасна одлука:“, „Тогаш да го затвориме ова прашање:“). НИКАКВИ дополнителни реченици, без износи и без нови аргументи.',
    required: [/дали\s+да\s+продолжиме\s+по\s+наведените\s+услови\s+или\s+не/i, /одлуката\s+е\s+ваша/i],
    banned: [/\d/],
    question: false,
  },
  {
    key: 'provision.who.buy',
    sources: [PROVISION_ANSWER],
    count: 10,
    instructions: 'Клиентот прашува КОЈ плаќа адвокат, нотар и данок при купување — објасни дека овие обврски се на купувачот. Адвокатот, нотарот и данокот во Град Скопје се обврска на купувачот. Ова е стандардна процедура. Задржи ги ТОЧНИТЕ зборови: адвокат, нотар, данок, Град Скопје.',
    required: [/адвокат/i, /нотар/i, /данок/i, /купувач/i],
    banned: [/Евидентен|ID|ИД/, /50\s*%/],
    question: false,
  },
  {
    key: 'provision.who.rent',
    sources: [PROVISION_ANSWER],
    count: 10,
    instructions: 'Клиентот прашува КОЈ плаќа адвокат и нотар при ИЗДАВАЊЕ — објасни дека трошоците се по договор меѓу странките. Вообичаена пракса е 50/50. Задржи ги ТОЧНИТЕ зборови: адвокат, нотар, договор, 50/50.',
    required: [/адвокат/i, /нотар/i, /договор/i, /50/i],
    banned: [/Евидентен|ID|ИД/],
    question: false,
  },
  {
    key: 'provision.who.danok.buy',
    sources: [PROVISION_ANSWER],
    count: 10,
    instructions: 'Клиентот прашува КОЈ плаќа ДАНОК при купување — објасни дека данокот во Град Скопје е обврска на купувачот. Се плаќа при регистрација на недвижноста, при пренос на сопственоста. Задржи ги ТОЧНИТЕ зборови: данок, Град Скопје, купувач, регистрација.',
    required: [/данок/i, /Скопје/i, /купувач/i],
    banned: [/Евидентен|ID|ИД/],
    question: false,
  },
  {
    key: 'scheduling.flex',
    sources: [SCHED_FLEX_ANSWER],
    count: 10,
    instructions: 'Клиентот бара викенд, само попладне,утро — потврди дека ќе провериш и побарај конкретен ден и час. Природен, флексибилен тон. БЕЗ ветување дека е можно — само „ќе проверам".',
    required: [/(?:проверам|проверка|можност|термин|ден|час)/iu],
    banned: [/\d{4,}/, /Евидентен|ID|ИД/, /надомест/],
    question: true,
  },
  {
    key: 'escalation.polite',
    sources: [ESCALATION_ANSWER],
    count: 10,
    instructions: 'Клиентот бара менаџер / управител / шеф — потврди дека ќе го поврзиш со менаџерот кој ќе контактира. Природен, смирувачки тон. БЕЗ оправдување, БЕЗ објаснување зошто.',
    required: [/(?:менаџер|управител|предпоставен|контактира|поврзам)/iu],
    banned: [/\d/, /Евидентен|ID|ИД/, /надомест/],
    question: false,
  },
  {
    key: 'documents.info',
    sources: [DOCUMENTS_ANSWER],
    count: 10,
    instructions: 'Клиентот прашува за документи потребни за купување / изнајмување — наброј ги основните: лична карта, преддоговор, потврда од банка (за кредит), уплата резервација. За изнајмување: лична карта + потврда примања. БЕЗ правни совети, БЕЗ конкретни износи.',
    required: [/(?:лична\s+карта|пасош|преддоговор|банка|резервац)/iu],
    banned: [/Евидентен|ID|ИД/],
    question: false,
  },
  {
    key: 'mortgage.info',
    sources: [MORTGAGE_ANSWER],
    count: 10,
    instructions: 'Клиентот спомнува кредит / хипотека / банка — упати го на банка за услови и одобрување, нагласи дека агенцијата обезбедува документи за недвижноста. БЕЗ финансиски совети, БЕЗ конкретни износи.',
    required: [/(?:банка|кредит|документи|недвижност|консулти)/iu],
    banned: [/Евидентен|ID|ИД/, /надомест/, /провизиј/],
    question: false,
  },
  {
    key: 'neighborhood.general',
    sources: [NEIGHBORHOOD_ANSWER],
    count: 10,
    instructions: 'Клиентот прашува за населби — одговори неутрално дека сите имаат предности и пренасочи кон критериуми: близина до центар, тивко, пристапна цена. БЕЗ конкретни населби во одговорот (освен во прашањето), БЕЗ цени.',
    required: [/(?:населб|локаци|дел|град|бараете|барате|дом|недвижност|критериум|живеење|место)/iu],
    banned: [/\d/, /Евидентен|ID|ИД/, /надомест/, /евра|денари/],
    question: true,
  },
  {
    key: 'comparison.help',
    sources: [COMPARISON_ANSWER],
    count: 10,
    instructions: 'Клиентот бара споредба на недвижности — прашај што му е поважно (локација, цена, големина) и понуди помош при избор. БЕЗ конкретни недвижности, БЕЗ Евидентен броеви, БЕЗ цени.',
    required: [/(?:споредб|помош|избор|поважно|критериум|локаци|цена|големина)/iu],
    banned: [/\d/, /Евидентен|ID|ИД/, /надомест/],
    question: true,
  },
  {
    key: 'feature.after.show',
    sources: [FEATURE_ANSWER],
    count: 10,
    instructions: 'Клиентот прашува за конкретна карактеристика на недвижноста (паркинг, лифт, реновиран, кујна...) — вети дека ќе провериш кај сопственикот и прашај кои карактеристики му се најважни. БЕЗ конкретни одговори (немаш податоци), БЕЗ Евидентен броеви.',
    required: [/(?:проверам|сопственик|карактеристик|важни| карактеристик| information)/iu],
    banned: [/\d/, /Евидентен|ID|ИД/, /надомест/],
    question: true,
  },
  // nearby.exhausted — the location ladder's polite shut-down (turn 3+): the
  // client keeps pushing for the exact address after the landmark rotation AND
  // the privacy protocol. The agency line stays: the area is clear, the exact
  // address comes on visit day. Was 6 seed variants — Gemini-grown now.
  {
    key: 'nearby.exhausted',
    sources: ['Мислам дека Ви е јасен реонот во кој се наоѓа недвижнината. Точната адреса ќе ја дознаете на ден на посетата.'],
    count: 10,
    instructions: 'Клиентот упорно бара точна адреса иако реонот/ориентирите веќе се соопштени — љубезно затвори ја темата: реонот е јасен, а ТОЧНАТА адреса се соопштува на денот на посетата (правило на агенцијата). Кратко, топло, БЕЗ прашалник, БЕЗ улица/број, БЕЗ надомест.',
    // The visit-moment token is a CLASS (ден/кога/пред/час) — "ден на увид",
    // "денот на нашата средба", "денот кога ќе го гледате" are all the same
    // promise; an adjacency-hungry "посетата" rejected 5 good variants.
    required: [/(?:реон|ориентир|близин|локаци|околи|населб|микролокаци)/iu, /(?:ден|кога|пред|час)/iu],
    banned: [/(?:улица\s+[А-ЯA-Z]|ул\.)/iu, /\d{1,3}\s*[а-яa-z]?\s*(?:бр|број)/iu, /надомест|денари|евра/i, /ъ/],
    question: false,
  },
  // --- batch 6: owner ping-pong (the owner-facing ask + the client relays) ---
  // owner.ask is the message Lina sends to the OWNER (not the client): it is
  // logged under bankKey 'owner.ask' for the judge, and now also varies from
  // the bank. The generic form (no property-type agreement) is bank-served —
  // it stays grammatical for every недвижност gender; the typed code-built form
  // remains the code fallback. {eb} = Евидентен број, {time} = the client's
  // proposed term, both exactly once. The availability question, the term and
  // the agree-or-counter closing are meaning anchors.
  {
    key: 'owner.ask',
    sources: ['Здраво. Ве контактирам во врска со пројавен интерес од сериозен клиент за недвижност која во нашиот систем е внесена со број {eb}. Дали е сè уште достапна во моментов? Клиентот сака посета: {time}. Дали се согласувате на овој термин, или имате друг предлог?'],
    count: 8,
    instructions: 'Порака ДО СОПСТВЕНИКОТ на недвижноста (не до клиентот): поздрав, спомни дека контактираш за пројавен интерес од сериозен клиент за неговата недвижност внесена со број {eb}, ПРАШАЈ дали е сè уште достапна, соопшти дека клиентот сака посета: {time}, и ПРАШАЈ дали се согласува на терминот или има друг предлог. „Недвижност“ е ЖЕНСКИ род: достапна / слободна / внесена — не достапен / слободен / внесен. Двете променливи {eb} и {time} МОРА да се појават точно еднаш, буквално. Формален но директен тон. БЕЗ надомест, БЕЗ цени, БЕЗ име на клиент.',
    required: [/\{eb\}/, /\{time\}/, /(?:достапна|слободна|во ред|термин)/iu, /\?$/u],
    banned: [/надомест|денари|евра/, /ъ/],
    placeholders: ['eb', 'time'],
    question: true,
  },
  // owner.routeAsk — the first question to an owner whose property is ONE STOP
  // of a day's route (the 2026-11-19 brief: several viewings for one client,
  // owners contacted in parallel, hours chain-linked). The single-visit intro
  // made the hour look arbitrary, so the one fact that explains it rides along:
  // the client sees several properties that day, one after another. Same three
  // anchors as owner.ask, and the same vetoes — no other property is named, no
  // promise about them, no fee, no price, no client name.
  {
    key: 'owner.routeAsk',
    sources: ['Здраво. Ве контактирам за недвижноста со број {eb}, за која имаме сериозен клиент. Тој ден разгледува повеќе недвижности по ред, па часовите ги поврзувам една по друга. Дали е сè уште слободна? Клиентот сака посета во {time} — дали Ви одговара, или имате друг предлог?'],
    count: 8,
    instructions: 'Порака ДО СОПСТВЕНИКОТ (не до клиентот) кога неговата недвижност е ЕДНА ПОСЕТА во низа посети што клиентот ги прави истиот ден: поздрав, број {eb}, кажи дека клиентот тој ден разгледува повеќе недвижности по ред и дека часовите се поврзани еден по друг, ПРАШАЈ дали е сè уште достапна, соопшти го терминот {time} и ПРАШАЈ дали се согласува или има друг предлог. „Недвижност“ е ЖЕНСКИ род: достапна / слободна / внесена / поврзана. Двете променливи {eb} и {time} МОРА да се појават точно еднаш, буквално. НЕ спомнувај други станови по број, НЕ ветувај посета на други недвижности, БЕЗ надомест, БЕЗ цени, БЕЗ име на клиент.',
    required: [/\{eb\}/, /\{time\}/, /(?:повеќе|по ред|една по друга|еден по друг|низа)/iu, /(?:достапна|слободна|термин)/iu, /\?$/u],
    banned: [/надомест|денари|евра/, /ъ/],
    placeholders: ['eb', 'time'],
    question: true,
  },
  // owner.relay:counter — the owner COUNTERED with a concrete alternative
  // term: relay it and ask the client to accept. {time} = the owner's
  // counter-term (Macedonian, mkTimePhrase-canonicalized), exactly once.
  {
    key: 'owner.relay:counter',
    sources: ['Сопственикот е достапен, но предложи поинаков термин: {time}. Дали овој термин Ви одговара?'],
    count: 10,
    instructions: 'Пренеси на клиентот дека сопственикот е достапен, но предложил ПОИНаков термин: {time}. Заврши со ПРАШАЊЕ дали тој термин му одговара. Променливата {time} МОРА да се појави точно еднаш, буквално, без да ја менуваш. БЕЗ нов термин измислен од тебе, БЕЗ надомест, БЕЗ Евидентен броеви.',
    required: [/\{time\}/, /\?$/u],
    banned: [/\d{1,2}[:.]\d{2}(?!.*\{time\})/, /надомест|денари/, /ъ/, /Евидентен|ID|ИД/],
    placeholders: ['time'],
    question: true,
  },
  // owner.relay:counter.bare — the owner CANNOT the proposed term and gave NO
  // alternative: relay the refusal honestly and ask for another time. NEVER
  // fabricate a term (a bare counter must never read as a proposal).
  {
    key: 'owner.relay:counter.bare',
    sources: ['Сопственикот не може во тој термин ({time}). Кој термин би Ви одговарал за посета?'],
    count: 8,
    instructions: 'Пренеси на клиентот дека сопственикот НЕ може во неговиот предложен термин ({time}) и дека НЕМОЖЕШ да понудиш друг — ПРАШАЈ го за друг термин. Променливата {time} точно еднаш, буквално. ЗАБРАНЕНО да измислиш или предложиш термин, ЗАБРАНЕНО да велиш дека сопственикот предложил нешто. БЕЗ надомест, БЕЗ Евидентен броеви.',
    // The ask-for-another-time invariant is any time-word — "Кој ДРУГ
    // термин" is the most natural form and must not be rejected by an
    // adjacency-hungry "кој термин".
    required: [/\{time\}/, /(?:термин|време|кога|час)/iu, /\?$/u],
    banned: [/\d{1,2}[:.]\d{2}(?!.*\{time\})/, /надомест|денари/, /ъ/, /Евидентен|ID|ИД/, /предложи|нануди|нанудил/],
    placeholders: ['time'],
    question: true,
  },
  // owner.relay:gone — the property is GONE (sold / rented / under option):
  // honest notice + the OFFER as a question. {eb} = Евидентен број,
  // {note} = the predicate agreeing with „недвижност" (е продадена / е
  // издадена / веќе не е достапна). A statement here left the client with no
  // cue to answer (the [12:08] capture) — every variant must ask.
  {
    key: 'owner.relay:gone',
    sources: ['За жал, недвижноста со Евидентен број {eb} {note}. Дали би сакале да Ви понудам нешто друго со слични карактеристики?'],
    count: 8,
    instructions: 'Пренеси на клиентот дека недвижноста со Евидентен број {eb} повеќе не е достапна ({note}) — со кратко сожалување — и заврши СО ПРАШАЊЕТО „Дали би сакале да Ви понудам нешто друго со слични карактеристики?“ (истото прашање, истата смисла). {eb} точно еднаш; {note} точно еднаш. БЕЗ нови детали за недвижноста, БЕЗ надомест.',
    required: [/\{eb\}/, /\{note\}/, /слични карактеристики/iu, /\?$/u],
    banned: [/надомест|денари/, /ъ/, /ID|ИД/],
    placeholders: ['eb', 'note'],
    question: true,
  },
];

// --- Deterministic validation (mirrors the runtime guard's own rules) -------
// Anything the runtime's guardText would strip or block is rejected HERE, so
// generated variants arrive pre-clean and pre-legal.
const STRIP_FOREIGN = /[^\p{Script=Cyrillic}\p{Script=Latin}\p{N}\p{P}\p{Z}\p{Sc}\n\r\t{}]/gu;
const BANNED: RegExp[] = [
  /Супер[.,!]?\s*Уште неколку прашањ/iu,                       // code-built flourish #1
  /[Уу]ште последниве информации и завршуваме/,                 // code-built flourish #2
  /(?:^|[^\p{L}])ИД(?:[^\p{L}]|$)/u,                            // "ИД" — must be Евидентен број
  /(?:^|[^\p{L}])ID(?:[^\p{L}]|$)/iu,                           // "ID"
  /https?:\/\//i,                                               // links — never
  /(?:^|[^\p{L}])(?:ти|тебе|твој|твоја|твои|твое)(?:[^\p{L}]|$)/iu, // informal form — never
  /(?:использу|пожалуйста|спасибо|очень|конечно)/iu,            // Russian intrusion
  // "имот" is land/a plot in this agency's vocabulary — the general noun in
  // every client answer is "недвижност" (owner rule, 2026-10-19).
  /(?:^|[^\p{L}])имот(?:от|ите|и)?(?!\p{L})/iu,
  // CLITIC BEFORE THE VERB (owner rule, 2026-10-29): «Го разбирам Вашиот
  // став», never «Разбирам го Вашиот став» — the bank's openings take the
  // short pronoun first.
  /(?:^|[^\p{L}])[Рр]азбирам\s+го(?:[^\p{L}]|$)/u,
];

function normalize(s: string): string {
  return s.toLowerCase().replace(/\s+/g, ' ').replace(/[.,!?;:„“"'()]/g, '').trim();
}

function tokenJaccard(a: string, b: string): number {
  const ta = new Set(a.split(' '));
  const tb = new Set(b.split(' '));
  if (ta.size === 0 || tb.size === 0) return 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  return inter / (ta.size + tb.size - inter);
}

interface Rejection {
  variant: string;
  reasons: string[];
}

function validateVariant(v: string, key: GenerationKey, reject: Rejection[]): string | null {
  const reasons: string[] = [];
  const t = v.trim();
  if (t.length < 10) reasons.push('too short');
  if (t.length > (key.maxLen ?? 400)) reasons.push('too long');
  if (key.placeholders) {
    for (const ph of key.placeholders) {
      const hits = t.match(new RegExp(`\\{${ph}\\}`, 'g'))?.length ?? 0;
      if (hits !== 1) reasons.push(`{${ph}} must appear exactly once (got ${hits})`);
    }
    if (t.replace(/\{[a-z]+\}/g, '').includes('{')) reasons.push('unknown placeholder');
  } else if (/[{}]/.test(t)) {
    reasons.push('unexpected placeholder');
  }
  if (key.question && !t.endsWith('?')) reasons.push('must end with a question mark');
  if (!key.question && t.endsWith('?')) reasons.push('must NOT end with a question mark');
  const reqs = Array.isArray(key.required) ? key.required : [key.required];
  if (!reqs.every(r => r.test(t))) reasons.push('missing required meaning token');
  for (const b of [...BANNED, ...(key.banned ?? [])]) {
    if (b.test(t)) {
      reasons.push(`banned token (${b.source.slice(0, 40)})`);
      break;
    }
  }
  const stripped = t.replace(STRIP_FOREIGN, '');
  if (stripped !== t) reasons.push('foreign/garbage characters');
  if (reasons.length > 0) {
    reject.push({ variant: t, reasons });
    return null;
  }
  return t;
}

/** Dedupe: exact (normalized) dupes, dupes of the sources, and near-dupes. */
function dedupe(variants: string[], sources: string[]): string[] {
  const seen = new Set<string>(sources.map(normalize));
  const out: string[] = [];
  for (const v of variants) {
    const norm = normalize(v);
    if (seen.has(norm)) continue;
    if (out.some(a => tokenJaccard(norm, normalize(a)) >= 0.85)) continue;
    seen.add(norm);
    out.push(v);
  }
  return out;
}

// --- Generation -------------------------------------------------------------

function extractJsonArray(raw: string): string[] {
  const s = raw.trim();
  const start = s.indexOf('[');
  const end = s.lastIndexOf(']');
  if (start === -1 || end <= start) throw new Error('no JSON array in response');
  const parsed = JSON.parse(s.slice(start, end + 1));
  if (!Array.isArray(parsed)) throw new Error('response is not an array');
  return parsed.filter((x): x is string => typeof x === 'string');
}

async function generateKey(llm: LlmClient, key: GenerationKey, attempt: number): Promise<string[]> {
  const numbered = key.sources.map((s, i) => `${i + 1}. "${s}"`).join('\n');
  const user = [
    `Клуч: ${key.key}`,
    `Генерирај ${key.count} РАЗЛИЧНИ варијанти на оваа порака (прво лице, формално Вие, македонски):`,
    numbered,
    '',
    `Задолжително значење: ${key.instructions}`,
    key.question
      ? 'Секоја варијанта мора да завршува со прашалник.'
      : 'Ниту една варијанта не смее да завршува со прашалник.',
    attempt > 1 ? 'Повеќе варијации — не ги повторувај веќе дадените реченици.' : '',
    'Одговори ИСКЛУЧИВО со JSON низа од стрингови.',
  ].filter(Boolean).join('\n');
  const opts: CompleteOpts = {
    role: 'generate',
    messages: [
      { role: 'system', content: VOICE_SYSTEM },
      { role: 'user', content: user },
    ],
    // 10-15 variants of ~60 tokens each fit well under this; 4096 wasted
    // ~25% of the free-tier daily token budget (Gemini free keys are small and
    // windowed, and the generator must not touch the production Groq quota).
    temperature: 0.9,
    maxTokens: 3072,
    topP: 0.95,
  };
  const raw = await llm.complete(opts);
  return extractJsonArray(raw);
}

// --- Output -----------------------------------------------------------------

/** Read the existing bank file (if any) so a quota-exhausted run that yields 0
 *  variants for a key never WIPES the variants already there — it keeps them. */
export function parseExistingBank(src: string): Record<string, string[]> {
  const bank: Record<string, string[]> = {};
  const re = /^\s{2}"([^"]+)": \[([\s\S]*?)\]\s*,?$/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) {
    try {
      // The writer emits a trailing comma after the last variant ("…",) —
      // strip it before parsing, or JSON.parse rejects the array.
      bank[m[1]] = JSON.parse(`[${m[2].replace(/,\s*$/, '')}]`);
    } catch {
      // unparseable block — skip (never crash the generator on a stray edit)
    }
  }
  return bank;
}

/** The `//` block sitting directly above each key's array.
 *
 *  THE WRITER RE-SERIALISES THE WHOLE FILE from parsed data, so anything that
 *  is not carried here is DESTROYED by every run — including a `--only` run
 *  that was not supposed to touch the key. Several owner rules are documented
 *  in exactly those blocks (the stock-at-a-place ask, the GONE relay ending
 *  with the offer, the money figures carrying «евра»), and the first targeted
 *  regeneration silently erased four of them. A generated file still has to
 *  keep the notes that explain why its wording is what it is. */
export function extractKeyComments(src: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const lines = src.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const key = /^ {2}"([^"]+)": \[$/.exec(lines[i]);
    if (!key) continue;
    const block: string[] = [];
    let j = i - 1;
    while (j >= 0 && /^ {2}\/\//.test(lines[j])) {
      block.unshift(lines[j]);
      j--;
    }
    if (block.length > 0) out[key[1]] = block;
  }
  return out;
}

/** The `//` block above the generation-context export — the note explaining
 *  that the map is generator provenance, not client-question provenance. It is
 *  documentation owned by the file, so the writer carries it too (same defect
 *  class as the per-key blocks). */
export function extractContextHeaderComments(src: string): string[] {
  const lines = src.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith('export const RESPONSE_GENERATION_CONTEXT')) continue;
    const block: string[] = [];
    let j = i - 1;
    while (j >= 0 && lines[j].startsWith('//')) {
      block.unshift(lines[j]);
      j--;
    }
    return block;
  }
  return [];
}

/** Serialise the bank file. Pure: the harness asserts that rendering a file
 *  with its own parse + comments reproduces it BYTE FOR BYTE, which is what
 *  guarantees a regeneration only moves the keys it actually regenerated. */
export function renderBankFile(
  bank: Record<string, string[]>,
  generationContext: Record<string, { reference: string[]; instruction: string }>,
  comments: Record<string, string[]> = {},
  contextHeaderComments: string[] = [],
): string {
  const lines: string[] = [
    '// GENERATED FILE — DO NOT EDIT BY HAND.',
    '// Regenerate with: npm run responses:generate  (src/scripts/generateResponses.ts).',
    '// Variants are DECORATIVE: the funnel logic stays code-built and deterministic.',
    '// A human review pass is expected after each regeneration — see the script output.',
    '',
    'export const RESPONSE_BANK: Record<string, string[]> = {',
  ];
  for (const [key, arr] of Object.entries(bank)) {
    for (const c of comments[key] ?? []) lines.push(c);
    lines.push(`  ${JSON.stringify(key)}: [`);
    for (const v of arr) lines.push(`    ${JSON.stringify(v)},`);
    lines.push('  ],');
  }
  lines.push('};', '');
  for (const c of contextHeaderComments) lines.push(c);
  lines.push('export const RESPONSE_GENERATION_CONTEXT: Record<string, { reference: string[]; instruction: string }> = {');
  for (const [key, context] of Object.entries(generationContext)) {
    lines.push(`  ${JSON.stringify(key)}: ${JSON.stringify(context)},`);
  }
  lines.push('};', '');
  return lines.join('\n');
}

function writeBank(
  bank: Record<string, string[]>,
  generationContext: Record<string, { reference: string[]; instruction: string }>,
): { outPath: string; kept: string[] } {
  const outDir = path.join(__dirname, '..', 'data');
  const outPath = path.join(outDir, 'responses.ts');
  const src = fs.existsSync(outPath) ? fs.readFileSync(outPath, 'utf8') : '';
  const existing = parseExistingBank(src);
  const comments = extractKeyComments(src);
  const contextHeaderComments = extractContextHeaderComments(src);
  // Start from the existing bank: a targeted (--only) or quota-partial run must
  // never drop the keys it did not regenerate.
  const merged: Record<string, string[]> = { ...existing };
  const kept: string[] = [];
  for (const [key, arr] of Object.entries(bank)) {
    if (arr.length === 0 && existing[key]?.length) {
      kept.push(key); // keep the good variants from a previous run
    } else if (arr.length > 0) {
      merged[key] = arr;
    }
    // keys with zero variants are omitted entirely — never an empty array
  }
  fs.writeFileSync(outPath, renderBankFile(merged, generationContext, comments, contextHeaderComments));
  return { outPath, kept };
}

async function main(): Promise<void> {
  const cfg = loadConfig();
  // Gemini ONLY — never Groq: the generator consumes its own quota and Groq's
  // daily TPD is reserved for production traffic. No Gemini key = hard fail,
  // so an exhausted quota can never silently burn Groq.
  if (cfg.geminiKeyPool.length === 0) {
    console.error('[generateResponses] This script is Gemini-only, but no GEMINI_API_KEY (or GEMINI_API_KEY_2/_N) was found in ~/.lina/lina.env. Refusing to fall back to Groq — nothing generated.');
    process.exit(1);
  }
  // force llmProvider 'gemini' — createLlm would otherwise build a HybridClient
  // (Gemini -> Groq failover) and an exhausted Gemini would burn the Groq quota.
  cfg.llmProvider = 'gemini';
  // Targeted runs keep quota low: --only=greeting.open,discovery.ask.location.house
  // regenerates JUST those keys (others stay untouched in the file).
  const onlyArg = process.argv.find(a => a.startsWith('--only='));
  const only = onlyArg ? onlyArg.slice('--only='.length).split(',').map(s => s.trim()).filter(Boolean) : [];
  if (only.length > 0) {
    const missing = only.filter(k => !SPEC.some(s => s.key === k));
    if (missing.length > 0) {
      console.error(`[generateResponses] unknown --only keys: ${missing.join(', ')}`);
      process.exit(1);
    }
  }
  const spec = only.length > 0 ? SPEC.filter(k => only.includes(k.key)) : SPEC;
  // llmProvider was forced to 'gemini' above: createLlm returns the Gemini pool
  // (rotating across the three keys) and never touches GroqClient/HybridClient.
  const llm = createLlm(cfg);
  const bank: Record<string, string[]> = {};
  let totalAccepted = 0;

  for (const key of spec) {
    const allRejected: Rejection[] = [];
    let accepted: string[] = [];
    for (let attempt = 1; attempt <= 2 && accepted.length < key.count; attempt++) {
      try {
        const raw = await generateKey(llm, key, attempt);
        const validated = raw
          .map(v => validateVariant(v, key, allRejected))
          .filter((v): v is string => v !== null);
        accepted = dedupe([...accepted, ...validated], key.sources);
        if (accepted.length < key.count) {
          console.warn(`[${key.key}] attempt ${attempt} yielded ${accepted.length}/${key.count} — retrying…`);
        }
      } catch (e) {
        console.error(`[${key.key}] attempt ${attempt} failed:`, (e as Error).message);
      }
    }
    bank[key.key] = key.keepSources
      ? [...key.sources, ...dedupe(accepted, key.sources)]
      : accepted;
    totalAccepted += accepted.length;

    console.log(`\n=== ${key.key}: ${accepted.length} variants accepted ===`);
    accepted.forEach((v, i) => console.log(`  ${i + 1}. ${v}`));
    if (allRejected.length > 0) {
      console.log(`  -- rejected: ${allRejected.length} (showing first 5) --`);
      for (const r of allRejected.slice(0, 5)) {
        console.log(`  ✗ "${r.variant}" → ${r.reasons.join(', ')}`);
      }
    }
    if (accepted.length < key.count) {
      console.warn(`  ⚠ only ${accepted.length}/${key.count} — consider rerunning or loosening constraints`);
    }
  }

  if (totalAccepted === 0) {
    console.error('[generateResponses] Nothing generated — check the LLM keys and retry.');
    process.exit(1);
  }
  const generationContext = Object.fromEntries(SPEC.map(key => [key.key, {
    reference: key.sources,
    instruction: key.instructions,
  }]));
  const { outPath, kept } = writeBank(bank, generationContext);
  if (kept.length > 0) {
    console.warn(`\n[generateResponses] kept EXISTING variants for keys that yielded 0 this run (quota?): ${kept.join(', ')}`);
  }
  console.log(`\n[generateResponses] wrote ${totalAccepted} new variants to ${outPath}`);
}

// Guarded so the harness can import the pure parse/render helpers above
// without starting a generation run.
if (require.main === module) {
  main().catch(e => {
    console.error('[generateResponses] fatal:', (e as Error).message);
    process.exit(1);
  });
}
