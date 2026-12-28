import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { UserError } from './lib/errors.js';
import { NICHE_GROUPS, resolveNiche } from './lib/niches.js';
import { geocode, searchArea } from './lib/geo.js';
import { mapsLink, placeDetails, searchGoogle } from './lib/google.js';
import { searchMaps } from './lib/maps.js';
import { searchOsm } from './lib/osm.js';
import { adoptOldData, STATUSES, Store } from './lib/store.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4680);
// Kept in the home folder, so deleting or re-downloading the app does not delete the leads.
const DATA_FILE = path.join(process.env.DATA_DIR || path.join(os.homedir(), '.siteless'), 'siteless.json');
if (!process.env.DATA_DIR) adoptOldData(path.join(ROOT, 'data', 'siteless.json'), DATA_FILE);
const store = new Store(DATA_FILE);
const DEPTHS = { quick: 3, standard: 15, deep: 45 };
const RADII = [1, 2, 5, 10, 25];
const STATIC = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'] };

const json = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
};

async function readBody(req) {
  // Requiring JSON makes browsers block cross-site posts to this local server.
  if (!req.headers['content-type']?.startsWith('application/json')) throw new UserError('Expected JSON.', 415);
  let size = 0; const chunks = [];
  for await (const c of req) { if ((size += c.length) > 200_000) throw new UserError('Request too large.', 413); chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks)); } catch { throw new UserError('Invalid JSON.'); }
}

async function search(req, res) {
  const input = await readBody(req);
  const niche = resolveNiche(input.niche, input.custom);
  if (!niche) throw new UserError('Choose a niche first.');
  const location = String(input.location ?? '').trim().slice(0, 200);
  if (!location) throw new UserError('Enter a location.');
  const google = input.source === 'google';
  if (google && !store.apiKey) throw new UserError('Add your Google API key in Settings, or switch the source to Google Maps.');
  const radius = RADII.includes(Number(input.radius)) ? Number(input.radius) : null;

  const places = await geocode(location);
  if (!places.length) throw new UserError(`No place found for "${location}". Try adding the city or state.`, 404);
  const index = Number.isInteger(input.pick) && places[input.pick] ? input.pick : 0;
  const centre = places[index];
  const area = searchArea(centre, radius);

  const abort = new AbortController();
  res.on('close', () => abort.abort());
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' });
  const found = []; let complete = false, stopped = null;
  const send = o => {
    if (o.type === 'batch') found.push(...o.items);
    if (o.type === 'done') { complete = !abort.signal.aborted; stopped = o.stopped; }
    if (!res.destroyed) res.write(JSON.stringify(o) + '\n');
  };
  const meta = { name: centre.name, index, options: places.map(p => p.name), clamped: area.clamped, radiusKm: area.radiusKm };
  send({ type: 'area', ...meta });
  try {
    if (google) {
      const out = await searchGoogle({
        key: store.apiKey, query: niche.q, area, centre, budget: DEPTHS[input.depth] ?? DEPTHS.standard,
        spend: () => store.spend('search'), signal: abort.signal,
        onBatch: (items, requests) => send({ type: 'batch', items, requests, usage: store.usage() }),
      });
      send({ type: 'done', ...out, usage: store.usage() });
    } else if (input.source !== 'osm') {
      const out = await searchMaps({ query: niche.q, area, centre, depth: input.depth, signal: abort.signal,
        onBatch: items => send({ type: 'batch', items }) });
      send({ type: 'done', ...out });
    } else {
      const items = await searchOsm({ niche, area, centre, signal: abort.signal });
      send({ type: 'batch', items, requests: 0 });
      send({ type: 'done', requests: 0, stopped: null });
    }
  } catch (e) {
    if (!abort.signal.aborted) {
      if (!(e instanceof UserError)) console.error(e);
      send({ type: 'error', message: e instanceof UserError ? e.message : 'Something went wrong during the search.', usage: store.usage() });
    }
  }
  // The Places API does not allow keeping its results, so only the other sources are remembered.
  if (!google && found.length) {
    const custom = input.niche === 'custom' ? String(input.custom).trim().slice(0, 80) : '';
    const source = input.source === 'osm' ? 'osm' : 'maps';
    store.saveSearch({ id: JSON.stringify([input.niche, custom.toLowerCase(), centre.name, radius, source]),
      form: { niche: input.niche, custom, location, radius: radius ?? '', depth: input.depth, source },
      meta: { ...meta, niche: custom || niche.label, source, stopped: complete ? stopped : 'early' }, items: found }, complete);
  }
  res.end();
}

