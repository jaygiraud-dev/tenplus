
const clean = (n) => String(n ?? "").replace(/\D/g, "").slice(-4);

export function cardNumbers(card) {
  if (!card) return [];
  const out = [];
  for (const n of [card.last4, ...(Array.isArray(card.former_last4) ? card.former_last4 : [])]) {
    const c = clean(n);
    if (c.length === 4 && !out.includes(c)) out.push(c);
  }
  return out;
}

export function cardHasNumber(card, last4) {
  const q = clean(last4);
  return q.length === 4 && cardNumbers(card).includes(q);
}

export function cardForNumber(cards, last4) {
  const q = clean(last4);
  if (q.length !== 4 || !Array.isArray(cards)) return null;
  return cards.find((c) => clean(c.last4) === q) || cards.find((c) => cardHasNumber(c, q)) || null;
}

export function renumbered(prev, nextLast4) {
  const next = clean(nextLast4);
  const former = cardNumbers({ former_last4: prev?.former_last4 });
  const old = clean(prev?.last4);
  if (old.length === 4 && old !== next && !former.includes(old)) former.push(old);
  return { last4: next, former_last4: former.filter((n) => n !== next) };
}
