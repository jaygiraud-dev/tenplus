
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);

export const BTS_STATES = ["done", "skip"];

export function btsOf(card) {
  const b = isObj(card?.plan?.bts) ? card.plan.bts : null;
  return b && BTS_STATES.includes(b.state) ? b : null;
}

export const btsAnswered = (card) => !!btsOf(card);

export function btsPatch(plan, state, by, at) {
  const p = isObj(plan) ? { ...plan } : {};
  if (!BTS_STATES.includes(state)) { delete p.bts; return p; }
  p.bts = { state, by: by || null, at: at || new Date().toISOString() };
  return p;
}

export const BTS_REMINDER = "BTS photos for Saturday's carousel: whoever isn't on camera snaps 5 while you set up and 5 while you pack up. Raw is fine: the setup, the can, the lights.";
