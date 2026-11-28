#!/usr/bin/env node

export const PEOPLE = {
  hendra:   { key: "hendra",   name: "Hendra",    first: "Hendra",   email: "hendra@gherbal.com",   title: "Admin", slack: "SLACK_ID_HENDRA" },
  dylan: { key: "dylan", name: "Dylan", first: "Dylan", email: "dylan@gherbal.com", title: "Super admin", slack: "SLACK_ID_DYLAN" },
};

export function person(env = process.env) {
  const k = String(env.TENPLUS_USER || "hendra").trim().toLowerCase();
  return PEOPLE[k] || PEOPLE.hendra;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const p = person();
  console.log(`Working with ${p.name} (${p.title}, ${p.email}) — TENPLUS_USER=${p.key}: mailbox board account "${p.key}", Slack DM ${p.slack}, emails signed "${p.first}".`);
}
