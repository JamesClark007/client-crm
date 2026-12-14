// End-to-end tests for the REST API: start the real server on a free port with an in-memory
// SQLite database, then call it over HTTP like the browser does.  Run with: npm test

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "../server.js";

let server;
let base;

before(async () => {
  server = await startServer({ port: 0, host: "127.0.0.1", dbFile: ":memory:", log: false });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.closeAllConnections();
  return new Promise((resolve) => server.close(resolve));
});

async function call(method, path, body) {
  const res = await fetch(base + path, {
    method,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { status: res.status, body: json, headers: res.headers };
}

test("health check reports a SQLite server", async () => {
  const r = await call("GET", "/api/health");
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { ok: true, mode: "server", database: "sqlite" });
});

test("a new database starts with the 7 sample contacts", async () => {
  const r = await call("GET", "/api/contacts");
  assert.equal(r.status, 200);
  assert.equal(r.body.length, 7);
  assert.ok(r.body.every((c) => c.sample === true));
});

test("create, read, update and delete a contact", async () => {
  const created = await call("POST", "/api/contacts", { name: "  Dana Lee ", company: "Lee Bakery", email: "dana@leebakery.example", stage: "Qualified", value: 2500 });
  assert.equal(created.status, 201);
  assert.equal(created.body.name, "Dana Lee"); // trimmed
  assert.equal(created.body.stage, "Qualified");
  assert.equal(created.body.sample, false);
  const id = created.body.id;

  const read = await call("GET", `/api/contacts/${id}`);
  assert.equal(read.status, 200);
  assert.equal(read.body.company, "Lee Bakery");

  const updated = await call("PATCH", `/api/contacts/${id}`, { stage: "Won", value: 3000 });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.stage, "Won");
  assert.equal(updated.body.value, 3000);
  assert.equal(updated.body.name, "Dana Lee"); // untouched fields stay
  assert.ok(updated.body.updatedAt >= created.body.updatedAt);

  assert.equal((await call("DELETE", `/api/contacts/${id}`)).status, 204);
  assert.equal((await call("GET", `/api/contacts/${id}`)).status, 404);
});

test("bad input is rejected with a clear message", async () => {
  const cases = [
    [{ company: "No name" }, /name is required/],
    [{ name: "X", stage: "Maybe" }, /stage must be one of/],
    [{ name: "X", email: "not-an-email" }, /email/],
    [{ name: "X", value: -5 }, /value/],
    [{ name: "X", id: "../etc" }, /id may only use/],
  ];
  for (const [body, message] of cases) {
    const r = await call("POST", "/api/contacts", body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.match(r.body.error, message);
  }
  const notJson = await fetch(`${base}/api/contacts`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{oops" });
  assert.equal(notJson.status, 400);
  const wrongType = await fetch(`${base}/api/contacts`, { method: "POST", body: "name=X" });
  assert.equal(wrongType.status, 415);
});

test("logging activity updates the contact's last touch", async () => {
  const { body: c } = await call("POST", "/api/contacts", { name: "Rae Kim" });
  const a = await call("POST", `/api/contacts/${c.id}/activities`, { kind: "Call", text: "Intro call" });
  assert.equal(a.status, 201);
  assert.equal(a.body.kind, "Call");

  const list = await call("GET", `/api/contacts/${c.id}/activities`);
  assert.equal(list.body.length, 1);
  const after = await call("GET", `/api/contacts/${c.id}`);
  assert.equal(after.body.lastActivityAt, a.body.at);

  const bad = await call("POST", `/api/contacts/${c.id}/activities`, { kind: "Fax", text: "?" });
  assert.equal(bad.status, 400);
  assert.equal((await call("POST", "/api/contacts/missing/activities", { kind: "Note", text: "x" })).status, 404);

  assert.equal((await call("DELETE", `/api/activities/${a.body.id}`)).status, 204);
  assert.equal((await call("GET", `/api/contacts/${c.id}/activities`)).body.length, 0);
});

test("deleting a contact deletes its activity, and undo can restore the same id", async () => {
  const { body: c } = await call("POST", "/api/contacts", { name: "Tom Ford" });
  await call("POST", `/api/contacts/${c.id}/activities`, { kind: "Note", text: "Old note" });
  await call("DELETE", `/api/contacts/${c.id}`);

  const restored = await call("POST", "/api/contacts", { id: c.id, name: "Tom Ford" });
  assert.equal(restored.status, 201);
  assert.equal(restored.body.id, c.id);
  assert.equal((await call("GET", `/api/contacts/${c.id}/activities`)).body.length, 0); // cascade removed it

  const dupe = await call("POST", "/api/contacts", { id: c.id, name: "Copy" });
  assert.equal(dupe.status, 409);
});

test("removing samples leaves the user's own contacts", async () => {
  const r = await call("DELETE", "/api/samples");
  assert.equal(r.status, 200);
  assert.equal(r.body.removed, 7);
  const list = (await call("GET", "/api/contacts")).body;
  assert.ok(list.length > 0);
  assert.ok(list.every((c) => c.sample === false));
});

test("serves the web page with security headers", async () => {
  const r = await fetch(`${base}/`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type"), /text\/html/);
  assert.match(r.headers.get("content-security-policy"), /default-src 'self'/);
  assert.match(await r.text(), /<title>Client CRM<\/title>/);
  assert.equal((await fetch(`${base}/app.js`)).status, 200);
});

test("files outside public/ can't be read", async () => {
  for (const p of ["/%2e%2e/server.js", "/..%2fserver.js", "/%2e%2e%2fpackage.json"]) {
    const r = await fetch(base + p);
    assert.ok(r.status === 403 || r.status === 404, `${p} returned ${r.status}`);
  }
});

test("unknown routes and methods", async () => {
  assert.equal((await call("GET", "/api/nope")).status, 404);
  assert.equal((await call("PUT", "/api/contacts")).status, 405);
});
