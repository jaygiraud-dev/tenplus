#!/usr/bin/env node

export const PEOPLE = {
  joe:   { key: "joe",   name: "Joe Garner",    first: "Joe",   email: "joe@acme.example",   title: "COO", slack: "SLACK_ID_JOE" },
  ann: { key: "ann", name: "Ann Sutton", first: "Ann", email: "ann@acme.example", title: "CEO", slack: "SLACK_ID_ANN" },
};

export function person(env = process.env) {
  const k = String(env.ACME_USER || "joe").trim().toLowerCase();
  return PEOPLE[k] || PEOPLE.joe;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const p = person();
  console.log(`Working with ${p.name} (${p.title}, ${p.email}) — ACME_USER=${p.key}: mailbox board account "${p.key}", Slack DM ${p.slack}, emails signed "${p.first}".`);
}
