// Made-up sample contacts so a fresh install has something to show.
// The server loads them once into an empty database; the browser demo loads them on first visit.
// Every company and email here is fictional (.example domains).

const HOUR = 3600e3;
const DAY = 24 * HOUR;

export function sampleData(now = Date.now()) {
  const contacts = [
    { id: "sample-1", name: "Maya Ortiz", company: "Brightline Dental", email: "maya.ortiz@brightlinedental.example", phone: "(555) 010-2231", stage: "Proposal", value: 18000, notes: "Wants online booking plus reminders bundle. Decision by end of month.", createdAt: now - 12 * DAY, updatedAt: now - 2 * DAY, lastActivityAt: now - 3 * HOUR },
    { id: "sample-2", name: "Jonah Reeves", company: "Northfork Coffee Co.", email: "jonah@northforkcoffee.example", phone: "(555) 010-4410", stage: "Qualified", value: 7500, notes: "Three locations. Budget confirmed; needs owner sign-off.", createdAt: now - 20 * DAY, updatedAt: now - 5 * DAY, lastActivityAt: now - 1 * DAY },
    { id: "sample-3", name: "Priya Nair", company: "Tallgrass Logistics", email: "priya.nair@tallgrass.example", phone: "(555) 010-7782", stage: "Lead", value: 24000, notes: "Inbound from website. Fleet of about 40 trucks.", createdAt: now - 2 * DAY, updatedAt: now - 2 * DAY, lastActivityAt: now - 2 * DAY + HOUR },
    { id: "sample-4", name: "Sam Whitaker", company: "Whitaker & Lane Architects", email: "sam@whitakerlane.example", phone: "(555) 010-3309", stage: "Won", value: 12000, notes: "Signed annual plan. Kickoff scheduled.", createdAt: now - 45 * DAY, updatedAt: now - 6 * DAY, lastActivityAt: now - 6 * DAY },
    { id: "sample-5", name: "Elena Petrova", company: "Copperleaf Studio", email: "elena@copperleaf.example", phone: "", stage: "Lead", value: 4000, notes: "Met at a regional design meetup.", createdAt: now - 4 * DAY, updatedAt: now - 4 * DAY, lastActivityAt: null },
    { id: "sample-6", name: "Marcus Bell", company: "Harbor Point Realty", email: "marcus.bell@harborpoint.example", phone: "(555) 010-9921", stage: "Lost", value: 9500, notes: "Went with incumbent vendor on price. Revisit in Q3.", createdAt: now - 60 * DAY, updatedAt: now - 14 * DAY, lastActivityAt: now - 14 * DAY },
    { id: "sample-7", name: "Aisha Karim", company: "Fieldnote Software", email: "aisha@fieldnote.example", phone: "(555) 010-5546", stage: "Proposal", value: 32000, notes: "Security review in progress.", createdAt: now - 30 * DAY, updatedAt: now - 1 * DAY, lastActivityAt: now - 5 * HOUR },
  ].map((c) => ({ ...c, sample: true }));

  const activities = [
    { id: "sample-a1", contactId: "sample-1", kind: "Call", text: "Walked through pricing; she will share it with the practice manager.", at: now - 3 * HOUR },
    { id: "sample-a2", contactId: "sample-1", kind: "Email", text: "Sent proposal and two case studies.", at: now - 2 * DAY },
    { id: "sample-a3", contactId: "sample-2", kind: "Meeting", text: "Site visit at the Main St cafe. Liked the loyalty features.", at: now - 1 * DAY },
    { id: "sample-a4", contactId: "sample-4", kind: "Note", text: "Contract signed, 12-month term.", at: now - 6 * DAY },
    { id: "sample-a5", contactId: "sample-6", kind: "Email", text: "Declined; staying with current vendor. Asked to check back in Q3.", at: now - 14 * DAY },
    { id: "sample-a6", contactId: "sample-7", kind: "Call", text: "Security questionnaire returned; legal is reviewing the MSA.", at: now - 5 * HOUR },
    { id: "sample-a7", contactId: "sample-7", kind: "Email", text: "Shared SOC 2 report on request.", at: now - 3 * DAY },
    { id: "sample-a8", contactId: "sample-3", kind: "Note", text: "Requested a demo next week.", at: now - 2 * DAY + HOUR },
  ];

  return { contacts, activities };
}
