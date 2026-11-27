#!/usr/bin/env node
import { dayOf, fmtDay, checks, taskView, badgeText, dueText, packRows, stationOf, run1Line, dayToX, spread } from "../src/lib/ganttDirections.js";

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};
const at = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d).getTime(); };
const TODAY = dayOf(at("2026-10-10")), PROD = dayOf(at("2026-11-20"));
const task = (name, ws, start, end, extra = {}) => ({ id: name, name, ws, start: at(start), end: at(end), s: "todo", n: "", ...extra });

eq("day numbers are whole days", dayOf(at("2026-10-11")) - dayOf(at("2026-10-10")), 1);
eq("a day prints as Mon D", fmtDay(TODAY), "Oct 10");
eq("subtasks counted and the next open one found", checks("☑ a\n□ b\n□ c\nnote"), { done: 1, total: 3, next: "b" });

const late = taskView(task("Order all materials for production", "product", "2026-09-30", "2026-10-07", { s: "in_progress" }), TODAY);
eq("past its date → late, by days", [late.st, late.late], ["late", 3]);
eq("waiting stays waiting, with days over", badgeText(taskView(task("x", "product", "2026-10-01", "2026-10-08", { s: "waiting" }), TODAY)), "Waiting · 2d over");
eq("blocked is its own state", taskView(task("x", "product", "2026-10-01", "2026-10-20", { s: "blocked" }), TODAY).st, "block");
eq("an event bar ends the day before its end mark", taskView({ id: "event:1", name: "Lux", ws: "events", start: at("2026-10-17"), end: at("2026-10-19"), event: true }, TODAY).b - dayOf(at("2026-10-17")), 1);
eq("due text: this week by weekday, later by date", [dueText({ b: TODAY + 2 }, TODAY), dueText({ b: TODAY + 20 }, TODAY), dueText({ b: TODAY }, TODAY)], ["Due Mon", "Due Oct 30", "Due today"]);

eq("bars pack into the first row they fit", packRows([{ x: 0, ext: 100 }, { x: 50, ext: 40 }, { x: 120, ext: 30 }]).rows, [0, 1, 0]);
eq("a capped packer reuses the emptiest row", packRows([{ x: 0, ext: 100 }, { x: 10, ext: 300 }, { x: 20, ext: 10 }], 10, 2).rows, [0, 1, 0]);

const st = (n, ws = "product") => stationOf(taskView(task(n, ws, "2026-10-01", "2026-10-12"), TODAY));
eq("the mockup's Run 1 tasks land on its stations", [
  st("Order all materials for production"), st("Greenfield: quote in (2026-74027-00) — decide timing and send the PO"),
  st("Monk fruit: choose pack — conventional 20 kg"), st("Juice freight: chilled vs aseptic — decide per lane"),
  st("Sugar + citric from Quartz house stock — cancel US Sweet Co, decide WestWay"),
  st("Commit to production"), st("Submit Dexter PA revision — both HYDRATION formulas"), st("HYDRATION supplement facts panels — get Kalani ingredient % ranges to Andrew"),
  st("Complete Kalani lab tests"), st("Finalize kava / supplement panel changes"),
  st("Finalize paperwork with MetroLogistics"), st("Order custom packing tape"), st("3pl & Tax Setup in Shopify", "finance"), st("Shipping Policies & Charges", "tech"),
], ["mat", "mat", "mat", "mat", "mat", "commit", "commit", "commit", "commit", "commit", "ship", "ship", "ship", "ship"]);
eq("INSPIRE / UPBEAT work is the next run's, and other lanes stay off the line", [
  st("INSPIRE kratom formulator: Botanico vs Cedar14"), st("Send pitch emails to journalists", "growth"), st("Plan and produce launch video", "brand"),
], [null, null, null]);

const views = [
  task("Order all materials for production", "product", "2026-09-30", "2026-10-09", { s: "waiting" }),
  task("Greenfield: send the PO", "product", "2026-10-01", "2026-10-08"),
  task("Commit to production", "product", "2026-10-01", "2026-10-09", { ms: true }),
  task("Order custom packing tape", "product", "2026-10-01", "2026-10-30"),
  task("Order a later can run", "product", "2026-11-01", "2026-12-20"),
  task("Send pitch emails to journalists", "growth", "2026-10-04", "2026-10-21"),
].map((t) => taskView(t, TODAY));
const L = run1Line(views, { today: TODAY, prod: PROD });
eq("stations in order", L.stations.map((s) => s.k), ["here", "mat", "commit", "ship", "land", "prod"]);
eq("each station holds its tasks, late first", L.stations.map((s) => s.f.map((t) => t.name)), [[], ["Greenfield: send the PO", "Order all materials for production"], ["Commit to production"], ["Order custom packing tape"], [], []]);
eq("a task due after production isn't on the line", L.ids.has("Order a later can run"), false);
eq("a station's date is its last task's due date; land = production − 7", L.stations.map((s) => fmtDay(s.d)), ["Oct 10", "Oct 9", "Oct 9", "Oct 30", "Nov 13", "Nov 20"]);
eq("late and waiting on the line", [L.lateN, L.waitN], [2, 1]);

const days = [0, 10, 20], cx = [100, 200, 400];
eq("a day maps between the stations it falls between", [dayToX(-5, days, cx), dayToX(5, days, cx), dayToX(15, days, cx), dayToX(99, days, cx)], [100, 150, 300, 400]);
eq("beads are pushed apart", spread([10, 15, 20, 60]), [10, 28, 46, 64]);

if (fails) { console.log(`\n${fails} failing`); process.exit(1); }
console.log("\ngantt-directions: all passed");
