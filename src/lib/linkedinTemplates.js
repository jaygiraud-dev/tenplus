
export const LINKEDIN_ACCOUNT = "dylan-tenplus";
export const LINKEDIN_FORMAT = "linkedin-text";

const beats = (hook, rows) => rows.map(([beat, move, question], i) => ({ beat, move, words: i === 0 ? hook : "", question }));

export const LINKEDIN_TEMPLATES = [
  {
    id: "tasting-round", title: "The tasting round", when: "", publish_date: "2026-11-24",
    reference: {
      creator: "Example creator", url: null, hook: null, checked: false, checked_at: "2026-11-21", proven: false,
      metrics: "", reactions: 149, comments: 48, usual: 110, multiple: 1.4,
      why: "",
    },
    prev: {
      creator: "Example creator", url: null,
      metrics: "", hook: null,
    },
    structure: beats("", [

      ["Hook", "A lesson from building [product] for [a hard-to-please crowd]", "Who's the toughest crowd for TenPlus? What did they teach you?"],
      ["Blunt truth", "They don't care about [our effort], only [the one thing]", "What does a taster actually care about in the first sip?"],
      ["Proof", "The toughest critic, round [N], and what they said", "Who was your harshest taster, and their exact words?"],
      ["The test", "\"This past week\": 3 or 4 real reactions, each a tiny scene, one a round you killed", "Which reactions do you remember word for word? Which round got binned, and why?"],
      ["The quote that stuck", "One line, plus its honest trade-off", "What did someone say that changed the recipe? What did you give up?"],
      ["Why", "Your mission in one line", "Why does this drink exist, in 15 words?"],
      ["The standard", "Two things it has to do (for the drinker, and for the person who buys it)", "What has to be true for a bar owner to say yes?"],
      ["Close", "A local tasting invite", "Where are you in the next few weeks?"],
    ]),
  },
  {
    id: "first-production-run", title: "The first production run", when: "", publish_date: null,
    reference: {
      creator: "Example creator", url: null, hook: null, checked: false, checked_at: "2026-11-21", proven: true,
      metrics: "", reactions: 209, comments: 62, usual: 240, followers: 1356,
      why: "",
      more: { creator: "Example creator", url: null, hook: null, metrics: "", reactions: 263, comments: 80 },
    },
    prev: {
      creator: "Example creator", url: null,
      metrics: "", hook: null,
    },
    structure: beats("", [

      ["Hook", "A playful new favourite [thing] from the factory world", "What production word or object do you secretly love now?"],
      ["Naive plan", "\"We thought, why not just [the naive plan]?\"", "What was your first, too-simple plan for storing or shipping?"],
      ["Reality numbers", "The numbers that kill the plan, with one picture (\"roughly 3 cars\")", "How many cans, pallets, pounds? What's it the size of?"],
      ["The fix + arrival", "The fix in one line, then \"today our first run [arrived/started]\"", "What did you do instead? What happened on the day?"],
      ["Next", "Proof of what's next (tastings booked)", "What's already booked after this?"],
      ["Feeling + joke", "One honest feeling, then a skill-gap joke (\"after [N] years in [old career], I finally know what [jargon] is\")", "What term did you have to learn this year?"],
    ]),
  },
  {
    id: "hard-call", title: "The hard call (co-packer switch)", when: "", publish_date: "2026-12-01",
    reference: {
      creator: "Example creator", url: null, hook: null, checked: false, checked_at: "2026-11-21", proven: true,
      metrics: "", reactions: 532, comments: 209,
      why: "",
      more: { creator: "Example creator", url: null, hook: null, metrics: "", reactions: 324, comments: 58, multiple: 10 },
    },
    prev: {
      creator: "Example creator", url: null,
      metrics: "", hook: null,
    },
    structure: beats("", [

      ["Hook", "[Time] building [brand], plus what else you're carrying", "How long have you been at this, and alongside what?"],
      ["Stat stack", "[N] rounds, [N] partners, \"more [samples] than I can count\"", "Rounds? Co-packers? Samples?"],
      ["One proof number", "One customer number and why it matters more than [theory]", "Is there one tasting result you can say out loud?"],
      ["Honesty", "\"It hasn't gone right first time\"", "What went wrong three weeks out?"],
      ["Lesson", "The skill is spotting what isn't working and moving on", "How did you know it was time to move?"],
      ["The turn", "\"I don't want it easy, because [we want to be different]\"", "Why is the hard way the right way for TenPlus?"],
      ["Close", "Longer story in the first comment", "Is there a video or write-up to link below?"],
    ]),
  },
  {
    id: "trade-show", title: "The trade show with nothing to pour", when: "", publish_date: "2026-11-26",
    note: "Her post had no sharp ending, give yours one.",
    reference: {
      creator: "Example creator", url: null, hook: null, checked: false, checked_at: "2026-11-21", proven: true,
      metrics: "", reactions: 290, comments: 27, usual: 280,
      why: "",
      more: { creator: "Example creator", url: null, hook: null, metrics: "", reactions: 357, comments: 98 },
    },
    prev: {
      creator: "Example creator", url: null,
      metrics: "", hook: null,
    },
    structure: beats("", [

      ["Hook", "A confession about what you didn't have or know", "What did you show up without?"],
      ["Context", "What you did have, and the gap", "What did you bring instead of samples?"],
      ["The event", "Where, who, how you split it", "How did you and Hendra work the floor?"],
      ["Insight", "The thing everyone thinks but nobody says", "What surprised you about how other founders talk?"],
      ["Detail", "One funny or specific moment", "What's the scene you'd tell a friend?"],
      ["Sharp close", "A line that flips the setup", "What did not having cans give you?"],
    ]),
  },
  {
    id: "honest-numbers", title: "The honest numbers", when: "", publish_date: null,
    reference: {
      creator: "Example creator", url: null, checked: true, checked_at: "2026-11-21", proven: true,
      metrics: "", reactions: 1182, comments: 173, usual: 177, multiple: 7, hook: null,
      why: "",
    },
    structure: beats("", [
      ["Hook", "A countdown plus the number that hurts", "What date are you counting down to? What's at stake?"],
      ["The upside", "\"What if [it goes right]?\"", "What's the best case?"],
      ["The bind", "You have to prepare for several outcomes at once", "What are you planning for both ways?"],
      ["Hard truths", "Real figures, including the personal cost", "Which number are you ready to say out loud?"],
      ["What you're doing", "The wins, then where all your energy goes", "What's working this week?"],
      ["Confession", "Something you've been quiet about", "What have you not said publicly? (Skip if nothing.)"],
      ["Close", "A promise to keep sharing (\"More soon\")", "Your sign-off, the same every time?"],
    ]),
  },
  {
    id: "someone-i-met", title: "Someone I met", when: "", publish_date: null,
    reference: {
      creator: "Example creator", url: null, checked: true, checked_at: "2026-11-21", proven: true,
      metrics: "", reactions: 608, comments: 60, usual: 94, multiple: 6,
      hook: null,
      why: "",
    },
    structure: beats("", [
      ["Hook", "A funny contrast that paints the place, then who you met", "Where were you, and what two things sat side by side?"],
      ["Where and when", "The event, and why you were there", "What were you doing there?"],
      ["The turn", "They were [unexpected], so you looked up their story", "What surprised you about them?"],
      ["Their path", "Their story as a short chain of steps", "How did they get here? (Ask them if they're OK with it.)"],
      ["Their words", "One piece of advice they were given", "What did they say that stuck?"],
      ["Pattern", "Two or three others who did the same", "Who else do you know with that path?"],
      ["Quiet close", "A small, quirky fact. No moral, no ask", "What's the odd little detail?"],
    ]),
  },
];

