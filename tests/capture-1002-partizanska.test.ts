import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config';
import { Db } from '../src/store/db';
import { LandmarkService } from '../src/geo/landmarks';
import { OfflineMapStore } from '../src/geo/offlineMap';

// THE [10:02] CAPTURE — «NA KOLKAVO RASTOJANIE SE OD PARTIZANSKA?» was answered
// with «Не можам да го пронајдам тоа место на картата», although the map's
// ADDRESS table holds the boulevard («Партизански одреди»). findPlace() only
// consulted the POI table, so a street could never resolve.
const cfg = loadConfig();
const svc = new LandmarkService(new Db(':memory:'), {
  osm: false,
  offlineMap: new OfflineMapStore(cfg.skopjePoisDb),
});

test('[10:02] the Partizanski Odredi boulevard is a known place', () => {
  for (const name of ['Партизанска', 'Partizanska']) {
    const hit = svc.findPlace(name);
    assert.ok(hit, `${name} must resolve through the address table`);
    assert.ok(Math.abs(hit!.lat - 42.005) < 0.02, `${name}: ${JSON.stringify(hit)}`);
    assert.ok(Math.abs(hit!.lon - 21.383) < 0.02, `${name}: ${JSON.stringify(hit)}`);
    assert.match(hit!.name, /Партизански/iu, JSON.stringify(hit));
  }
});

test('[10:02] a real POI still outranks the street table', () => {
  const poi = svc.findPlace('Олимпико');
  assert.ok(poi, 'the mall is a POI');
  assert.notEqual(poi!.type, 'street');
});

test('[10:02] an unknown word is still a miss', () => {
  assert.equal(svc.findPlace('квазиместо'), undefined);
});
