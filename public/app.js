// Client CRM user interface. Renders the pipeline, contact list, edit panel and activity log,
// and sends every change to the store (the Node.js server's database, or the browser demo store).

import { createStore } from "./store.js";
import { STAGES } from "./validate.js";

const OPEN_STAGES = ["Lead", "Qualified", "Proposal"];
const FIELDS = ["name", "company", "email", "phone", "stage", "value", "notes"];
const POLL_MS = 15000; // server mode: re-read the list so other people's changes show up

const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);
const F = $("#form");
const AF = $("#actForm");
const main = $("main");
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
// Everything from the database is treated as text, never as HTML.
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

let store = null;
let contacts = new Map();
let loaded = false;
let failed = false;
let filter = null;
let sort = { k: "touch", d: -1 };
let sel = null;          // selected contact id, "new", or null
let dirty = false;       // unsaved edits in the form
let acts = [];
let actsFor = null;
let pending = 0;
let toastTimer = 0;
let armed = 0;
let refreshing = null;

/* ---------- helpers ---------- */
const idleText = () => (store?.mode === "server" ? "Connected to database" : "Saved in this browser");
function setSync(state, text) { $("#sync").dataset.s = state; $("#syncT").textContent = text; }
function fErr(msg) { $("#fErr").textContent = msg; }
const withTouch = (c) => ({ ...c, touch: Math.max(+c.lastActivityAt || 0, +c.updatedAt || 0) });

