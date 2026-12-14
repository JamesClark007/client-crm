// Client CRM server: a REST API over a SQLite database, plus the files in public/.
// No dependencies: it uses Node.js's built-in http and sqlite modules (Node 22.13 or newer).
//
//   npm start                       -> http://localhost:3000
//   PORT=8080 DB_PATH=./my.db npm start

import http from "node:http";
import { readFile } from "node:fs/promises";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { validateContact, validateActivity, validId } from "./public/validate.js";
import { sampleData } from "./public/sample-data.js";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, "public");
const SCHEMA_FILE = path.join(ROOT, "db", "schema.sql");
const MAX_BODY_BYTES = 100 * 1024;

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

// API field name -> database column (the only columns an update may touch)
const COLUMNS = { name: "name", company: "company", email: "email", phone: "phone", stage: "stage", value: "value", notes: "notes", sample: "sample" };

const toContact = (r) => ({
  id: r.id, name: r.name, company: r.company, email: r.email, phone: r.phone, stage: r.stage,
  value: r.value, notes: r.notes, sample: Boolean(r.sample),
  createdAt: r.created_at, updatedAt: r.updated_at, lastActivityAt: r.last_activity_at ?? null,
});
const toActivity = (r) => ({ id: r.id, contactId: r.contact_id, kind: r.kind, text: r.text, at: r.at });

/* ---------- database ---------- */

export async function openDatabase(file, { seed = true } = {}) {
  if (file !== ":memory:") mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA foreign_keys = ON;");
  if (file !== ":memory:") db.exec("PRAGMA journal_mode = WAL;");
  db.exec(await readFile(SCHEMA_FILE, "utf8"));
  if (seed) seedOnce(db);
  return db;
}

