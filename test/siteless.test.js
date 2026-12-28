import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fakePlaces } from './fake-places.js';
import { classifyWebsite, finishLead, whatsappNumber } from '../lib/leads.js';
import { boxAround, distanceKm, searchArea } from '../lib/geo.js';
import { Store } from '../lib/store.js';

const fake = fakePlaces({ total: 200 });
await new Promise(r => fake.server.listen(0, '127.0.0.1', r));
process.env.PLACES_BASE_URL = `http://127.0.0.1:${fake.server.address().port}`;
const { searchGoogle } = await import('../lib/google.js');
test.after(() => fake.server.close());

const box = { south: 31, north: 31.2, west: 77, east: 77.2 }, centre = { lat: 31.1, lng: 77.1 };
const run = async (over = {}) => {
  const found = [];
  const out = await searchGoogle({ key: 'k', query: 'restaurant', area: { box, radiusKm: null }, centre, budget: 100, spend: () => true, onBatch: b => found.push(...b), ...over });
  return { ...out, found };
};

test('splits a full area until every open business is found, once each', async () => {
  const { found, stopped } = await run();
  const open = fake.all.filter(p => p.businessStatus === 'OPERATIONAL').length;
  assert.equal(found.length, open);
  assert.equal(new Set(found.map(f => f.key)).size, open);
  assert.equal(stopped, null);
});
test('stops at the depth budget and at the monthly limit', async () => {
  assert.deepEqual((({ requests, stopped }) => ({ requests, stopped }))(await run({ budget: 3 })), { requests: 3, stopped: 'depth' });
  let left = 2;
  assert.deepEqual((({ requests, stopped }) => ({ requests, stopped }))(await run({ spend: () => left-- > 0 })), { requests: 2, stopped: 'monthly' });
});
test('radius searches drop results outside the circle', async () => {
  const { found } = await run({ area: { box: boxAround(31.1, 77.1, 5), radiusKm: 5 } });
  assert.ok(found.length > 0);
  assert.ok(found.every(f => distanceKm(31.1, 77.1, f.lat, f.lng) <= 5));
});
test('sorts websites into none, profile and own site', () => {
  const kind = u => classifyWebsite(u).kind;
  assert.equal(kind(null), 'none');
  assert.equal(kind('https://abc.business.site/'), 'none');
  assert.equal(kind('https://m.facebook.com/abc'), 'profile');
  assert.equal(kind('https://www.zomato.com/shimla/abc'), 'profile');
  assert.equal(kind('https://notfacebook.com'), 'site');
  assert.equal(kind('javascript:alert(1)'), 'none');
});
test('WhatsApp is offered for Indian mobiles, not landlines', () => {
  assert.equal(whatsappNumber('+91 98160 12345'), '919816012345');
  assert.equal(whatsappNumber('+91 177 265 1234'), null);
  assert.equal(whatsappNumber(null), null);
});
test('a busy business without a website outranks one with a website', () => {
  const base = { phone: '+91 98160 12345', rating: 4.5, reviews: 300 };
  const without = finishLead({ ...base, websiteUrl: null }), withSite = finishLead({ ...base, websiteUrl: 'https://abc.in' });
  assert.ok(without.score > withSite.score);
  assert.ok(without.score <= 100);
});
test('very large places are limited to their centre', () => {
  const a = searchArea({ lat: 31.8, lng: 77.3, isPoint: false, box: [30.3, 33.2, 75.6, 79] }, null);
  assert.equal(a.clamped, true);
  assert.equal(a.radiusKm, 30);
});
test('store hides the key, enforces the limit and keeps only the ID of Google leads', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'siteless-')), 'db.json');
  const s = new Store(file);
  s.updateSettings({ apiKey: 'secret-key', monthlyLimit: 1 });
  assert.ok(!JSON.stringify(s.settings()).includes('secret-key'));
  assert.equal(s.spend('search'), true);
  assert.equal(s.spend('search'), false);
  s.saveLead('g:fake_place_0001', { status: 'contacted', notes: 'hi', snapshot: { key: 'g:fake_place_0001', name: 'X' } });
  const back = new Store(file).leads()[0];
  assert.equal(back.status, 'contacted');
  assert.equal(back.snapshot, undefined);
  assert.throws(() => s.saveLead('__proto__', {}));
  assert.throws(() => s.saveLead('g:fake_place_0001', { status: 'nope' }));
});
test('keeps call history, corrects a quick mis-click and survives a restart', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'siteless-')), 'db.json');
  const s = new Store(file), key = 'm:fake_place_0002';
  s.saveLead(key, { log: { outcome: 'won', quick: true } });
  s.saveLead(key, { log: { outcome: 'no-answer', quick: true }, followUp: '2030-01-01' });
  s.saveLead(key, { log: { outcome: 'waiting', note: 'Will ask partner' }, followUp: '2030-01-04' });
  s.saveLead(key, { log: { outcome: 'no-answer' }, followUp: '2030-01-05' });
  const back = new Store(file).leads()[0];
  assert.deepEqual(back.log.map(x => [x.outcome, x.note]), [['waiting', 'Will ask partner'], ['no-answer', '']]);
  assert.equal(back.status, 'no-answer');
  assert.equal(back.followUp, '2030-01-05');
  assert.equal(s.saveLead(key, { log: { outcome: 'not-interested' } }).followUp, '');
  assert.throws(() => s.saveLead(key, { log: { outcome: 'nope' } }));
});
test('remembers result lists, and an unfinished repeat drops nothing', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'siteless-')), 'db.json');
  const s = new Store(file), list = (...k) => ({ id: 'a', items: k.map(key => ({ key })) });
  s.saveSearch(list('1', '2'), true);
  s.saveSearch(list('2', '3'), false);
  assert.deepEqual(new Store(file).search('a').items.map(i => i.key), ['1', '2', '3']);
  s.saveSearch(list('4'), true);
  assert.deepEqual(s.searches().map(x => x.count), [1]);
});
test('reads businesses out of nested Google Maps data', async () => {
  const { readPlaces, toLead } = await import('../lib/maps.js');
  const place = (id, web, extra) => { const p = Array(204).fill(null); p[4] = [,,,,,,, 4.6]; p[7] = web && [web]; p[9] = [null, null, 31.1, 77.1];
    p[10] = '0x3905:0xcb4c'; p[11] = `Shop ${id}`; p[13] = ['Beauty Parlour']; p[39] = 'Mall Road'; p[78] = `ChIJ${id}xxxx`;
    p[178] = [['090000 00001', [['090000 00001', 1], ['+91 90000 00001', 2]]]]; p[203] = extra; return p; };
  const blob = [null, [")]}'\n" + JSON.stringify([[null, place('a', null)], [null, place('b', 'https://b.in', [['Permanently closed']])]])]];
  const [a, b] = readPlaces(blob).map(toLead);
  assert.equal(a.website.kind, 'none');
  assert.equal(a.whatsapp, '919000000001');
  assert.equal(a.phoneDisplay, '090000 00001');
  assert.equal(a.rating, 4.6);
  assert.equal(b.website.kind, 'site');
  assert.equal(b.closed, 'permanent');
});