function ago(ms) {
  if (!ms) return "—";
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d}d ago`;
  return new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
const when = (ms) => (ms ? new Date(ms).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");

function toast(msg, action, onAction) {
  const t = $("#toast");
  t.replaceChildren();
  const span = document.createElement("span");
  span.textContent = msg;
  t.append(span);
  if (action) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = action;
    b.onclick = () => { t.hidden = true; onAction(); };
    t.append(b);
  }
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, action ? 8000 : 3000);
}

/** Run one write against the store and show "Saving…" while it is in flight. */
async function run(fn) {
  pending++;
  setSync("busy", "Saving…");
  try { return await fn(); }
  finally { pending--; if (!pending) setSync("live", idleText()); }
}

function fail(err) {
  const status = err?.status;
  setSync("err", status === 0 ? "Can’t reach server" : "Not saved");
  if (status === 0) toast("Couldn’t reach the server. Your change wasn’t saved.");
  else if (status === 404) { toast("That item no longer exists. The list has been refreshed."); refresh(); }
  else if (status >= 400 && status < 500) toast(err.message);
  else toast("Something went wrong. Your change wasn’t saved.");
}

/* ---------- loading ---------- */
function refresh() {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    try {
      const list = await store.listContacts();
      contacts = new Map(list.map((c) => [c.id, withTouch(c)]));
      loaded = true;
      failed = false;
      if (!pending) setSync("live", idleText());
    } catch {
      failed = !loaded;
      setSync("err", "Can’t reach server");
    } finally {
      refreshing = null;
    }
    render();
    syncPanel();
  })();
  return refreshing;
}

/* ---------- list + pipeline ---------- */
function visible() {
  const q = $("#q").value.trim().toLowerCase();
  const { k, d } = sort;
  return [...contacts.values()]
    .filter((c) => !filter || c.stage === filter)
    .filter((c) => !q || [c.name, c.company, c.email, c.phone].some((v) => String(v || "").toLowerCase().includes(q)))
    .sort((a, b) => {
      let x = a[k];
      let y = b[k];
      if (k === "stage") { x = STAGES.indexOf(x); y = STAGES.indexOf(y); }
      if (k === "name") return String(x || "").localeCompare(String(y || "")) * d;
      return ((+x || 0) - (+y || 0)) * d;
    });
}

function render() {
  const list = visible();
  const tb = $("#tb");
  const focusedRow = document.activeElement?.closest?.("#tb tr")?.dataset.id;
  tb.innerHTML = list.map((c) => `<tr data-id="${esc(c.id)}" tabindex="0"${sel === c.id ? ' aria-selected="true"' : ""}>
      <td data-l="Name"><b>${esc(c.name || "Untitled")}</b>${c.company ? `<span class="co">${esc(c.company)}</span>` : ""}</td>
      <td data-l="Stage"><span class="pill" data-st="${esc(c.stage)}">${esc(c.stage || "Lead")}</span></td>
      <td data-l="Value" class="r">${+c.value ? esc(money.format(+c.value)) : "—"}</td>
      <td data-l="Last touch" class="m">${esc(ago(c.touch))}</td></tr>`).join("");
  if (focusedRow) [...tb.rows].find((r) => r.dataset.id === focusedRow)?.focus();

  const state = list.length ? "" : contacts.size ? "match" : failed ? "fail" : loaded ? "none" : "load";
  $$("#empty [data-e]").forEach((p) => { p.hidden = p.dataset.e !== state; });
  $("#empty").hidden = !state;
  $("#tbl").hidden = !list.length;
  $("#addFirst").hidden = state !== "none";
  $("#count").textContent = contacts.size ? (list.length === contacts.size ? `${contacts.size} total` : `${list.length} of ${contacts.size}`) : "";
  $("#sampleNote").hidden = ![...contacts.values()].some((c) => c.sample);
  $$("th[data-k]").forEach((th) => th.setAttribute("aria-sort", th.dataset.k === sort.k ? (sort.d > 0 ? "ascending" : "descending") : "none"));
  stats();
}

function stats() {
  const by = Object.fromEntries(STAGES.map((s) => [s, { n: 0, v: 0 }]));
  for (const c of contacts.values()) { const b = by[c.stage] || by.Lead; b.n++; b.v += +c.value || 0; }
  const open = OPEN_STAGES.reduce((a, s) => ({ n: a.n + by[s].n, v: a.v + by[s].v }), { n: 0, v: 0 });
  const closed = by.Won.n + by.Lost.n;
  $("#openV").textContent = money.format(open.v);
  $("#openS").textContent = !loaded
    ? (failed ? "Waiting for the server" : "Loading contacts…")
    : `${open.n} open deal${open.n === 1 ? "" : "s"} · ${money.format(by.Won.v)} won` + (closed ? ` · ${Math.round((by.Won.n / closed) * 100)}% win rate` : "");
  const max = Math.max(1, ...STAGES.map((s) => by[s].v));
  $$(".st").forEach((b) => {
    const x = by[b.dataset.stage];
    b.querySelector("i").style.width = `${((x.v / max) * 100).toFixed(1)}%`;
    b.querySelector(".v").textContent = `${x.n} · ${money.format(x.v)}`;
    b.setAttribute("aria-pressed", String(filter === b.dataset.stage));
  });
  $("#clrF").hidden = !filter;
}

/* ---------- edit panel ---------- */
const current = () => (sel && sel !== "new" ? contacts.get(sel) : null);

function fill(c, all) {
  for (const n of FIELDS) {
    const el = F.elements[n];
    if (!all && el === document.activeElement) continue;
    const v = c ? c[n] : undefined;
    if (n === "value") el.value = +v ? String(+v) : "";
    else if (n === "stage") el.value = STAGES.includes(v) ? v : (c ? "Lead" : filter || "Lead");
    else el.value = String(v || "");
  }
}

function formData() {
  const d = {};
  for (const n of FIELDS) d[n] = F.elements[n].value.trim();
  d.value = Math.max(0, Math.round(Number(d.value) || 0));
  if (!STAGES.includes(d.stage)) d.stage = "Lead";
  return d;
}

function isDirty() {
  if (sel === "new") return FIELDS.some((n) => n !== "stage" && F.elements[n].value.trim());
  const c = current() || {};
  const d = formData();
  return FIELDS.some((n) => (n === "value" ? d.value !== (+c.value || 0) : n === "stage" ? d.stage !== (c.stage || "Lead") : d[n] !== String(c[n] || "")));
}

function syncButtons() {
  $("#saveB").disabled = !dirty;
  $("#revB").disabled = !dirty;
}

function openPanel(id) {
  if (dirty && id !== sel) { fErr("Save or revert your changes first."); $("#saveB").focus(); return; }
  sel = id;
  dirty = false;
  fErr("");
  $("#delConfirm").hidden = true;
  const c = current();
  $("#pTitle").textContent = c ? c.name || "Untitled" : "New contact";
  $("#pMeta").textContent = c?.createdAt ? `Added ${new Date(c.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}` : "";
  fill(c, true);
  $("#delB").hidden = !c;
  $("#actSec").hidden = !c;
  $("#panel").hidden = false;
  $("#panel").scrollTop = 0;
  main.classList.add("open");
  syncButtons();
  loadActs(c ? id : null);
  render();
  if (!c) F.elements.name.focus();
}

function closePanel(force) {
  if (dirty && !force) { fErr("Save or revert your changes first."); return; }
  const was = sel;
  sel = null;
  dirty = false;
  $("#panel").hidden = true;
  main.classList.remove("open");
  loadActs(null);
  render();
  if (was) [...$("#tb").rows].find((r) => r.dataset.id === was)?.focus();
}

/** After the list reloads: keep the open panel in step, without touching unsaved edits. */
function syncPanel() {
  if (!sel || sel === "new") return;
  const c = current();
  if (!c) { if (!dirty) { closePanel(true); toast("That contact was deleted."); } return; }
  $("#pTitle").textContent = c.name || "Untitled";
  if (!dirty) fill(c, false);
}

/* ---------- activity ---------- */
async function loadActs(id) {
  actsFor = id;
  acts = [];
  const ol = $("#acts");
  if (!id) { ol.replaceChildren(); return; }
  ol.innerHTML = '<li class="note">Loading activity…</li>';
  try {
    const list = await store.listActivities(id);
    if (actsFor !== id) return;
    acts = list;
    drawActs();
  } catch {
    if (actsFor === id) ol.innerHTML = '<li class="note">Activity couldn’t load.</li>';
  }
}

function drawActs() {
  $("#acts").innerHTML = acts.length
    ? acts.map((a) => `<li><div class="ah"><span class="k">${esc(a.kind)}</span><time>${esc(when(a.at))}</time><button type="button" class="link" data-del="${esc(a.id)}">Remove</button></div><p>${esc(a.text)}</p></li>`).join("")
    : '<li class="note">No activity yet. Log a call, email, meeting or note above.</li>';
}

/* ---------- events ---------- */
F.addEventListener("input", () => { dirty = isDirty(); syncButtons(); if (dirty) fErr(""); });

F.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!store || !dirty) return;
  const d = formData();
  if (!d.name) { fErr("Add a name first."); F.elements.name.focus(); return; }
  if (d.email && !F.elements.email.checkValidity()) { fErr("That email address doesn’t look right."); F.elements.email.focus(); return; }
  $("#saveB").disabled = true;
  try {
    if (sel === "new") {
      const c = await run(() => store.createContact(d));
      dirty = false;
      contacts.set(c.id, withTouch(c));
      openPanel(c.id);
      toast("Contact added");
    } else {
      const id = sel;
      const c = await run(() => store.updateContact(id, { ...d, sample: false }));
      dirty = false;
      contacts.set(id, withTouch(c));
      render();
      syncPanel();
      toast("Saved");
    }
  } catch (err) {
    if (err?.status === 400) { setSync("err", "Not saved"); fErr(err.message); }
    else if (err?.status === 404) { setSync("err", "Not saved"); fErr("This contact was deleted elsewhere. Revert to close it."); }
    else fail(err);
  }
  syncButtons();
});

$("#revB").onclick = () => {
  dirty = false;
  fErr("");
  if (sel === "new") closePanel(true);
  else { fill(current(), true); syncButtons(); }
};
$("#closeP").onclick = () => closePanel();
$("#delB").onclick = () => { $("#delConfirm").hidden = false; $("#delNo").focus(); };
$("#delNo").onclick = () => { $("#delConfirm").hidden = true; $("#delB").focus(); };

$("#delYes").onclick = async () => {
  const c = current();
  if (!c) return;
  const { touch, ...data } = c;
  try {
    const old = await store.listActivities(c.id);
    closePanel(true);
    await run(() => store.deleteContact(c.id));
    contacts.delete(c.id);
    render();
    toast(`Deleted ${data.name || "contact"}`, "Undo", async () => {
      try { await run(() => store.restore(data, old)); await refresh(); toast("Restored"); }
      catch (err) { fail(err); }
    });
  } catch (err) { fail(err); }
};

AF.addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = AF.elements.text;
  const text = input.value.trim();
  const id = sel;
  if (!text || !id || id === "new") return;
  input.value = "";
  try {
    await run(() => store.addActivity(id, { kind: AF.elements.kind.value, text }));
    await Promise.all([loadActs(id), refresh()]);
  } catch (err) { input.value = text; fail(err); }
});

$("#acts").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-del]");
  if (!b) return;
  b.disabled = true;
  try { await run(() => store.deleteActivity(b.dataset.del)); await Promise.all([loadActs(sel), refresh()]); }
  catch (err) { b.disabled = false; fail(err); }
});

$("#tb").addEventListener("click", (e) => { const r = e.target.closest("tr"); if (r) openPanel(r.dataset.id); });
$("#tb").addEventListener("keydown", (e) => {
  if (e.key !== "Enter" && e.key !== " ") return;
  const r = e.target.closest("tr");
  if (r) { e.preventDefault(); openPanel(r.dataset.id); }
});
$("#newBtn").onclick = () => openPanel("new");
$("#addFirst").onclick = () => openPanel("new");
$("#q").addEventListener("input", render);
$("#clrF").onclick = () => { filter = null; render(); };
$$(".st").forEach((b) => { b.onclick = () => { filter = filter === b.dataset.stage ? null : b.dataset.stage; render(); }; });
$$("th[data-k] button").forEach((b) => {
  b.onclick = () => {
    const k = b.parentElement.dataset.k;
    sort = sort.k === k ? { k, d: -sort.d } : { k, d: k === "name" || k === "stage" ? 1 : -1 };
    render();
  };
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#panel").hidden && $("#delConfirm").hidden) closePanel(); });

$("#clearS").onclick = async () => {
  const n = [...contacts.values()].filter((c) => c.sample).length;
  if (!n) return;
  const b = $("#clearS");
  if (!armed) {
    b.textContent = `Remove ${n}? Click again`;
    armed = setTimeout(() => { armed = 0; b.textContent = "Remove them"; }, 4000);
    return;
  }
  clearTimeout(armed);
  armed = 0;
  b.textContent = "Remove them";
  if (current()?.sample) closePanel(true);
  try { await run(() => store.clearSamples()); await refresh(); toast("Sample contacts removed"); }
  catch (err) { fail(err); }
};

$("#resetDemo").onclick = async () => {
  if (store?.mode !== "demo") return;
  closePanel(true);
  await store.reset();
  await refresh();
  toast("Demo data reset");
};

setInterval(() => {
  if (store?.mode === "server" && document.visibilityState === "visible" && !pending && !dirty) refresh();
  else if (contacts.size) render(); // keeps "5m ago" labels current
}, POLL_MS);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && store?.mode === "server") refresh();
});

/* ---------- start ---------- */
render();
store = await createStore();
document.documentElement.dataset.mode = store.mode;
$("#modeTag").textContent = store.mode === "server" ? "SQLite server" : "Demo mode";
$("#modeTag").hidden = false;
$("#modeBanner").hidden = store.mode !== "demo";
await refresh();