/** Load the sample contacts into a brand-new database, once. Deleting them later won't bring them back. */
function seedOnce(db) {
  const seeded = db.prepare("SELECT value FROM meta WHERE key = 'seeded'").get();
  const count = db.prepare("SELECT COUNT(*) AS n FROM contacts").get().n;
  if (seeded || count > 0) return;
  const { contacts, activities } = sampleData(Date.now());
  const addContact = db.prepare(`INSERT INTO contacts
    (id, name, company, email, phone, stage, value, notes, sample, created_at, updated_at, last_activity_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`);
  const addActivity = db.prepare("INSERT INTO activities (id, contact_id, kind, text, at) VALUES (?, ?, ?, ?, ?)");
  db.exec("BEGIN");
  try {
    for (const c of contacts) addContact.run(c.id, c.name, c.company, c.email, c.phone, c.stage, c.value, c.notes, c.createdAt, c.updatedAt, c.lastActivityAt ?? null);
    for (const a of activities) addActivity.run(a.id, a.contactId, a.kind, a.text, a.at);
    db.prepare("INSERT INTO meta (key, value) VALUES ('seeded', ?)").run(String(Date.now()));
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

/* ---------- API ---------- */

function createApi(db) {
  const sql = {
    list: db.prepare("SELECT * FROM contacts ORDER BY updated_at DESC"),
    get: db.prepare("SELECT * FROM contacts WHERE id = ?"),
    insert: db.prepare(`INSERT INTO contacts (id, name, company, email, phone, stage, value, notes, sample, created_at, updated_at)
      VALUES ($id, $name, $company, $email, $phone, $stage, $value, $notes, $sample, $now, $now)`),
    remove: db.prepare("DELETE FROM contacts WHERE id = ?"),
    activities: db.prepare("SELECT * FROM activities WHERE contact_id = ? ORDER BY at DESC LIMIT 500"),
    activity: db.prepare("SELECT * FROM activities WHERE id = ?"),
    addActivity: db.prepare("INSERT INTO activities (id, contact_id, kind, text, at) VALUES (?, ?, ?, ?, ?)"),
    touch: db.prepare("UPDATE contacts SET last_activity_at = MAX(COALESCE(last_activity_at, 0), ?) WHERE id = ?"),
    removeActivity: db.prepare("DELETE FROM activities WHERE id = ?"),
    removeSamples: db.prepare("DELETE FROM contacts WHERE sample = 1"),
  };
  const notFound = (what) => [404, { error: `${what} not found.` }];

  return {
    health: () => [200, { ok: true, mode: "server", database: "sqlite" }],

    listContacts: () => [200, sql.list.all().map(toContact)],

    getContact: (id) => {
      const row = sql.get.get(id);
      return row ? [200, toContact(row)] : notFound("Contact");
    },

    createContact: (_id, body) => {
      const { value, error } = validateContact(body);
      if (error) return [400, { error }];
      let id = randomUUID();
      if (body.id !== undefined) { // a client may choose the id, e.g. to undo a delete
        if (!validId(body.id)) return [400, { error: "id may only use letters, numbers, - and _ (64 at most)." }];
        if (sql.get.get(body.id)) return [409, { error: "A contact with that id already exists." }];
        id = body.id;
      }
      const c = { company: "", email: "", phone: "", stage: "Lead", value: 0, notes: "", sample: false, ...value };
      sql.insert.run({
        id, name: c.name, company: c.company, email: c.email, phone: c.phone, stage: c.stage,
        value: c.value, notes: c.notes, sample: c.sample ? 1 : 0, now: Date.now(),
      });
      return [201, toContact(sql.get.get(id))];
    },

    updateContact: (id, body) => {
      if (!sql.get.get(id)) return notFound("Contact");
      const { value, error } = validateContact(body, { partial: true });
      if (error) return [400, { error }];
      const keys = Object.keys(value).filter((k) => k in COLUMNS);
      const params = { id, now: Date.now() };
      for (const k of keys) params[k] = k === "sample" ? (value[k] ? 1 : 0) : value[k];
      const sets = [...keys.map((k) => `${COLUMNS[k]} = $${k}`), "updated_at = $now"];
      db.prepare(`UPDATE contacts SET ${sets.join(", ")} WHERE id = $id`).run(params);
      return [200, toContact(sql.get.get(id))];
    },

    deleteContact: (id) => { sql.remove.run(id); return [204]; }, // activities go too (ON DELETE CASCADE)

    listActivities: (id) => (sql.get.get(id) ? [200, sql.activities.all(id).map(toActivity)] : notFound("Contact")),

    addActivity: (contactId, body) => {
      if (!sql.get.get(contactId)) return notFound("Contact");
      const { value, error } = validateActivity(body);
      if (error) return [400, { error }];
      const id = randomUUID();
      const at = value.at ?? Date.now();
      sql.addActivity.run(id, contactId, value.kind, value.text, at);
      sql.touch.run(at, contactId);
      return [201, toActivity(sql.activity.get(id))];
    },

    deleteActivity: (id) => { sql.removeActivity.run(id); return [204]; },

    clearSamples: () => [200, { removed: Number(sql.removeSamples.run().changes) }],
  };
}

const ROUTES = [
  ["GET", /^\/api\/health$/, "health"],
  ["GET", /^\/api\/contacts$/, "listContacts"],
  ["POST", /^\/api\/contacts$/, "createContact"],
  ["GET", /^\/api\/contacts\/([^/]+)$/, "getContact"],
  ["PATCH", /^\/api\/contacts\/([^/]+)$/, "updateContact"],
  ["DELETE", /^\/api\/contacts\/([^/]+)$/, "deleteContact"],
  ["GET", /^\/api\/contacts\/([^/]+)\/activities$/, "listActivities"],
  ["POST", /^\/api\/contacts\/([^/]+)\/activities$/, "addActivity"],
  ["DELETE", /^\/api\/activities\/([^/]+)$/, "deleteActivity"],
  ["DELETE", /^\/api\/samples$/, "clearSamples"],
];

/* ---------- HTTP plumbing ---------- */

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function send(res, status, data) {
  if (data === undefined) { res.writeHead(status); res.end(); return; }
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(data));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    if (!String(req.headers["content-type"] || "").includes("application/json")) {
      reject(new HttpError(415, "Send JSON with the header Content-Type: application/json."));
      req.resume();
      return;
    }
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => { size += chunk.length; if (size <= MAX_BODY_BYTES) chunks.push(chunk); });
    req.on("end", () => {
      if (size > MAX_BODY_BYTES) return reject(new HttpError(413, "Request body is too large."));
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "null")); }
      catch { reject(new HttpError(400, "Request body isn't valid JSON.")); }
    });
    req.on("error", reject);
  });
}

