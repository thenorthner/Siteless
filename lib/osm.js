import { UserError } from './errors.js';
import { distanceKm, USER_AGENT } from './geo.js';
import { finishLead } from './leads.js';

const pick = (t, ...keys) => keys.map(k => t[k]).find(Boolean) ?? null;

export function toLead(el, label) {
  const t = el.tags ?? {};
  const phone = pick(t, 'phone', 'contact:phone', 'mobile', 'contact:mobile')?.split(';')[0].trim() ?? null;
  const address = t['addr:full'] ?? ([
    [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' '),
    t['addr:suburb'], t['addr:city'], t['addr:postcode']].filter(Boolean).join(', ') || null);
  return finishLead({
    key: `o:${el.type}/${el.id}`, source: 'osm', name: t['name:en'] ?? t.name, category: label, address,
    phone, phoneDisplay: phone, rating: null, reviews: null,
    websiteUrl: pick(t, 'website', 'contact:website', 'url', 'contact:facebook', 'contact:instagram'),
    hours: t.opening_hours ? [t.opening_hours] : null, closed: null,
    mapsUrl: `https://www.openstreetmap.org/${el.type}/${el.id}`,
    lat: el.lat ?? el.center?.lat ?? null, lng: el.lon ?? el.center?.lon ?? null,
  });
}

export async function searchOsm({ niche, area, centre, signal }) {
  if (!niche.osm.length)
    throw new UserError(`OpenStreetMap has no category for "${niche.label}". Use Google for this one, or pick another niche.`);
  const b = area.box, box = `(${b.south},${b.west},${b.north},${b.east})`;
  const parts = niche.osm.map(([k, v]) => `nwr["${k}"~"^(${v})$"]["name"]${box};`).join('');
  let data;
  try {
    const res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST', headers: { 'User-Agent': USER_AGENT },
      body: new URLSearchParams({ data: `[out:json][timeout:50];(${parts});out center tags 2000;` }),
      signal: AbortSignal.any([AbortSignal.timeout(60_000), ...(signal ? [signal] : [])]),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    data = await res.json();
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new UserError('OpenStreetMap\'s free server is busy. Wait a minute and search again.', 502);
  }
  return data.elements.map(el => toLead(el, niche.label))
    .filter(l => !area.radiusKm || l.lat == null || distanceKm(centre.lat, centre.lng, l.lat, l.lng) <= area.radiusKm);
}
