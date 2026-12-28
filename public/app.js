const $ = id => document.getElementById(id);
/** Build an element. Text always goes in as text, never as HTML. */
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter(c => c != null && c !== false));
  return el;
}
async function api(path, body) {
  const res = await fetch(path, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}

const STATUS = { new: 'Not contacted', 'no-answer': 'No answer', 'follow-up': 'Call later', waiting: 'Will get back to me', contacted: 'Message sent', interested: 'Interested', won: 'Became a client', 'not-interested': 'Not interested', 'wrong-number': 'Wrong number' };
const CLOSED = ['won', 'not-interested', 'wrong-number'];
// Days until the suggested follow-up. The date can always be changed.
const NEXT_IN = { 'no-answer': 1, 'follow-up': 1, waiting: 3, contacted: 2, interested: 2 };
const SITE = { none: 'No website', profile: 'Social or listing only', site: 'Has website', all: 'All' };
const COLS = [['name', 'Business'], ['phone', 'Phone'], ['saved', 'Call result'], ['rating', 'Rating', 1], ['reviews', 'Reviews', 1], ['website', 'Website'], ['address', 'Address'], ['score', 'Lead score', 1]];
const S = { niches: [], settings: {}, usage: {}, saved: new Map(), items: [], recent: [], meta: {}, sort: ['score', -1], site: 'none', status: 'all', live: new Map(), abort: null };

const extLink = (href, text, cls) => h('a', { href, target: '_blank', rel: 'noopener noreferrer', class: cls }, text);
const num = n => n == null ? '–' : n.toLocaleString('en-IN');
const today = (plus = 0) => { const d = new Date(); d.setDate(d.getDate() + plus); return d.toLocaleDateString('en-CA'); };
const nextDate = outcome => NEXT_IN[outcome] ? today(NEXT_IN[outcome]) : '';
const day = d => new Date(d.length === 10 ? `${d}T00:00` : d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const isDue = l => Boolean(l.followUp) && l.followUp <= today() && !CLOSED.includes(l.status);
const lastReply = l => l.log?.findLast(x => x.note)?.note;

function showUsage(u) {
  if (u) S.usage = u;
  $('usage').textContent = S.settings.hasKey ? `${num(S.usage.search)} of ${num(S.usage.limit)} Google searches used this month` : '';
}
function show(view) {
  for (const v of ['find', 'saved', 'settings']) $(`view-${v}`).hidden = v !== view;
  document.querySelectorAll('[data-view]').forEach(b => b.dataset.view === view ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  if (view === 'saved') renderSaved();
  if (view === 'settings') fillSettings();
}

/* ---------- Search ---------- */
function syncForm() {
  const osm = $('source').value === 'osm';
  $('depthWrap').hidden = osm;
  $('customWrap').hidden = $('niche').value !== 'custom';
  $('custom').required = $('niche').value === 'custom';
  $('apiOption').hidden = $('apiOption').disabled = !S.settings.hasKey;
  for (const o of $('niche').options) o.disabled = osm && o.dataset.osm === 'no';
  if ($('niche').selectedOptions[0]?.disabled) $('niche').value = '';
}
function setStatus(kids, error) { $('status').className = error ? 'error' : ''; $('status').replaceChildren(...[kids].flat()); }

async function runSearch(pick) {
  S.abort?.abort();
  const abort = S.abort = new AbortController();
  const nicheOpt = $('niche').selectedOptions[0];
  const body = { niche: $('niche').value, custom: $('custom').value, location: $('location').value, radius: $('radius').value, depth: $('depth').value, source: $('source').value, pick };
  S.items = [];
  S.meta = { niche: body.niche === 'custom' ? body.custom : nicheOpt.textContent, source: body.source };
  $('results').hidden = true;
  $('go').textContent = 'Stop';
  S.site = 'none';
  setStatus(`Looking up ${body.location}…`);
  let ended = false;
  try {
    const res = await fetch('/api/search', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: abort.signal });
    if (!res.ok) throw new Error((await res.json()).error);
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value;
      const lines = buf.split('\n'); buf = lines.pop();
      for (const l of lines) if (l) { const m = JSON.parse(l); ended ||= m.type === 'done' || m.type === 'error'; onMessage(m); }
    }
    if (!ended) throw new Error('The search was cut off. Check that Siteless is still running, then search again.');
  } catch (e) {
    if (S.abort !== abort) return;
    if (abort.signal.aborted) finish('Stopped.');
    else setStatus(e.message, true);
  } finally {
    if (S.abort === abort) { S.abort = null; $('go').textContent = 'Search'; setTimeout(loadRecent, 300); }
  }
}
const STOPPED = {
  depth: 'There may be more. Choose a greater depth or a smaller area to find them.',
  monthly: 'Stopped at your monthly request limit. You can change it in Settings.',
  dense: 'Some very busy spots may have more than Google will list.',
  early: 'This search was stopped before it finished.',
};
function onMessage(m) {
  if (m.usage) showUsage(m.usage);
  if (m.type === 'area') { Object.assign(S.meta, m); setStatus(`Searching ${m.name}…`); }
  if (m.type === 'batch') {
    S.items.push(...m.items);
    setStatus(`Searching ${S.meta.name}… ${tally()} so far`);
    // Redrawing would close a list or date the user has open; the final redraw catches up.
    if (!document.activeElement?.closest('#rows')) renderResults();
  }
  if (m.type === 'done') finish(STOPPED[m.stopped]);
  if (m.type === 'error') setStatus(S.items.length ? `${m.message} Showing the ${num(S.items.length)} found before that.` : m.message, true);
}
const tally = () => `${num(S.items.filter(i => i.website.kind === 'none').length)} without a website, out of ${num(S.items.length)} found`;
function finish(extra) {
  const { name, options, index, clamped, radiusKm } = S.meta;
  if (!name) return setStatus(extra ?? '');
  const parts = [h('span', {}, S.items.length ? `${S.meta.niche}: ${tally()} in ` : `No ${S.meta.niche} found in `)];
  parts.push(options.length > 1
    ? h('select', { 'aria-label': 'Change which place was searched', onchange: e => runSearch(Number(e.target.value)) }, options.map((o, i) => h('option', { value: i, selected: i === index }, o)))
    : h('b', {}, name));
  if (clamped) parts.push(h('span', {}, `That area is very large, so only ${radiusKm} km around its centre was searched.`));
  if (extra) parts.push(h('span', {}, extra));
  setStatus(parts);
  renderResults();
}

const contacted = key => (S.saved.get(key)?.status ?? 'new') !== 'new';
function filtered() {
  const q = $('fText').value.trim().toLowerCase(), rating = +$('fRating').value, reviews = +$('fReviews').value;
  return S.items.filter(i => (!$('fPhone').checked || i.phone) && (!$('fCalled').value || ($('fCalled').value === 'yes') === contacted(i.key)) &&
    (!rating || i.rating >= rating) && (!reviews || i.reviews >= reviews) && (!q || `${i.name} ${i.address ?? ''}`.toLowerCase().includes(q)));
}
function sortValue(i, k) {
  if (k === 'website') return i.website.label.toLowerCase();
  if (k === 'saved') return S.saved.get(i.key)?.status ?? '';
  const v = i[k]; return typeof v === 'string' ? v.toLowerCase() : v;
}
function segment(el, options, current, set) {
  el.replaceChildren(...options.map(([k, label, count]) => h('button', { type: 'button', 'aria-pressed': String(k === current), onclick: () => set(k) }, `${label} ${num(count)}`)));
}
function renderResults() {
  $('results').hidden = !S.items.length;
  const hasReviews = S.items.some(i => i.reviews != null);
  $('reviewsWrap').hidden = !hasReviews;
  const cols = COLS.filter(([k]) => k !== 'reviews' || hasReviews);
  const base = filtered();
  segment($('siteFilter'), Object.entries(SITE).map(([k, l]) => [k, l, k === 'all' ? base.length : base.filter(i => i.website.kind === k).length]), S.site, k => { S.site = k; renderResults(); });
  const [key, dir] = S.sort;
  const list = base.filter(i => S.site === 'all' || i.website.kind === S.site).sort((a, b) => {
    const x = sortValue(a, key), y = sortValue(b, key);
    if (x == null || x === '') return y == null || y === '' ? 0 : 1; // blanks always last
    if (y == null || y === '') return -1;
    return (x < y ? -1 : x > y ? 1 : 0) * dir || (b.reviews ?? 0) - (a.reviews ?? 0);
  });
  $('heads').replaceChildren(...cols.map(([k, label, n]) => h('th', { class: n && 'num', 'aria-sort': k === key && (dir > 0 ? 'ascending' : 'descending') },
    h('button', { type: 'button', onclick: () => { S.sort = [k, k === key ? -dir : n ? -1 : 1]; renderResults(); } }, label, k === key ? (dir > 0 ? ' ↑' : ' ↓') : ''))));
  $('rows').replaceChildren(...list.map(i => row(i, hasReviews)));
  $('empty').hidden = list.length > 0;
  $('attribution').replaceChildren(...(S.meta.source === 'osm'
    ? ['Data © ', extLink('https://www.openstreetmap.org/copyright', 'OpenStreetMap contributors'), '. It has no ratings, and a missing website or phone may only mean nobody has added it.']
    : ['Business data from ', h('span', { translate: 'no' }, 'Google Maps'), '.', S.meta.source === 'maps' ? ' Google does not always share the number of reviews. Where it is missing, open the business on the map to see it.' : '']));
}
const phoneLink = i => i.phone ? h('a', { href: `tel:${i.phone.replace(/[^\d+]/g, '')}` }, i.phoneDisplay) : h('span', { class: 'muted' }, 'Not listed');
const siteCell = i => i.website.kind === 'site' ? extLink(i.website.url, i.website.label, 'site')
  : i.website.kind === 'profile' ? extLink(i.website.url, i.website.label, 'tag profile') : h('span', { class: 'tag none' }, i.website.label);
function row(i, hasReviews) {
  return h('tr', {},
    h('td', {}, h('button', { type: 'button', class: 'name', onclick: () => openDetail(i.key, i) }, i.name),
      h('div', { class: 'sub' }, [i.category, i.closed === 'temporary' && 'Temporarily closed'].filter(Boolean).join(' · '))),
    h('td', { class: 'nowrap' }, phoneLink(i)), h('td', {}, tracker(i.key, i, renderResults)),
    h('td', { class: 'num' }, i.rating?.toFixed(1) ?? '–'), hasReviews && h('td', { class: 'num' }, num(i.reviews)),
    h('td', {}, siteCell(i)), h('td', { class: 'addr' }, i.address ?? '–'),
    h('td', { class: 'num', title: i.reasons.map(r => `${r.why}: +${r.points}`).join('\n') }, h('b', {}, i.score)));
}

/* ---------- Past searches ---------- */
async function loadRecent() {
  try { S.recent = (await api('/api/state')).searches; } catch { return; }
  drawRecent();
}
function drawRecent(current) {
  $('recentWrap').hidden = !S.recent.length;
  $('recent').replaceChildren(h('option', { value: '', disabled: true, selected: !current }, 'Open a past search'),
    ...S.recent.map(s => h('option', { value: s.id, selected: s.id === current }, `${s.meta.niche}, ${s.form.location}${s.form.radius ? ` (${s.form.radius} km)` : ''}: ${num(s.count)} found, ${day(s.savedAt)}`)));
}
async function openSearch(id) {
  try {
    const { search } = await api('/api/searches/open', { id });
    if (S.abort) { const running = S.abort; S.abort = null; running.abort(); $('go').textContent = 'Search'; }
    $('source').value = search.form.source; syncForm();
    for (const k of ['niche', 'custom', 'location', 'radius', 'depth']) $(k).value = search.form[k] ?? '';
    syncForm();
    S.items = search.items; S.meta = search.meta; S.site = 'none';
    finish(STOPPED[search.meta.stopped]);
    drawRecent(id);
  } catch (e) { setStatus(e.message, true); }
}

/* ---------- Leads ---------- */
async function save(key, changes, item) {
  const first = !S.saved.has(key);
  const { lead } = await api('/api/leads', { key, ...changes, ...(first && { niche: S.meta.niche, area: S.meta.name }), ...(first && item && item.source !== 'google' && { snapshot: item }) });
  S.saved.set(key, lead);
  if (item) S.live.set(key, item);
  countSaved();
  return lead;
}
function countSaved() {
  const due = [...S.saved.values()].filter(isDue).length;
  $('savedCount').textContent = S.saved.size ? `${S.saved.size}${due ? ` (${due} due)` : ''}` : '';
}

/** Choose the call result right in a list. It is saved at once. */
function tracker(key, item, redraw) {
  const lead = S.saved.get(key), name = item?.name ?? 'this business';
  const store = async (el, changes) => {
    el.disabled = true;
    try { await save(key, changes, item); } catch (err) { alert(`Not saved: ${err.message}`); }
    redraw();
    document.querySelector(`[data-track="${CSS.escape(key)}"]`)?.focus();
  };
  const pick = h('select', { 'data-track': key, 'aria-label': `Call result for ${name}`, class: `st ${lead?.status ?? 'new'}`,
    onchange: e => store(e.target, { log: { outcome: e.target.value, quick: true }, followUp: nextDate(e.target.value) }) },
    !lead && h('option', { value: '', selected: true, disabled: true }, 'Not contacted'),
    Object.entries(STATUS).map(([v, l]) => h('option', { value: v, selected: v === lead?.status }, v === 'new' ? (lead ? 'Not contacted (saved)' : 'Save to call') : l)));
  const open = lead && !CLOSED.includes(lead.status) && lead.status !== 'new';
  return h('div', { class: 'track' }, pick,
    (open || lead?.followUp) && h('label', { class: isDue(lead) ? 'sub due' : 'sub' }, isDue(lead) ? 'Due ' : 'Next ',
      h('input', { type: 'date', value: lead.followUp, 'aria-label': `Follow-up date for ${name}`, onchange: e => store(e.target, { followUp: e.target.value }) })),
    lead && item && h('button', { type: 'button', class: 'link sub', onclick: () => openDetail(key, item, true) }, lastReply(lead) ? `“${lastReply(lead).slice(0, 60)}”` : 'Add reply'));
}

function message(i) {
  const values = { name: i.name, rating_line: i.rating ? ` (${i.rating}★${i.reviews ? `, ${num(i.reviews)} reviews` : ''})` : '', category: i.category ?? '', my_name: S.settings.myName };
  return S.settings.template.replace(/\{(name|rating_line|category|my_name)\}/g, (_, k) => values[k]).trim();
}

function openDetail(key, i, toLog) {
  const lead = S.saved.get(key) ?? { status: 'new', notes: '', followUp: '', contactName: '', contactPhone: '' };
  const f = {
    contactName: h('input', { value: lead.contactName, maxlength: 120 }),
    contactPhone: h('input', { value: lead.contactPhone, maxlength: 40, inputmode: 'tel' }), notes: h('textarea', { rows: 3, maxlength: 4000 }, lead.notes),
  };
  const outcome = h('select', { required: true, onchange: () => { when.value = nextDate(outcome.value); when.disabled = CLOSED.includes(outcome.value); } },
    h('option', { value: '', selected: true, disabled: true }, 'Choose what happened'), Object.entries(STATUS).filter(([v]) => v !== 'new').map(([v, l]) => h('option', { value: v }, l)));
  const when = h('input', { type: 'date', value: lead.followUp });
  const reply = h('textarea', { rows: 3, maxlength: 1000, placeholder: 'e.g. Owner is away, call after 5 pm' });
  const logOut = h('span', { role: 'status' });
  const history = [...(lead.log ?? [])].reverse();
  // A result just picked in the list: only the reply is missing.
  if (history[0]?.quick) outcome.value = history[0].outcome;
  const track = [h('h3', { id: 'logHead' }, 'Log a call or message'),
    h('form', { onsubmit: async e => {
      e.preventDefault();
      try { await save(key, { log: { outcome: outcome.value, note: reply.value }, followUp: when.value }, i); refresh(); openDetail(key, i, true); }
      catch (err) { logOut.textContent = `Not saved: ${err.message}`; }
    } },
      h('div', { class: 'two' }, h('label', {}, 'What happened', outcome), h('label', {}, 'Follow up on', when)),
      h('label', {}, 'What they said', reply),
      h('div', { class: 'actions' }, h('button', { class: 'primary' }, 'Save to history'), logOut)),
    h('h3', {}, 'History'),
    lead.followUp && h('p', { class: isDue(lead) ? 'due' : '' }, `Follow up on ${day(lead.followUp)}`),
    history.length ? h('ol', { class: 'log' }, history.map(x => h('li', {}, h('b', {}, STATUS[x.outcome]),
      h('span', { class: 'sub' }, ` ${new Date(x.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`), x.note && h('div', {}, x.note))))
      : h('p', { class: 'muted' }, 'Nothing yet.')];
  const msg = h('textarea', { rows: 9, 'aria-label': 'Message' }, message(i));
  const out = h('span', { role: 'status' });
  const copy = h('button', { type: 'button', onclick: async () => { await navigator.clipboard.writeText(msg.value); copy.textContent = 'Copied'; } }, 'Copy message');
  const refresh = () => { renderResults(); if (!$('view-saved').hidden) renderSaved(); };
  $('detailBody').replaceChildren(...[
    h('div', { class: 'dhead' }, h('div', {}, h('h2', { id: 'dName' }, i.name), h('span', { class: 'muted' }, i.category ?? '')), h('button', { type: 'button', onclick: () => $('detail').close() }, 'Close')),
    h('div', { class: 'actions' }, i.phone && h('a', { class: 'button', href: `tel:${i.phone.replace(/[^\d+]/g, '')}` }, 'Call'), extLink(i.mapsUrl, 'Open map', 'button')),
    h('dl', {},
      h('dt', {}, 'Phone'), h('dd', {}, phoneLink(i)),
      h('dt', {}, 'Rating'), h('dd', {}, i.rating ? `${i.rating.toFixed(1)}${i.reviews ? ` from ${num(i.reviews)} reviews` : ''}` : 'No rating'),
      h('dt', {}, 'Website'), h('dd', {}, siteCell(i)),
      h('dt', {}, 'Address'), h('dd', {}, i.address ?? 'Not listed'),
      h('dt', {}, 'Hours'), h('dd', {}, i.hours ? h('ul', { class: 'hours' }, i.hours.map(x => h('li', {}, x))) : 'Not listed'),
      h('dt', {}, 'Score'), h('dd', {}, h('b', {}, i.score), h('ul', { class: 'hours sub' }, i.reasons.map(r => h('li', {}, `+${r.points}  ${r.why}`))))),
    ...track,
    h('h3', {}, 'Message'),
    i.website.kind === 'site' && h('p', { class: 'tag profile' }, 'This business has a website. Edit the message first.'),
    msg,
    h('div', { class: 'actions' }, copy, i.whatsapp
      ? h('button', { type: 'button', onclick: () => window.open(`https://wa.me/${i.whatsapp}?text=${encodeURIComponent(msg.value)}`, '_blank', 'noopener') }, 'Open in WhatsApp')
      : h('span', { class: 'muted' }, i.phone ? 'This looks like a landline, so call instead.' : 'No phone number to message.')),
    h('h3', {}, 'Contact person and notes'),
    h('form', { onsubmit: async e => {
      e.preventDefault();
      try { await save(key, Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value])), i); out.textContent = 'Saved'; refresh(); }
      catch (err) { out.textContent = err.message; }
    } },
      h('div', { class: 'two' }, h('label', {}, 'Contact name', f.contactName), h('label', {}, 'Contact number', f.contactPhone)),
      h('label', {}, 'Notes', f.notes),
      h('div', { class: 'actions' }, h('button', { class: 'primary' }, 'Save details'), S.saved.has(key) && h('button', { type: 'button', onclick: async () => {
        if (!confirm(`Remove ${i.name} from your leads? Its call history and notes will be deleted.`)) return;
        try { await api('/api/leads/remove', { key }); } catch (err) { out.textContent = err.message; return; }
        S.saved.delete(key); countSaved(); refresh(); $('detail').close();
      } }, 'Remove'), out))].filter(Boolean));
  if (!$('detail').open) $('detail').showModal();
  $('detail').scrollTop = 0;
  if (toLog) { $('logHead').scrollIntoView(); if (history[0]?.quick) reply.focus(); }
}