async function serveStatic(pathname, req, res) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { return send(res, 400, { error: "Bad path." }); }
  if (rel.endsWith("/")) rel += "index.html";
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return send(res, 403, { error: "Forbidden." });
  let data;
  try { data = await readFile(file); }
  catch (err) {
    if (err.code === "ENOENT" || err.code === "EISDIR") {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("Not found");
    }
    throw err;
  }
  const type = TYPES[path.extname(file).toLowerCase()] || "application/octet-stream";
  const headers = { "Content-Type": type, "Cache-Control": "no-cache" };
  if (type.startsWith("text/html")) headers["Content-Security-Policy"] = CSP;
  res.writeHead(200, headers);
  res.end(req.method === "HEAD" ? undefined : data);
}

export function createHandler(db, { corsOrigin = "" } = {}) {
  const api = createApi(db);
  return async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    const { pathname } = new URL(req.url, "http://localhost");

    if (!pathname.startsWith("/api/")) {
      if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, { error: "Method not allowed." });
      return serveStatic(pathname, req, res);
    }

    if (corsOrigin) { // lets a front end on another address (e.g. GitHub Pages) use this API
      res.setHeader("Access-Control-Allow-Origin", corsOrigin);
      res.setHeader("Vary", "Origin");
      if (req.method === "OPTIONS") {
        res.writeHead(204, {
          "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
          "Access-Control-Max-Age": "600",
        });
        return res.end();
      }
    }

    let route = null;
    let pathKnown = false;
    for (const [method, pattern, name] of ROUTES) {
      const m = pattern.exec(pathname);
      if (!m) continue;
      pathKnown = true;
      if (method === req.method) { route = { name, param: m[1] }; break; }
    }
    if (!route) return send(res, pathKnown ? 405 : 404, { error: pathKnown ? "Method not allowed." : "Not found." });

    let param;
    try { param = route.param === undefined ? undefined : decodeURIComponent(route.param); }
    catch { return send(res, 400, { error: "Bad id." }); }

    let body;
    if (req.method === "POST" || req.method === "PATCH") {
      try { body = await readJson(req); } catch (err) { return send(res, err.status || 400, { error: err.message }); }
    }
    const [status, data] = api[route.name](param, body);
    return send(res, status, data);
  };
}

export async function startServer({ port = 3000, host, dbFile = path.join(ROOT, "data", "crm.db"), seed = true, corsOrigin = "", log = true } = {}) {
  const db = await openDatabase(dbFile, { seed });
  const handle = createHandler(db, { corsOrigin });
  const server = http.createServer((req, res) => {
    if (log && req.url.startsWith("/api/")) res.on("finish", () => console.log(`${req.method} ${req.url} -> ${res.statusCode}`));
    handle(req, res).catch((err) => {
      console.error(err);
      if (!res.headersSent) send(res, 500, { error: "Something went wrong on the server." });
      else res.end();
    });
  });
  server.on("close", () => db.close());
  await new Promise((resolve) => server.listen(port, host, resolve));
  return server;
}

// Run directly (npm start) rather than imported by the tests.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = await startServer({
    port: Number(process.env.PORT) || 3000,
    dbFile: process.env.DB_PATH || undefined,
    seed: process.env.SEED !== "false",
    corsOrigin: process.env.CORS_ORIGIN || "",
  });
  console.log(`Client CRM is running at http://localhost:${server.address().port}`);
}
