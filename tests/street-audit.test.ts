import test from 'node:test';
import assert from 'node:assert/strict';
import { auditFeedStreets, type StreetEvidenceLike } from '../src/geo/feedStreetAudit';
import { streetEvidence, streetAreaConsensus } from '../src/handlers/streetGeography';
import { areaKey } from '../src/data/properties';
import { normalizeStreet } from '../src/geo/offlineMap';

/**
 * THE STREET AUDIT (npm run audit:streets).
 *
 * The street→area answer is silent on failure: an unknown street or a split
 * consensus just leaves the funnel asking again. This sweep classifies every
 * feed street so the operator can see which ones can never be answered, which
 * ones straddle quarters (by design), and which ones contradict the row's own
 * `naselba`. The reader is INJECTED and the sweep passes the product's
 * `streetEvidence`, so the audit can never certify an answer the bot does not
 * give — the resolved case below runs through that real reader.
 */

const sameArea = (a: string, b: string): boolean => areaKey(a) === areaKey(b);

const feedRow = (
  adresa: string,
  naselba: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> => ({
  evidenten_broj: '31', adresa, naselba, lat: 42.0, lon: 21.42, ...extra,
});

const mapRows = (street: string, n = 3): StreetEvidenceLike['rows'] =>
  Array.from({ length: n }, (_, i) => ({
    street, housenumber: String(i + 1), lat: 42.0 + i * 0.001, lon: 21.42,
  }));

const fakeReader = (ev: StreetEvidenceLike, calls?: string[]) =>
  async (street: string): Promise<StreetEvidenceLike> => {
    calls?.push(street);
    return ev;
  };

test('resolved: the REAL street reader agrees with the feed tag — no issue', async () => {
  const rows = mapRows('Ленинова', 7);
  const source = {
    addressRowsForStreet: (s: string): typeof rows =>
      normalizeStreet(s) === normalizeStreet('Ленинова') ? rows : [],
  };
  const report = await auditFeedStreets([feedRow('Ул. Ленинова 9', 'Центар')], {}, {
    readStreet: street => streetEvidence(street, source, async () => 'Центар'),
    sameArea,
  });
  assert.equal(report.issues.length, 0, JSON.stringify(report.issues));
  assert.equal(report.resolved, 1);
  assert.equal(report.streets, 1);
  assert.equal(report.known, 1);
  assert.equal(report.folded, 0, 'the exact key bound the street');
  assert.equal(report.verdicts[0]?.kind, 'resolved');
});

test('street-unknown: fewer than two map rows can never answer — an ISSUE', async () => {
  const report = await auditFeedStreets([feedRow('Непозната 4', 'Центар')], {}, {
    readStreet: fakeReader({ rows: mapRows('Непозната', 1), areas: [] }),
    sameArea,
  });
  assert.equal(report.known, 0);
  assert.equal(report.issues.length, 1);
  assert.equal(report.issues[0]?.kind, 'street-unknown');
  assert.match(report.issues[0]!.detail, /1 address row/u, 'the operator sees HOW unknown');
});

test('street-split: a street straddling quarters keeps the question — an ISSUE', async () => {
  const report = await auditFeedStreets([feedRow('Рузвелтова 20', 'Центар')], {}, {
    // The real consensus refuses a split even with a plurality.
    readStreet: fakeReader({
      rows: mapRows('Рузвелтова'),
      areas: ['Тафталиџе', 'Центар', 'Тафталиџе'],
      area: streetAreaConsensus(['Тафталиџе', 'Центар', 'Тафталиџе']),
    }),
    sameArea,
  });
  assert.equal(report.issues.length, 1);
  assert.equal(report.issues[0]?.kind, 'street-split');
  assert.equal(report.resolved, 0);
});

test('street-unresolved: no sample produced an area — distinct from a split', async () => {
  const report = await auditFeedStreets([feedRow('Тиха 3', 'Центар')], {}, {
    readStreet: fakeReader({ rows: mapRows('Тиха'), areas: [undefined, undefined, undefined] }),
    sameArea,
  });
  assert.equal(report.issues.length, 1);
  assert.equal(report.issues[0]?.kind, 'street-unresolved',
    'silence around the street is not a quarter straddle');
});

test('area-drift: the street says one district, the row is tagged another — a WARNING', async () => {
  const report = await auditFeedStreets([feedRow('Рузвелтова 20', 'Карпош III')], {}, {
    readStreet: fakeReader({ rows: mapRows('Рузвелтова'), areas: ['Центар', 'Центар', 'Центар'], area: 'Центар' }),
    sameArea,
  });
  assert.equal(report.issues.length, 0, 'drift does not fail the sweep');
  assert.equal(report.resolved, 1);
  assert.equal(report.warnings.some(w => w.kind === 'area-drift'), true);
});

test('place-address: an address that is a complex is not an unknown street', async () => {
  const report = await auditFeedStreets([feedRow('ТЦ Олимпико', 'Тафталиџе')], {
    findPoisByName: () => [{ name: 'ТЦ Олимпико', lat: 42.0, lon: 21.42 }],
  }, {
    readStreet: async () => { throw new Error('a place must not be read as a street'); },
    sameArea,
  });
  assert.equal(report.placeAddressed, 1);
  assert.equal(report.issues.length, 0);
  assert.equal(report.warnings.some(w => w.kind === 'place-address'), true);
  assert.equal(report.streets, 0);
});

test('no address is an issue; a streetless address is an issue', async () => {
  const noAddr = await auditFeedStreets([feedRow('', 'Центар')], {}, {
    readStreet: fakeReader({ rows: [], areas: [] }),
    sameArea,
  });
  assert.equal(noAddr.issues[0]?.kind, 'no-address');

  const streetless = await auditFeedStreets([feedRow('123', 'Центар')], {}, {
    readStreet: fakeReader({ rows: [], areas: [] }),
    sameArea,
  });
  assert.equal(streetless.issues[0]?.kind, 'no-street');
});

test('folded: a street bound only through the spelling fold is counted', async () => {
  // The map's key is «Ѓорче Петров» → gjorce petrov; the client's feed row says
  // «Gorce Petrov» → gorce petrov. The rows come back only because the reader
  // folded the spelling (see addressRowsForStreet).
  const report = await auditFeedStreets([feedRow('Gorce Petrov 12', 'Карпош III')], {}, {
    readStreet: fakeReader({
      rows: mapRows('Ѓорче Петров'),
      areas: ['Карпош III', 'Карпош III', 'Карпош III'],
      area: 'Карпош III',
    }),
    sameArea,
  });
  assert.equal(report.folded, 1, 'the operator sees the binding is a fold, not an exact key');
  assert.equal(report.issues.length, 0);
});

test('a street address without a house number is a warning, not a failure', async () => {
  const report = await auditFeedStreets([feedRow('Ленинова', 'Центар')], {}, {
    readStreet: fakeReader({ rows: mapRows('Ленинова'), areas: ['Центар', 'Центар', 'Центар'], area: 'Центар' }),
    sameArea,
  });
  assert.equal(report.issues.length, 0);
  assert.equal(report.warnings.some(w => w.kind === 'no-house-number'), true);
  assert.equal(report.verdicts[0]?.kind, 'resolved');
});