async function loadLive(key) {
  if (S.live.has(key)) return S.live.get(key);
  const { item, usage } = await api('/api/details', { key });
  showUsage(usage);
  item.key = key;
  S.live.set(key, item);
  return item;
}
function renderSaved() {
  const all = [...S.saved.values()];
  segment($('statusFilter'), [['all', 'All', all.length], ['due', 'Due now', all.filter(isDue).length], ...Object.entries(STATUS).map(([k, l]) => [k, l, all.filter(x => x.status === k).length])], S.status, k => { S.status = k; renderSaved(); });
  const list = all.filter(l => S.status === 'all' || (S.status === 'due' ? isDue(l) : l.status === S.status))
    .sort((a, b) => (a.followUp || '9999').localeCompare(b.followUp || '9999') || b.savedAt.localeCompare(a.savedAt));
  if (!list.length) return $('savedList').replaceChildren(h('p', { class: 'muted pad' }, all.length ? S.status === 'due' ? 'No follow-ups due today.' : 'No leads with this status.' : 'No leads yet. Search for businesses, then choose a call result next to each one you contact.'));
  // Google leads are loaded live, so only a screenful is fetched at a time.
  const cards = list.map(l => ({ l, el: h('div', { class: 'lead' }) }));
  const draw = ({ l, el }, item, error) => el.replaceChildren(
    h('div', {}, item ? h('button', { type: 'button', class: 'name', onclick: () => openDetail(l.key, item) }, item.name) : h('span', { class: 'muted' }, error ?? 'Not loaded'),
      h('div', { class: 'sub' }, [l.niche, l.area?.split(',')[0]].filter(Boolean).join(' in ')), l.notes && h('div', { class: 'sub' }, l.notes.slice(0, 140))),
    h('div', {}, item ? phoneLink(item) : '', l.contactName && h('div', { class: 'sub' }, `${l.contactName} ${l.contactPhone}`)),
    h('div', { class: 'sub' }, l.log?.length ? `Contacted ${l.log.length === 1 ? 'once' : `${l.log.length} times`}, last on ${day(l.log.at(-1).at)}` : ''),
    tracker(l.key, item, renderSaved));
  cards.forEach(c => draw(c, S.live.get(c.l.key) ?? c.l.snapshot));
  const more = h('button', { type: 'button' });
  const loadNext = async () => {
    more.disabled = true;
    const next = cards.filter(c => !S.live.has(c.l.key) && !c.l.snapshot && !c.failed).slice(0, 20);
    await Promise.all(next.map(async c => { try { draw(c, await loadLive(c.l.key)); } catch (e) { c.failed = true; draw(c, null, e.message); } }));
    const left = cards.filter(c => !S.live.has(c.l.key) && !c.l.snapshot && !c.failed).length;
    more.disabled = false; more.hidden = !left; more.textContent = `Load details for ${Math.min(20, left)} more`;
  };
  more.onclick = loadNext;
  $('savedList').replaceChildren(...cards.map(c => c.el), more);
  loadNext();
}