export const templateById = (id) => LINKEDIN_TEMPLATES.find((t) => t.id === id) || null;

export function templateReference(t) {
  const r = t.reference;
  const nums = Object.fromEntries(["reactions", "comments", "usual", "multiple", "followers"].filter((k) => r[k] != null).map((k) => [k, r[k]]));
  const more = r.more ? { url: r.more.url || null, creator: r.more.creator, hook: r.more.hook || null, metrics_text: r.more.metrics,
    ...Object.fromEntries(["reactions", "comments", "usual", "multiple"].filter((k) => r.more[k] != null).map((k) => [k, r.more[k]])) } : null;
  return {
    url: r.url || null, creator: r.creator, hook: r.hook || null, metrics_text: r.metrics, ...nums,
    why_it_works: r.why || (r.hook ? `${r.metrics}. Opens with: "${r.hook}"` : r.metrics),
    proven: r.proven ?? null, checked_at: r.checked_at || null,
    ...(r.checked === false ? { checked: false } : {}),
    structure_from: r.checked === false ? (t.prev?.url || null) : (r.url || null),
    ...(more ? { more } : {}),
    ...(t.prev ? { prev: { creator: t.prev.creator, url: t.prev.url, hook: t.prev.hook, metrics_text: t.prev.metrics } } : {}),
    note: t.when + (t.note ? " " + t.note : ""),
    structure: t.structure.map((b) => ({ ...b })),
  };
}

export function templateCardRow(t, { publish_date = undefined } = {}) {
  return {
    title: `${t.title} (LinkedIn)`,
    status: "not_started", owner: "dylan",
    destinations: [{ platform: "linkedin", account: LINKEDIN_ACCOUNT }],
    accounts: [LINKEDIN_ACCOUNT],
    format_id: LINKEDIN_FORMAT,
    reference: templateReference(t),
    publish_date: publish_date === undefined ? null : publish_date,
  };
}
