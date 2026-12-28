import fs from 'node:fs';
import path from 'node:path';
import { UserError } from './errors.js';

export const STATUSES = ['new', 'contacted', 'interested', 'follow-up', 'won', 'not-interested'];
export const DEFAULT_TEMPLATE =
`Namaste! {name} ke baare mein online dekha{rating_line}. Aapki apni website nahi mili, isliye yeh message.

Mera kaam local businesses ke liye website aur software banana hai, jisse customers ko aapki services, timing aur contact ek hi jagah mil jaye.

Kya is baare mein 5 minute baat ho sakti hai?

{my_name}`;

const text = (v, max) => String(v ?? '').trim().slice(0, max);

export class Store {
  constructor(file) {
    this.file = file;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const saved = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
    this.db = {
      config: { apiKey: '', monthlyLimit: 1000, myName: '', template: DEFAULT_TEMPLATE, ...saved.config },
      usage: saved.usage ?? {}, leads: saved.leads ?? {},
    };
  }

  save() {
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.db, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }

  get apiKey() { return this.db.config.apiKey || process.env.GOOGLE_MAPS_API_KEY || ''; }

  // The key itself never goes back to the browser.
  settings() {
    const { apiKey, ...rest } = this.db.config;
    return { ...rest, hasKey: Boolean(this.apiKey), defaultTemplate: DEFAULT_TEMPLATE };
  }

  updateSettings(input) {
    const c = this.db.config;
    if (input.removeKey) c.apiKey = '';
    else if (text(input.apiKey, 200)) c.apiKey = text(input.apiKey, 200);
    if ('monthlyLimit' in input) {
      const n = Number(input.monthlyLimit);
      if (!Number.isInteger(n) || n < 0 || n > 100_000) throw new UserError('Monthly limit must be a whole number from 0 to 100,000.');
      c.monthlyLimit = n;
    }
    if ('myName' in input) c.myName = text(input.myName, 80);
    if ('template' in input) c.template = text(input.template, 2000) || DEFAULT_TEMPLATE;
    this.save();
  }

  // Google resets free usage at the start of the month, Pacific time.
  month() {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit' })
      .format(new Date()).slice(0, 7);
  }
  usage() {
    const u = this.db.usage[this.month()] ?? {};
    return { search: u.search ?? 0, details: u.details ?? 0, limit: this.db.config.monthlyLimit };
  }
  spend(kind) {
    const u = this.usage();
    if (u[kind] >= u.limit) return false;
    this.db.usage[this.month()] = { search: u.search, details: u.details, [kind]: u[kind] + 1 };
    this.save();
    return true;
  }

  leads() { return Object.values(this.db.leads); }

  saveLead(key, input) {
    if (!/^(g:[\w-]{5,300}|m:[\w-]{5,300}|o:(node|way|relation)\/\d+)$/.test(key ?? '')) throw new UserError('Unknown business.');
    const now = new Date().toISOString();
    const old = this.db.leads[key] ?? { key, status: 'new', notes: '', followUp: '', contactName: '', contactPhone: '', niche: '', area: '', savedAt: now };
    const next = { ...old, updatedAt: now };
    if ('status' in input) {
      if (!STATUSES.includes(input.status)) throw new UserError('Unknown status.');
      next.status = input.status;
    }
    if ('followUp' in input) {
      if (input.followUp && !/^\d{4}-\d{2}-\d{2}$/.test(input.followUp)) throw new UserError('Follow-up must be a date.');
      next.followUp = input.followUp || '';
    }
    for (const [f, max] of [['notes', 4000], ['contactName', 120], ['contactPhone', 40], ['niche', 80], ['area', 200]])
      if (f in input) next[f] = text(input[f], max);
    // The Places API allows keeping only the place ID, so those details are fetched live. Other sources keep a copy.
    if (!key.startsWith('g:') && input.snapshot?.key === key) next.snapshot = input.snapshot;
    this.db.leads[key] = next;
    this.save();
    return next;
  }

  removeLead(key) { delete this.db.leads[key]; this.save(); }
}
