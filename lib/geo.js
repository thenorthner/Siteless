import { UserError } from './errors.js';

export const USER_AGENT = 'local-business-finder/1.0';
const KM_PER_DEG = 111.32;
const MAX_SIDE_KM = 60;
// OSM stores many towns as a single point with a made-up box, so size those by type.
const POINT_RADIUS_KM = { city: 10, town: 5, municipality: 5, suburb: 2.5, village: 2 };

const cache = new Map();
let queue = Promise.resolve();

// Nominatim allows one request per second.
function throttled(fn) {
  const run = queue.then(fn);
  queue = run.catch(() => {}).then(() => new Promise(r => setTimeout(r, 1100)));
  return run;
}

export async function geocode(query, fetchFn = fetch) {
  const key = query.trim().toLowerCase();
  if (cache.has(key)) return cache.get(key);
  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.search = new URLSearchParams({ q: query, format: 'jsonv2', limit: '5', 'accept-language': 'en' });
  let rows;
  try {
    const res = await throttled(() => fetchFn(url, {
      headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(20_000) }));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    rows = await res.json();
  } catch {
    throw new UserError('Could not look up that location. Check your internet connection and try again.', 502);
  }
  const places = rows.map(r => ({
    name: r.display_name, lat: Number(r.lat), lng: Number(r.lon),
    kind: r.addresstype, isPoint: r.osm_type === 'node',
    box: r.boundingbox.map(Number), // south, north, west, east
  }));
  if (places.length) cache.set(key, places);
  return places;
}

export function boxAround(lat, lng, km) {
  const dLat = km / KM_PER_DEG;
  const dLng = km / (KM_PER_DEG * Math.max(0.05, Math.cos(lat * Math.PI / 180)));
  return { south: lat - dLat, north: lat + dLat, west: lng - dLng, east: lng + dLng };
}

export function sidesKm(b) {
  const mid = (b.south + b.north) / 2;
  return { h: (b.north - b.south) * KM_PER_DEG,
           w: (b.east - b.west) * KM_PER_DEG * Math.cos(mid * Math.PI / 180) };
}

export function distanceKm(aLat, aLng, bLat, bLng) {
  const r = Math.PI / 180;
  const s = Math.sin((bLat - aLat) * r / 2) ** 2 +
    Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin((bLng - aLng) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(s));
}

/** Turn a geocoded place + optional radius into the box to search. */
export function searchArea(place, radiusKm) {
  if (radiusKm) return { box: boxAround(place.lat, place.lng, radiusKm), radiusKm, clamped: false };
  if (place.isPoint) {
    const km = POINT_RADIUS_KM[place.kind] ?? 2;
    return { box: boxAround(place.lat, place.lng, km), radiusKm: km, clamped: false };
  }
  const [south, north, west, east] = place.box;
  const box = { south, north, west, east };
  const { h, w } = sidesKm(box);
  if (h > MAX_SIDE_KM || w > MAX_SIDE_KM)
    return { box: boxAround(place.lat, place.lng, MAX_SIDE_KM / 2), radiusKm: MAX_SIDE_KM / 2, clamped: true };
  if (Math.max(h, w) < 1) return { box: boxAround(place.lat, place.lng, 1), radiusKm: 1, clamped: false };
  return { box, radiusKm: null, clamped: false };
}

export function quarter(b) {
  const lat = (b.south + b.north) / 2, lng = (b.west + b.east) / 2;
  return [
    { south: lat, north: b.north, west: b.west, east: lng },
    { south: lat, north: b.north, west: lng, east: b.east },
    { south: b.south, north: lat, west: b.west, east: lng },
    { south: b.south, north: lat, west: lng, east: b.east },
  ];
}
