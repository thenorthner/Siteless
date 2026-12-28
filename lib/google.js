import { UserError } from './errors.js';
import { distanceKm, quarter, sidesKm } from './geo.js';
import { finishLead } from './leads.js';

const BASE = process.env.PLACES_BASE_URL || 'https://places.googleapis.com';
const FIELDS = ['id', 'displayName', 'formattedAddress', 'location', 'businessStatus', 'primaryTypeDisplayName',
  'googleMapsUri', 'nationalPhoneNumber', 'internationalPhoneNumber', 'websiteUri', 'rating',
  'userRatingCount', 'regularOpeningHours.weekdayDescriptions'];
const PAGE_SIZE = 20;
const MAX_PAGES = 3; // Google returns at most 60 results per query
const MIN_TILE_KM = 0.4;

export const mapsLink = id => `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(id)}`;

export function toLead(p) {
  return finishLead({
    key: `g:${p.id}`, source: 'google', name: p.displayName?.text ?? 'Unnamed business',
    category: p.primaryTypeDisplayName?.text ?? null, address: p.formattedAddress ?? null,
    phone: p.internationalPhoneNumber ?? p.nationalPhoneNumber ?? null,
    phoneDisplay: p.nationalPhoneNumber ?? p.internationalPhoneNumber ?? null,
    rating: p.rating ?? null, reviews: p.userRatingCount ?? 0, websiteUrl: p.websiteUri ?? null,
    hours: p.regularOpeningHours?.weekdayDescriptions ?? null, closed: closedState(p.businessStatus),
    mapsUrl: p.googleMapsUri ?? mapsLink(p.id),
    lat: p.location?.latitude ?? null, lng: p.location?.longitude ?? null,
  });
}
const closedState = s => s === 'CLOSED_PERMANENTLY' ? 'permanent' : s === 'CLOSED_TEMPORARILY' ? 'temporary' : null;

async function call(path, { key, mask, body, signal }) {
  let res;
  try {
    res = await fetch(BASE + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': mask, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
      signal: AbortSignal.any([AbortSignal.timeout(20_000), ...(signal ? [signal] : [])]),
    });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new UserError('Could not reach Google. Check your internet connection and try again.', 502);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw explain(res.status, data.error);
  return data;
}

function explain(status, err = {}) {
  const reason = err.details?.find(d => d.reason)?.reason ?? '';
  const msg = err.message ?? '';
  if (reason === 'API_KEY_INVALID' || /api key not valid/i.test(msg))
    return new UserError('Google says this API key is not valid. Copy it again and save it in Settings.', 400);
  if (reason === 'SERVICE_DISABLED' || /has not been used|is disabled/i.test(msg))
    return new UserError('"Places API (New)" is not switched on for this key\'s Google Cloud project. Enable it, wait a few minutes, then search again.', 403);
  if (reason === 'BILLING_DISABLED' || /billing/i.test(msg))
    return new UserError('Google needs a billing account on this project before it returns results, even inside the free limit.', 403);
  if (reason.startsWith('API_KEY_') && reason.endsWith('_BLOCKED'))
    return new UserError('This key has restrictions that block the Places API. Allow "Places API (New)" for it in Google Cloud, with no website restriction.', 403);
  if (status === 429) return new UserError('Google\'s request limit was reached. Try again in a little while.', 429);
  return new UserError(`Google returned an error (${status}). ${msg}`.trim(), 502);
}

/**
 * Search a box. A query is capped at 60 results, so any box that fills up is cut into four and
 * searched again, until every box fits under the cap or the request budget runs out.
 * `spend()` must return false when no more requests are allowed.
 */
export async function searchGoogle({ key, query, area, centre, budget, spend, onBatch, signal }) {
  const seen = new Set();
  const tiles = [area.box];
  let requests = 0, capped = false;

  while (tiles.length) {
    const box = tiles.shift();
    let pageToken, count = 0;
    for (let page = 0; page < MAX_PAGES; page++) {
      if (signal?.aborted) return { requests, stopped: 'cancelled' };
      if (requests >= budget) return { requests, stopped: 'depth' };
      if (!spend()) return { requests, stopped: 'monthly' };
      requests++;
      const data = await call('/v1/places:searchText', {
        key, signal, mask: [...FIELDS.map(f => `places.${f}`), 'nextPageToken'].join(','),
        body: {
          textQuery: query, pageSize: PAGE_SIZE, languageCode: 'en', ...(pageToken && { pageToken }),
          locationRestriction: { rectangle: {
            low: { latitude: box.south, longitude: box.west },
            high: { latitude: box.north, longitude: box.east } } },
        },
      });
      const places = data.places ?? [];
      count += places.length;
      const fresh = places.filter(p => !seen.has(p.id) && seen.add(p.id)).map(toLead)
        .filter(l => l.closed !== 'permanent')
        .filter(l => !area.radiusKm || l.lat == null || distanceKm(centre.lat, centre.lng, l.lat, l.lng) <= area.radiusKm);
      onBatch(fresh, requests);
      pageToken = data.nextPageToken;
      if (!pageToken) break;
    }
    if (count >= PAGE_SIZE * MAX_PAGES) {
      const { h, w } = sidesKm(box);
      if (Math.max(h, w) / 2 >= MIN_TILE_KM) tiles.push(...quarter(box));
      else capped = true;
    }
  }
  return { requests, stopped: capped ? 'dense' : null };
}

export async function placeDetails({ key, id }) {
  return toLead(await call(`/v1/places/${encodeURIComponent(id)}?languageCode=en`, { key, mask: FIELDS.join(',') }));
}
