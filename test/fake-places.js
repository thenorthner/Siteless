// Stand-in for Google's Places API: holds `total` made-up businesses spread over a box and applies the
// real rules that matter here (20 per page, 60 per query, results only from inside the rectangle).
import http from 'node:http';

export function fakePlaces({ total = 200, south = 31.0, west = 77.0, size = 0.2 } = {}) {
  const sites = [undefined, undefined, 'https://www.instagram.com/example', 'https://example.com/', 'https://old.business.site/'];
  const all = Array.from({ length: total }, (_, i) => ({
    id: `fake_place_${String(i).padStart(4, '0')}`, displayName: { text: `Test Business ${i}` }, formattedAddress: `${i} Test Road, Shimla`,
    location: { latitude: south + size * ((i * 0.6180339) % 1), longitude: west + size * ((i * 0.7548776) % 1) },
    businessStatus: i % 50 === 49 ? 'CLOSED_PERMANENTLY' : 'OPERATIONAL', primaryTypeDisplayName: { text: 'Restaurant' },
    ...(i % 7 && { nationalPhoneNumber: `098160 ${String(i).padStart(5, '0')}`, internationalPhoneNumber: `+91 98160 ${String(i).padStart(5, '0')}` }),
    ...(i % 9 && { rating: 3 + (i % 21) / 10, userRatingCount: (i * 37) % 900 + 1 }), websiteUri: sites[i % 5],
    regularOpeningHours: { weekdayDescriptions: ['Monday: 9:00 AM – 9:00 PM', 'Sunday: Closed'] },
  }));
  const log = [];
  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c;
    log.push({ url: req.url, headers: req.headers, body: raw && JSON.parse(raw) });
    const reply = (s, o) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.method === 'GET') return reply(200, all.find(p => req.url.includes(p.id)) ?? {});
    const { locationRestriction: { rectangle: { low, high } }, pageToken = '0', pageSize } = JSON.parse(raw);
    const hits = all.filter(p => p.location.latitude >= low.latitude && p.location.latitude < high.latitude &&
      p.location.longitude >= low.longitude && p.location.longitude < high.longitude).slice(0, 60);
    const at = Number(pageToken), next = at + pageSize;
    reply(200, { places: hits.slice(at, next), ...(next < hits.length && { nextPageToken: String(next) }) });
  });
  return { server, log, all };
}
