// Reads Google Maps the way a visitor would: opens the search page in Chrome and scrolls the list.
// No API key. The list's own data already carries phone, website and rating, so business pages are not opened.
import { UserError } from './errors.js';
import { distanceKm, quarter, sidesKm } from './geo.js';
import { finishLead } from './leads.js';

const VIEW = { width: 1280, height: 900 };
const FULL = 100; // one list stops at about 120, so this many means there are probably more
const PAUSE_MS = 1300;
const DRY_SCROLLS = 5; // leave a list after this many scrolls without a new business in the area
export const MAPS_DEPTHS = { quick: { views: 1, max: 40 }, standard: { views: 5 }, deep: { views: 21 } };

const parse = s => { try { return JSON.parse(s.replace(/^\)\]\}'\s*/, '')); } catch { return null; } };

/** Pull every business record out of a Maps data blob, wherever it is nested. */
export function readPlaces(root) {
  const found = [];
  const walk = o => {
    if (typeof o === 'string') { if (o.startsWith(")]}'")) walk(parse(o)); return; }
    if (!Array.isArray(o)) return;
    if (typeof o[11] === 'string' && /^0x[\da-f]+:0x/.test(o[10] ?? '') && typeof o[78] === 'string') { found.push(o); return; }
    o.forEach(walk);
  };
  walk(root);
  return found;
}

export function toLead(p) {
  const phone = p[178]?.[0];
  const intl = phone?.[1]?.map(x => x?.[0]).find(x => typeof x === 'string' && x.startsWith('+'));
  const raw = JSON.stringify(p);
  const days = Array.isArray(p[203]?.[0]) ? p[203][0] : [];
  const hours = days.map(d => [d?.[0], d?.[3]?.map?.(x => x?.[0]).join(', ')]).filter(([d, t]) => typeof d === 'string' && t).map(([d, t]) => `${d}: ${t}`);
  return finishLead({
    key: `m:${p[78]}`, source: 'maps', name: p[11], category: p[13]?.[0] ?? null,
    address: typeof p[39] === 'string' ? p[39] : p[2]?.join(', ') ?? null,
    phone: intl ?? phone?.[0] ?? null, phoneDisplay: phone?.[0] ?? null,
    rating: p[4]?.[7] ?? null, reviews: p[4]?.[8] ?? null, websiteUrl: p[7]?.[0] ?? null,
    hours: hours.length ? hours : null,
    closed: raw.includes('"Permanently closed"') ? 'permanent' : raw.includes('"Temporarily closed"') ? 'temporary' : null,
    mapsUrl: `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(p[78])}`,
    lat: p[9]?.[2] ?? null, lng: p[9]?.[3] ?? null,
  });
}

function mapUrl(query, b) {
  const lat = (b.south + b.north) / 2, lng = (b.west + b.east) / 2, { w, h } = sidesKm(b);
  const perPixel = 156543 * Math.cos(lat * Math.PI / 180);
  const zoom = Math.floor(Math.log2(perPixel * Math.min(VIEW.width / (w * 1000), VIEW.height / (h * 1000))));
  return `https://www.google.com/maps/search/${encodeURIComponent(query)}/@${lat.toFixed(6)},${lng.toFixed(6)},${Math.min(18, Math.max(9, zoom))}z?hl=en`;
}

const inside = (l, area, centre) => l.lat == null ? false
  : area.radiusKm ? distanceKm(centre.lat, centre.lng, l.lat, l.lng) <= area.radiusKm
  : l.lat >= area.box.south && l.lat <= area.box.north && l.lng >= area.box.west && l.lng <= area.box.east;

async function openBrowser() {
  let chromium;
  try { ({ chromium } = await import('playwright-core')); }
  catch { throw new UserError('Run "npm install" in the Siteless folder once, then start it again.', 500); }
  try { return await chromium.launch({ channel: 'chrome', headless: true }); }
  catch { throw new UserError('Google Chrome could not be started. Install it from google.com/chrome and try again.', 500); }
}

function checkBlocked(page) {
  const { hostname, pathname } = new URL(page.url());
  if (pathname.startsWith('/sorry')) throw new UserError('Google is asking to confirm you are not a robot, so the search stopped. Wait an hour or so before searching again.', 429);
  if (hostname.startsWith('consent.')) throw new UserError('Google is showing its cookie page instead of results, so it cannot be read from this network.', 502);
}

let busy = false;

export async function searchMaps({ query, area, centre, depth, onBatch, signal }) {
  if (busy) throw new UserError('Another Google Maps search is still running. Stop it first or wait for it to finish.', 409);
  busy = true;
  let browser;
  const stop = () => browser?.close().catch(() => {});
  signal?.addEventListener('abort', stop);
  try {
    browser = await openBrowser();
    const page = await (await browser.newContext({ locale: 'en-IN', viewport: VIEW })).newPage();
    const { views, max = Infinity } = MAPS_DEPTHS[depth] ?? MAPS_DEPTHS.standard;
    const seen = new Set(), tiles = [area.box];
    let inView = new Set(), used = 0, total = 0;

    const take = root => {
      const fresh = [];
      for (const p of readPlaces(root)) {
        inView.add(p[78]);
        if (seen.has(p[78])) continue;
        seen.add(p[78]);
        const lead = toLead(p);
        if (lead.closed !== 'permanent' && inside(lead, area, centre)) fresh.push(lead);
      }
      total += fresh.length;
      if (fresh.length) onBatch(fresh);
    };
    let reading = [];
    page.on('response', r => {
      if (r.url().includes('tbm=map')) reading.push(r.text().then(t => {
        const s = t.trim();
        take(s.endsWith('/*""*/') ? parse(s.slice(0, -6))?.d : parse(s));
      }).catch(() => {}));
    });

    while (tiles.length && used < views) {
      if (signal?.aborted) return { stopped: 'cancelled' };
      const box = tiles.shift();
      used++; inView = new Set(); reading = [];
      await page.goto(mapUrl(query, box), { waitUntil: 'domcontentloaded', timeout: 45_000 });
      checkBlocked(page);
      // A single match opens as a business page (h1) with no list.
      await page.waitForSelector('div[role="feed"], h1', { timeout: 20_000 }).catch(() => {});
      checkBlocked(page);
      take(await page.evaluate(() => JSON.parse(JSON.stringify(window.APP_INITIALIZATION_STATE ?? null))));

      let still = 0, last = -1, dry = 0, before = total;
      while (still < 5 && dry < DRY_SCROLLS && inView.size < max) {
        if (signal?.aborted) return { stopped: 'cancelled' };
        const list = await page.evaluate(() => {
          const f = document.querySelector('div[role="feed"]');
          if (!f) return null;
          f.scrollTop = f.scrollHeight;
          return { count: f.querySelectorAll('a[href*="/maps/place/"]').length, end: /reached the end of the list/i.test(f.innerText) };
        });
        if (!list || list.end) break;
        still = list.count === last ? still + 1 : 0;
        last = list.count;
        await page.waitForTimeout(PAUSE_MS);
        checkBlocked(page);
        dry = total === before ? dry + 1 : 0;
        before = total;
      }
      await Promise.all(reading);
      if (last > 0 && !inView.size) throw new UserError('Google Maps has changed its page, so Siteless can no longer read it. The app needs an update.', 502);
      if (inView.size >= FULL && Math.max(...Object.values(sidesKm(box))) > 0.8) tiles.push(...quarter(box));
      else if (inView.size >= max) return { stopped: 'depth' };
    }
    return { stopped: tiles.length ? 'depth' : null };
  } catch (e) {
    if (signal?.aborted) return { stopped: 'cancelled' };
    if (e instanceof UserError) throw e;
    console.error(e);
    throw new UserError('Google Maps did not load properly. Check your internet connection and try again.', 502);
  } finally {
    signal?.removeEventListener('abort', stop);
    await stop();
    busy = false;
  }
}
