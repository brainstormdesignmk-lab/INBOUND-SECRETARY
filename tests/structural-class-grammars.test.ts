import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseFeeSurpriseClass,
  parseFeeNagClass,
  parseOwnerTermConfirmationClass,
  parseSeeYouThereClass,
} from '../src/llm/v1Classes';

test('fee-surprise structural grammar accepts unseen novelty paraphrases and rejects complaints', () => {
  assert.equal(parseFeeSurpriseClass('ова е баш ново за мене')?.form, 'surprise_reaction');
  assert.equal(parseFeeSurpriseClass('this is completely new to me')?.form, 'surprise_reaction');
  assert.equal(parseFeeSurpriseClass('first time i hear about this fee')?.form, 'surprise_reaction');
  assert.equal(parseFeeSurpriseClass('новата такса е висока'), undefined);
  assert.equal(parseFeeSurpriseClass('многу е скапо'), undefined);
});

test('fee-nag deterministic structural grammar covers all five fee nag forms and rejects non-fee traffic', () => {
  assert.equal(parseFeeNagClass('нема шанси да плаќам')?.form, 'fee_refusal');
  assert.equal(parseFeeNagClass('we will never pay the fee')?.form, 'fee_refusal');
  assert.equal(parseFeeNagClass('од каде дојде таксата')?.form, 'fee_challenge_source');
  assert.equal(parseFeeNagClass('where did this charge come from')?.form, 'fee_challenge_source');
  assert.equal(parseFeeNagClass('зошто треба да платам за посета')?.form, 'fee_question_why_pay');
  assert.equal(parseFeeNagClass('why must i pay for a viewing')?.form, 'fee_question_why_pay');
  assert.equal(parseFeeNagClass('таксата е превисока')?.form, 'fee_objection_high');
  assert.equal(parseFeeNagClass('this charge is too high')?.form, 'fee_objection_high');
  assert.equal(parseFeeNagClass('што е оваа цена сега')?.form, 'fee_question');
  assert.equal(parseFeeNagClass('what is this charge for')?.form, 'fee_question');
  // Negative controls: owner agreement, commission resistance and a plain price
  // statement are never fee-nag deterministic hits.
  assert.equal(parseFeeNagClass('MOZE'), undefined);
  assert.equal(parseFeeNagClass('не сакам да плаќам провизија'), undefined);
  assert.equal(parseFeeNagClass('цената е 50000'), undefined);
});

test('owner-term-confirmation structural grammar accepts/rejects unseen term phrasings and keeps bare MOZE out', () => {
  assert.equal(parseOwnerTermConfirmationClass('ми одговара тој термин')?.form, 'accept_owner_term');
  assert.equal(parseOwnerTermConfirmationClass('the time suits me')?.form, 'accept_owner_term');
  assert.equal(parseOwnerTermConfirmationClass('yes, please book it')?.form, 'accept_owner_term');
  assert.equal(parseOwnerTermConfirmationClass('терминот не ми е добар')?.form, 'reject_owner_term');
  assert.equal(parseOwnerTermConfirmationClass('that term does not suit me')?.form, 'reject_owner_term');
  assert.equal(parseOwnerTermConfirmationClass('пред новата година може')?.relativeBeforeNewYear, true);
  assert.equal(parseOwnerTermConfirmationClass('before the new year works for me')?.relativeBeforeNewYear, true);
  assert.equal(parseOwnerTermConfirmationClass('во 18:30 часот, ок')?.form, 'new_time_stated');
  assert.equal(parseOwnerTermConfirmationClass('at 18:30 works')?.form, 'new_time_stated');
  // Bare owner agreement stays in owner-answer-understanding, never here.
  assert.equal(parseOwnerTermConfirmationClass('MOZE'), undefined);
  assert.equal(parseOwnerTermConfirmationClass('moze'), undefined);
  assert.equal(parseOwnerTermConfirmationClass('ok'), undefined);
});

test('see-you-there structural grammar accepts unseen closings and rejects questions', () => {
  assert.equal(parseSeeYouThereClass('се гледаме таму пред влезот')?.form, 'see_you_there');
  assert.equal(parseSeeYouThereClass('ок, се гледаме таму')?.form, 'see_you_there');
  assert.equal(parseSeeYouThereClass('see you at the flat')?.form, 'see_you_there');
  assert.equal(parseSeeYouThereClass('пријатно, се видиме')?.form, 'see_you_generic');
  assert.equal(parseSeeYouThereClass('alright, see you')?.form, 'see_you_generic');
  assert.equal(parseSeeYouThereClass('каде се гледаме?'), undefined);
  assert.equal(parseSeeYouThereClass('see you tomorrow?'), undefined);
  assert.equal(parseSeeYouThereClass('чао'), undefined);
});