function csv(res) {
  // A leading = + - @ would run as a formula in Excel; phone numbers keep their +.
  const cell = v => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s) && !/^\+[\d\s()-]+$/.test(s)) s = `'${s}`;
    return `"${s.replaceAll('"', '""')}"`;
  };
  const head = ['Status', 'Niche', 'Area', 'Contact name', 'Contact phone', 'Follow-up', 'Times contacted', 'Last contacted', 'Last reply', 'Notes', 'Business', 'Phone', 'Rating', 'Website', 'Address', 'Map link', 'Saved'];
  const rows = store.leads().map(l => [l.status, l.niche, l.area, l.contactName, l.contactPhone, l.followUp, l.log?.length ?? 0, l.log?.at(-1)?.at.slice(0, 10), l.log?.findLast(x => x.note)?.note, l.notes,
    l.snapshot?.name, l.snapshot?.phone, l.snapshot?.rating, l.snapshot?.website?.label, l.snapshot?.address, l.snapshot?.mapsUrl ?? mapsLink(l.key.slice(2)), l.savedAt.slice(0, 10)]);
  res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="siteless-leads.csv"' });
  res.end('\uFEFF' + [head, ...rows].map(r => r.map(cell).join(',')).join('\r\n'));
}

async function handle(req, res) {
  // Only answer to local names, so another website cannot reach this server through DNS tricks.
  if (![`localhost:${PORT}`, `127.0.0.1:${PORT}`].includes(req.headers.host)) throw new UserError('Forbidden.', 403);
  const url = new URL(req.url, 'http://localhost');
  const route = `${req.method} ${url.pathname}`;

  if (req.method === 'GET' && STATIC[url.pathname]) {
    const [file, type] = STATIC[url.pathname];
    res.writeHead(200, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" });
    return fs.createReadStream(path.join(ROOT, 'public', file)).pipe(res);
  }
  switch (route) {
    case 'GET /api/state': return json(res, 200, {
      niches: NICHE_GROUPS.map(g => ({ group: g.group, items: g.items.map(i => ({ id: i.id, label: i.label, osm: i.osm.length > 0 })) })),
      settings: store.settings(), usage: store.usage(), leads: store.leads(), statuses: STATUSES, searches: store.searches() });
    case 'POST /api/searches/open': {
      const s = store.search((await readBody(req)).id);
      if (!s) throw new UserError('That search is no longer saved. Search again.', 404);
      return json(res, 200, { search: s });
    }
    case 'POST /api/search': return search(req, res);
    case 'POST /api/settings': store.updateSettings(await readBody(req)); return json(res, 200, { settings: store.settings(), usage: store.usage() });
    case 'POST /api/leads': { const b = await readBody(req); return json(res, 200, { lead: store.saveLead(b.key, b) }); }
    case 'POST /api/leads/remove': store.removeLead((await readBody(req)).key); return json(res, 200, { ok: true });
    case 'POST /api/details': {
      const { key } = await readBody(req);
      const saved = store.db.leads[key];
      if (!saved) throw new UserError('That lead is not saved.', 404);
      if (saved.snapshot) return json(res, 200, { item: saved.snapshot, usage: store.usage() });
      if (!store.apiKey) throw new UserError('Add your Google API key in Settings to load this business.');
      if (!store.spend('details')) throw new UserError('This month\'s request limit is used up. You can raise it in Settings.', 429);
      return json(res, 200, { item: await placeDetails({ key: store.apiKey, id: key.slice(2) }), usage: store.usage() });
    }
    case 'GET /api/leads.csv': return csv(res);
    default: throw new UserError('Not found.', 404);
  }
}

const server = http.createServer((req, res) => handle(req, res).catch(e => {
  if (!(e instanceof UserError)) console.error(e);
  if (res.headersSent) return res.end();
  json(res, e.status ?? 500, { error: e instanceof UserError ? e.message : 'Something went wrong. See the terminal for details.' });
}));
server.on('error', e => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Siteless may already be running: http://localhost:${PORT}` : e);
  process.exit(1);
});
server.listen(PORT, '127.0.0.1', () => {
  const url = `http://localhost:${PORT}`;
  console.log(`Siteless is running at ${url}  (press Ctrl+C to stop)`);
  if (process.env.OPEN_BROWSER && process.platform === 'darwin') execFile('open', [url]);
});
