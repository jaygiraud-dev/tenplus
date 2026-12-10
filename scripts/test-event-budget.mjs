import assert from "node:assert/strict";
import { eventBudgetMode, eventSpendSplit, eventCash, normalizeStatuses } from "../src/lib/eventBudget.js";
import { eventCashFor } from "../src/lib/deckMetrics.js";

assert.equal(eventBudgetMode({ status: "consideration", budget_mode: "forecast" }), "off");
assert.equal(eventBudgetMode({ status: "cancelled", budget_mode: "forecast", budget_forecast: true }), "off");
assert.equal(eventBudgetMode({ status: "planned", budget_mode: "forecast" }), "off");
assert.equal(eventBudgetMode({ status: "scheduled", budget_mode: "off" }), "forecast");
assert.equal(eventBudgetMode({ status: "confirmed" }), "forecast");
assert.equal(eventBudgetMode({ status: "completed", budget_mode: "forecast" }), "actual");
assert.equal(eventBudgetMode({}), "off");
assert.equal(eventBudgetMode({ status: "s_123", budget_mode: "forecast" }), "forecast");
assert.equal(eventBudgetMode({ status: "s_123", budget_forecast: true }), "forecast");
assert.equal(eventBudgetMode({ status: "s_123" }), "off");

const ev = (status, date, cash, extra = {}) => ({ status, event_date: date, cost_travel: cash, cost_product: 500, ...extra });
const events = [
  ev("scheduled", "2027-01-10", 1000, { budget_mode: "forecast" }),
  ev("consideration", "2027-01-12", 2000, { budget_mode: "forecast" }),
  ev("cancelled", "2027-01-20", 4000, { budget_mode: "forecast" }),
  ev("completed", "2027-01-25", 300, { budget_mode: "actual" }),
];
assert.equal(eventCashFor(events, 13), 1300);
assert.equal(eventCash({ cost_travel: 1, cost_other: 2, cost_materials: 3, cost_shipping: 4, cost_product: 100 }), 10);

const s = eventSpendSplit(events);
assert.equal(s.forecast, 1500);
assert.equal(s.spent, 800);
assert.equal(s.considering, 2500);
assert.equal(s.consideringCount, 1);
assert.equal(s.cancelled, 4500);

assert.equal(eventBudgetMode({ status: "planning", budget_mode: "forecast", budget_forecast: true }), "off");
const ps = eventSpendSplit([{ status: "planning", cost_travel: 700 }]);
assert.equal(ps.forecast, 0);
assert.equal(ps.consideringCount, 1);

const old = [
  { key: "consideration", label: "Consideration", color: "#8A8A8A", budget: "off" },
  { key: "scheduled", label: "Budgeted", color: "#4ECDC4", budget: "forecast" },
  { key: "confirmed", label: "Confirmed", color: "#7B8CDE", budget: "forecast" },
  { key: "cancelled", label: "Cancelled", color: "#FF6B6B", budget: "off" },
];
const up = normalizeStatuses(old);
assert.deepEqual(up.map((x) => x.key), ["consideration", "planning", "scheduled", "confirmed", "cancelled"]);
assert.equal(up[1].label, "Planning");
assert.equal(up[1].budget, "off");
assert.equal(up.find((x) => x.key === "confirmed").label, "Registered");
assert.equal(up.find((x) => x.key === "confirmed").budget, "forecast");
assert.deepEqual(normalizeStatuses(up), up, "normalising twice changes nothing");
assert.equal(normalizeStatuses(old.map((x) => (x.key === "confirmed" ? { ...x, label: "Locked in" } : x))).find((x) => x.key === "confirmed").label, "Locked in", "a typed-over label is kept");
assert.deepEqual(normalizeStatuses([]), []);

console.log("event-budget: all ok");
