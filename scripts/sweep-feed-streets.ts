// sweep-feed-streets — every LISTED address must answer a STREET question.
//
// Where `sweep-feed-places` checks that a flat's address resolves to a map
// place, this sweep checks the street READER the funnel uses when a client
// answers «во која населба?» with a street («НА ЛЕНИНОВА»). A street the map
// does not hold, a street whose three samples disagree, or a street whose
// consensus area contradicts the feed's own `naselba` is a turn that either
// re-asks forever or answers the wrong district.
//
// It reads the feed's OWN fields (`adresa`, `naselba` — the live payload's
// spelling) and the shipped map, through the SAME reader the handler uses
// (`streetEvidence` + `areaAtPlace`), so it can never certify an answer the bot
// does not give.
//
// Usage: npm run audit:streets
// Exit code: 0 = every addressed street can be read, 1 = at least one
//            violation, or the feed/map could not be read (a clean report is
//            never faked).
//
// The machine-readable verdicts are written to data/street-audit-<date>.jsonl
// (gitignored): one line per feed row, with the street and the verdict.

import '../src/compat/node16';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '../src/config';
import { OfflineMapStore } from '../src/geo/offlineMap';
import { auditFeedStreets } from '../src/geo/feedStreetAudit';
import { streetEvidence } from '../src/handlers/streetGeography';
import { areaAtPlace } from '../src/handlers/areaPlace';
import { areaKey } from '../src/data/properties';

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : undefined;
};

async function main(): Promise<void> {
  const cfg = loadConfig();
  console.log(`[sweep-streets] feed: ${cfg.propertyDataUrl}`);

  const res = await fetch(cfg.propertyDataUrl);
  if (!res.ok) {
    console.error(`[sweep-streets] ✗ feed HTTP ${res.status} — cannot sweep`);
    process.exit(1);
  }
  const body = (await res.json()) as { properties?: Record<string, unknown>[] } | Record<string, unknown>[];
  const rows = Array.isArray(body) ? body : (body.properties ?? []);
  if (rows.length === 0) {
    console.error('[sweep-streets] ✗ the feed returned no rows — refusing to report "clean"');
    process.exit(1);
  }

  const map = new OfflineMapStore(cfg.skopjePoisDb);
  if (!map.available) {
    // No map means every street would silently pass. That is the one answer
    // this sweep must never give.
    console.error(`[sweep-streets] ✗ the offline map is not at ${cfg.skopjePoisDb} — nothing to check against`);
    process.exit(1);
  }

  // The area reader needs the feed's rows with the handler's own field names.
  const feedRows = rows.map(r => ({
    location: str(r.naselba) || str(r.location),
    address: str(r.adresa) || str(r.address),
    lat: num(r.lat) ?? null,
    lon: num(r.lon) ?? null,
  }));

  try {
    const report = await auditFeedStreets(rows, map, {
      readStreet: street => streetEvidence(street, map,
        (lat, lon) => areaAtPlace({ lat, lon }, feedRows, map)),
      sameArea: (a, b) => areaKey(a) === areaKey(b),
    });

    for (const i of report.issues) console.log(`  ✗ EB ${i.eb} [${i.kind}] ${i.detail}`);
    for (const w of report.warnings) console.log(`  ! EB ${w.eb} [${w.kind}] ${w.detail}`);
    console.log(
      `[sweep-streets] ${report.properties} propert(ies): ${report.addressed} with an address, `
      + `${report.placeAddressed} a place rather than a street; ${report.streets} distinct street(s), `
      + `${report.known} known to the map, ${report.resolved} with a settled area `
      + `(${report.folded} bound through a spelling fold); `
      + `${report.issues.length} violation(s), ${report.warnings.length} warning(s).`,
    );

    const dir = join(process.cwd(), 'data');
    mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().slice(0, 10);
    const out = join(dir, `street-audit-${stamp}.jsonl`);
    writeFileSync(out, report.verdicts.map(v => JSON.stringify(v)).join('\n') + '\n');
    console.log(`[sweep-streets] verdicts: ${out}`);

    process.exit(report.issues.length ? 1 : 0);
  } finally {
    map.close();
  }
}

main().catch((e) => {
  console.error('[sweep-streets] fatal:', (e as Error).message);
  process.exit(1);
});
