
const isRateLimit = (err) => err?.code === 429 || err?.status === 429 || err?.response?.status === 429
  || /quota exceeded|rate ?limit|too many (concurrent )?requests/i.test(String(err?.message || ""));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function paced(fn, tries = 3) {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (err) {
      if (!isRateLimit(err) || i >= tries - 1) throw err;
      await wait((i === 0 ? 1000 : 2500) + Math.random() * 400);
    }
  }
}

async function mapLimit(items, n, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); } };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  return out;
}

module.exports = { paced, mapLimit, isRateLimit };
