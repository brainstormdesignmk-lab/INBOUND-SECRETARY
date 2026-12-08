import assert from 'node:assert/strict';
import test from 'node:test';
import { detectFeeNag, detectFeePaymentAgreement } from '../src/llm/deterministic';

// THE [15:37]–[15:40] BURST (the owner's 2026-12-08 capture): a client who had
// already heard the disclosure mocked it three times in four minutes, and every
// turn went back to the disclosure/contact collection instead of climbing the
// ladder. The shapes are:
//   1) «АУУУ , ОД КОГА ОВИЕ ГЛУПОСТИ ?» — the practice itself is ridiculed.
//   2) «А БЕ АЈДЕ . ЗА ДА МИ ГО ОТВОРИТЕ СТАНОТ , 5 ЕВРА» — «а бе» sneer + the
//      fee attached to opening the door (the 5-евра echo used to read as yes).
//   3) «ПА ВИЕ ЌЕ СЕ ЗБОГАТИТЕ САМО ОД ПОКАЖУВАЊЕ» — enrichment-by-showing.
const NAGS = [
  'АУУУ , ОД КОГА ОВИЕ ГЛУПОСТИ ?',
  'ОД КОГА ОВИЕ ГЛУПОСТИ',
  'ОД КОГА СЕ ОВИЕ ГЛУПОСТИ',
  'А БЕ АЈДЕ . ЗА ДА МИ ГО ОТВОРИТЕ СТАНОТ , 5 ЕВРА',
  'ЗА ДА МИ ГО ОТВОРИТЕ СТАНОТ , 5 ЕВРА',
  'A BE HAJDE. ZA DA MI GO OTVORITE STANOT, 5 EVRA',
  'ПА ВИЕ ЌЕ СЕ ЗБОГАТИТЕ САМО ОД ПОКАЖУВАЊЕ',
  'PA VIE KE SE ZBOGATITE SAMO OD POKAZUVANJE',
];

test('[15:37-15:40] mocking the fee model is a nag, in both scripts', () => {
  for (const text of NAGS) {
    assert.equal(detectFeeNag(text), true, `a nag: ${text}`);
  }
});

test('[15:40] the 5-евра echo after «а бе» is never consent', () => {
  assert.equal(detectFeePaymentAgreement('А БЕ АЈДЕ . ЗА ДА МИ ГО ОТВОРИТЕ СТАНОТ , 5 ЕВРА'), false);
  assert.equal(detectFeePaymentAgreement('A BE HAJDE. ZA DA MI GO OTVORITE STANOT, 5 EVRA'), false);
});

test('a real yes is still a yes', () => {
  assert.equal(detectFeeNag('ДА ВИ РЕКОВ ДЕКА Е ВО РЕД'), false);
  assert.equal(detectFeeNag('ЌЕ ПЛАТАМ 500 ДЕНАРИ ЗА ПОСЕТА'), false);
  assert.equal(detectFeePaymentAgreement('ЌЕ ПЛАТАМ 500 ДЕНАРИ ЗА ПОСЕТА'), true);
});