/* ---------- Settings ---------- */
function fillSettings() {
  const s = S.settings;
  $('keyState').textContent = s.hasKey ? 'A key is saved. Paste a new one to replace it.' : 'No key saved yet.';
  $('removeKey').hidden = !s.hasKey;
  $('apiKey').value = ''; $('monthlyLimit').value = s.monthlyLimit; $('myName').value = s.myName; $('template').value = s.template;
}
async function saveSettings(body) {
  try {
    const hadKey = S.settings.hasKey;
    const r = await api('/api/settings', body);
    S.settings = r.settings; showUsage(r.usage); fillSettings();
    if (hadKey && !S.settings.hasKey) $('source').value = 'maps';
    syncForm(); $('settingsMsg').textContent = 'Saved';
  } catch (e) { $('settingsMsg').textContent = e.message; }
}

/* ---------- Start ---------- */
document.querySelectorAll('[data-view]').forEach(b => b.onclick = () => show(b.dataset.view));
$('searchForm').onsubmit = e => { e.preventDefault(); S.abort ? S.abort.abort() : runSearch(); };
$('niche').onchange = $('source').onchange = syncForm;
for (const id of ['fPhone', 'fCalled', 'fRating', 'fReviews', 'fText']) $(id).oninput = renderResults;
$('recent').onchange = e => openSearch(e.target.value);
$('settingsForm').onsubmit = e => { e.preventDefault(); saveSettings({ apiKey: $('apiKey').value, monthlyLimit: Number($('monthlyLimit').value), myName: $('myName').value, template: $('template').value }); };
$('removeKey').onclick = () => confirm('Remove the saved Google key?') && saveSettings({ removeKey: true });
$('resetTemplate').onclick = () => { $('template').value = S.settings.defaultTemplate; };

const st = await api('/api/state');
S.settings = st.settings; S.saved = new Map(st.leads.map(l => [l.key, l]));
$('niche').append(h('option', { value: '', disabled: true, selected: true }, 'Choose a niche'),
  ...st.niches.map(g => h('optgroup', { label: g.group }, g.items.map(i => h('option', { value: i.id, 'data-osm': i.osm ? 'yes' : 'no' }, i.label)))),
  h('option', { value: 'custom', 'data-osm': 'no' }, 'Something else…'));
showUsage(st.usage); countSaved(); syncForm();
S.recent = st.searches; drawRecent();
if (S.recent.length) await openSearch(S.recent[0].id);
