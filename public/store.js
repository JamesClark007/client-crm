// The data layer. The UI (app.js) only talks to a "store" and never knows which kind it has:
//
//   ApiStore   – sends JSON over HTTP to the Node.js server, which saves to SQLite.
//   LocalStore – demo mode for static hosting (GitHub Pages): keeps data in this browser's localStorage.
//
// createStore() picks ApiStore when a server answers /api/health, otherwise LocalStore.

import { validateContact, validateActivity, validId } from "./validate.js";
import { sampleData } from "./sample-data.js";

export class StoreError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status; // HTTP-style status; 0 means the server couldn't be reached
  }
}

const enc = encodeURIComponent;

export class ApiStore {
  constructor(base = ".") {
    this.mode = "server";
    this.base = base.replace(/\/+$/, "");
  }

  async request(method, path, body) {
    let res;
    try {
      res = await fetch(this.base + path, {
        method,
        headers: body === undefined ? {} : { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: "no-store",
      });
    } catch {
      throw new StoreError(0, "Couldn’t reach the server.");
    }
    if (res.status === 204) return null;
    let data = null;
    try { data = await res.json(); } catch { /* empty or non-JSON body */ }
    if (!res.ok) throw new StoreError(res.status, data?.error || `Request failed (${res.status}).`);
    return data;
  }

  listContacts() { return this.request("GET", "/api/contacts"); }
  createContact(data) { return this.request("POST", "/api/contacts", data); }
  updateContact(id, data) { return this.request("PATCH", `/api/contacts/${enc(id)}`, data); }
  deleteContact(id) { return this.request("DELETE", `/api/contacts/${enc(id)}`); }
  listActivities(contactId) { return this.request("GET", `/api/contacts/${enc(contactId)}/activities`); }
  addActivity(contactId, data) { return this.request("POST", `/api/contacts/${enc(contactId)}/activities`, data); }
  deleteActivity(id) { return this.request("DELETE", `/api/activities/${enc(id)}`); }
  clearSamples() { return this.request("DELETE", "/api/samples"); }

  /** Put back a deleted contact (same id) and its activity: used by Undo. */
  async restore(contact, activities) {
    await this.createContact(contact);
    for (const a of activities) await this.addActivity(contact.id, { kind: a.kind, text: a.text, at: a.at });
  }
}

const KEY = "client-crm-demo-v1";
const newId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
const clone = (v) => JSON.parse(JSON.stringify(v));

export class LocalStore {
  constructor(storage = globalThis.localStorage) {
    this.mode = "demo";
    this.storage = storage;
    this.state = null;
  }

  read() {
    if (this.state) return this.state;
    let saved = null;
    try { saved = JSON.parse(this.storage.getItem(KEY)); } catch { /* storage blocked or corrupt */ }
    if (saved && Array.isArray(saved.contacts) && Array.isArray(saved.activities)) {
      this.state = saved;
    } else {
      this.state = sampleData(Date.now());
      this.write();
    }
    return this.state;
  }

  write() {
    try { this.storage.setItem(KEY, JSON.stringify(this.state)); } catch { /* private mode: keep it in memory */ }
  }

  contact(id) {
    const c = this.read().contacts.find((x) => x.id === id);
    if (!c) throw new StoreError(404, "Contact not found.");
    return c;
  }

  async listContacts() { return clone(this.read().contacts); }

  async createContact(input) {
    const { value, error } = validateContact(input);
    if (error) throw new StoreError(400, error);
    const s = this.read();
    const now = Date.now();
    const id = validId(input.id) && !s.contacts.some((c) => c.id === input.id) ? input.id : newId();
    const c = { id, company: "", email: "", phone: "", stage: "Lead", value: 0, notes: "", sample: false, ...value, createdAt: now, updatedAt: now, lastActivityAt: null };
    s.contacts.push(c);
    this.write();
    return clone(c);
  }

  async updateContact(id, input) {
    const c = this.contact(id);
    const { value, error } = validateContact(input, { partial: true });
    if (error) throw new StoreError(400, error);
    Object.assign(c, value, { updatedAt: Date.now() });
    this.write();
    return clone(c);
  }

  async deleteContact(id) {
    const s = this.read();
    s.contacts = s.contacts.filter((c) => c.id !== id);
    s.activities = s.activities.filter((a) => a.contactId !== id);
    this.write();
    return null;
  }

  async listActivities(contactId) {
    this.contact(contactId);
    return clone(this.read().activities.filter((a) => a.contactId === contactId).sort((a, b) => b.at - a.at));
  }

  async addActivity(contactId, input) {
    const c = this.contact(contactId);
    const { value, error } = validateActivity(input);
    if (error) throw new StoreError(400, error);
    const a = { id: newId(), contactId, kind: value.kind, text: value.text, at: value.at ?? Date.now() };
    this.read().activities.push(a);
    c.lastActivityAt = Math.max(c.lastActivityAt || 0, a.at);
    this.write();
    return clone(a);
  }

  async deleteActivity(id) {
    const s = this.read();
    s.activities = s.activities.filter((a) => a.id !== id);
    this.write();
    return null;
  }

  async clearSamples() {
    const s = this.read();
    const ids = new Set(s.contacts.filter((c) => c.sample).map((c) => c.id));
    s.contacts = s.contacts.filter((c) => !ids.has(c.id));
    s.activities = s.activities.filter((a) => !ids.has(a.contactId));
    this.write();
    return { removed: ids.size };
  }

  async restore(contact, activities) {
    await this.createContact(contact);
    for (const a of activities) await this.addActivity(contact.id, { kind: a.kind, text: a.text, at: a.at });
  }

  /** Demo only: wipe this browser's data and load the samples again. */
  async reset() {
    this.state = sampleData(Date.now());
    this.write();
  }
}

/**
 * Pick the store. Order:
 *   1. window.CRM_API_URL from config.js (a server on another address, e.g. a Render deploy)
 *   2. a server on this same address (npm start)
 *   3. demo mode in the browser
 */
export async function createStore() {
  const configured = typeof window !== "undefined" ? window.CRM_API_URL : "";
  if (configured) return new ApiStore(configured);
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 2500);
    const res = await fetch("./api/health", { signal: ctl.signal, cache: "no-store" });
    clearTimeout(timer);
    if (res.ok) {
      const body = await res.json();
      if (body && body.ok === true) return new ApiStore(".");
    }
  } catch { /* no server here */ }
  return new LocalStore();
}
