// Pages on these hosts are profiles or listings, not a website the business owns.
const PROFILE_HOSTS = {
  'facebook.com': 'Facebook', 'fb.com': 'Facebook', 'fb.me': 'Facebook', 'instagram.com': 'Instagram',
  'wa.me': 'WhatsApp', 'whatsapp.com': 'WhatsApp', 'youtube.com': 'YouTube', 'youtu.be': 'YouTube',
  'twitter.com': 'X', 'x.com': 'X', 'linkedin.com': 'LinkedIn', 't.me': 'Telegram',
  'linktr.ee': 'Linktree', 'g.page': 'Google profile', 'goo.gl': 'Google link', 'maps.google.com': 'Google Maps',
  'justdial.com': 'Justdial', 'jsdl.in': 'Justdial', 'indiamart.com': 'IndiaMART', 'sulekha.com': 'Sulekha',
  'tradeindia.com': 'TradeIndia', 'urbancompany.com': 'Urban Company', 'magicpin.in': 'magicpin',
  'zomato.com': 'Zomato', 'swiggy.com': 'Swiggy', 'dineout.co.in': 'Dineout', 'eazydiner.com': 'EazyDiner',
  'practo.com': 'Practo', 'lybrate.com': 'Lybrate', 'fresha.com': 'Fresha', 'yelp.com': 'Yelp',
  'tripadvisor.com': 'Tripadvisor', 'tripadvisor.in': 'Tripadvisor', 'booking.com': 'Booking.com',
  'airbnb.com': 'Airbnb', 'airbnb.co.in': 'Airbnb', 'oyorooms.com': 'OYO', 'makemytrip.com': 'MakeMyTrip',
  'goibibo.com': 'Goibibo', 'agoda.com': 'Agoda',
};

/** none = nothing at all, profile = only a social/listing page, site = its own website */
export function classifyWebsite(raw) {
  if (!raw) return { kind: 'none', url: null, label: 'None listed' };
  let url;
  try { url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`); }
  catch { return { kind: 'none', url: null, label: 'None listed' }; }
  const host = url.hostname.toLowerCase();
  // Google switched off its free business.site pages in 2024.
  if (host.endsWith('.business.site')) return { kind: 'none', url: null, label: 'Dead Google site' };
  for (const [h, name] of Object.entries(PROFILE_HOSTS))
    if (host === h || host.endsWith(`.${h}`)) return { kind: 'profile', url: url.href, label: `${name} only` };
  return { kind: 'site', url: url.href, label: host.replace(/^www\./, '') };
}

/** WhatsApp number in digits, or null when it is clearly a landline. */
export function whatsappNumber(phone) {
  if (!phone?.trim().startsWith('+')) return null;
  const d = phone.replace(/\D/g, '');
  if (d.startsWith('91')) return /^91[6-9]\d{9}$/.test(d) ? d : null;
  return d.length >= 8 && d.length <= 15 ? d : null;
}

/** 0-100. Needs a website (55) + reachable (20) + busy (15) + well liked (10). */
export function scoreLead({ website, phone, rating, reviews }) {
  const parts = [];
  const add = (points, why) => { if (points) parts.push({ points, why }); };
  if (website.kind === 'none') add(55, 'No website listed');
  else if (website.kind === 'profile') add(45, `${website.label}, no website of its own`);
  if (phone) add(20, 'Phone number listed');
  if (reviews) add(Math.min(15, Math.round(5 * Math.log10(reviews + 1))), `${reviews} reviews, so it has customers`);
  if (rating >= 4) add(10, `Rated ${rating}`);
  else if (rating >= 3.5) add(5, `Rated ${rating}`);
  return { score: parts.reduce((s, p) => s + p.points, 0), reasons: parts };
}

export function finishLead(base) {
  const website = classifyWebsite(base.websiteUrl);
  const { websiteUrl, ...rest } = base;
  const lead = { ...rest, website, whatsapp: whatsappNumber(base.phone) };
  return { ...lead, ...scoreLead(lead) };
}
