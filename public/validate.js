// Validation rules shared by the server (server.js) and the browser demo store (store.js),
// so both sides accept and reject exactly the same data.

export const STAGES = ["Lead", "Qualified", "Proposal", "Won", "Lost"];
export const KINDS = ["Note", "Call", "Email", "Meeting"];

const TEXT_LIMITS = { name: 120, company: 120, email: 200, phone: 40, notes: 4000 };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * Check a contact body. With partial: true (for updates) every field is optional.
 * Returns { value } with the cleaned fields, or { error } with a message for the user.
 */
export function validateContact(input, { partial = false } = {}) {
  if (!isObject(input)) return { error: "Body must be a JSON object." };
  const out = {};

  for (const [key, max] of Object.entries(TEXT_LIMITS)) {
    if (input[key] === undefined) continue;
    if (typeof input[key] !== "string") return { error: `${key} must be text.` };
    const v = input[key].trim();
    if (v.length > max) return { error: `${key} must be ${max} characters or fewer.` };
    out[key] = v;
  }
  if (input.stage !== undefined) {
    if (!STAGES.includes(input.stage)) return { error: `stage must be one of: ${STAGES.join(", ")}.` };
    out.stage = input.stage;
  }
  if (input.value !== undefined) {
    const n = Number(input.value);
    if (input.value === "" || !Number.isFinite(n) || n < 0 || n > 1e12) {
      return { error: "value must be a number of 0 or more." };
    }
    out.value = Math.round(n);
  }
  if (input.sample !== undefined) out.sample = Boolean(input.sample);

  if (!partial && !out.name) return { error: "name is required." };
  if (partial && out.name === "") return { error: "name can't be empty." };
  if (out.email && !EMAIL.test(out.email)) return { error: "email doesn't look like an email address." };
  return { value: out };
}

/** Check an activity body: { kind, text, at? }. */
export function validateActivity(input) {
  if (!isObject(input)) return { error: "Body must be a JSON object." };
  if (!KINDS.includes(input.kind)) return { error: `kind must be one of: ${KINDS.join(", ")}.` };
  if (typeof input.text !== "string" || !input.text.trim()) return { error: "text is required." };
  const text = input.text.trim();
  if (text.length > 1000) return { error: "text must be 1000 characters or fewer." };
  const out = { kind: input.kind, text };
  if (input.at !== undefined) {
    const n = Number(input.at);
    if (!Number.isFinite(n) || n < 0) return { error: "at must be a time in milliseconds." };
    out.at = Math.round(n);
  }
  return { value: out };
}

/** Ids are letters, digits, - and _ only (UUIDs fit). */
export function validId(id) {
  return typeof id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(id);
}
