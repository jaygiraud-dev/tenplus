let seq = 0;
export function memSupabase(db, { rpc = {}, key = { settings: "key", tracking_finds: "number" } } = {}) {
  const table = (name) => (db[name] = db[name] || []);
  const from = (name) => {
    const filters = [];
    let op = "select", payload = null, one = null, limit = null, order = null, returning = false;
    const rows = () => {
      let r = table(name).filter((row) => filters.every((f) => f(row)));
      if (order) r = [...r].sort((a, b) => (String(a[order.col] ?? "") < String(b[order.col] ?? "") ? -1 : 1) * (order.asc ? 1 : -1));
      return limit != null ? r.slice(0, limit) : r;
    };
    const run = () => {
      let data = null, error = null;
      if (op === "select") data = rows();
      else if (op === "insert") {
        const list = (Array.isArray(payload) ? payload : [payload]).map((r) => ({ id: r.id || `${name}-${++seq}`, created_at: new Date().toISOString(), ...r }));
        table(name).push(...list);
        data = list;
      } else if (op === "update") {
        data = rows();
        data.forEach((r) => Object.assign(r, payload));
      } else if (op === "upsert") {
        const k = key[name] || "id";
        data = (Array.isArray(payload) ? payload : [payload]).map((r) => {
          const hit = table(name).find((x) => x[k] === r[k]);
          if (hit) return Object.assign(hit, r);
          const row = { id: `${name}-${++seq}`, ...r };
          table(name).push(row);
          return row;
        });
      } else if (op === "delete") {
        const gone = new Set(rows());
        db[name] = table(name).filter((r) => !gone.has(r));
        data = [...gone];
      }
      if (one) {
        if (!data || !data.length) return one === "single" ? { data: null, error: { message: "No rows" } } : { data: null, error: null };
        return { data: data[0], error };
      }
      return { data: op === "select" || returning ? data : null, error };
    };
    const api = {
      select() { if (op !== "select") returning = true; return api; },
      insert(p) { op = "insert"; payload = p; return api; },
      update(p) { op = "update"; payload = p; return api; },
      upsert(p) { op = "upsert"; payload = p; return api; },
      delete() { op = "delete"; return api; },
      eq(c, v) { filters.push((r) => r[c] === v); return api; },
      neq(c, v) { filters.push((r) => r[c] !== v); return api; },
      in(c, vs) { filters.push((r) => vs.includes(r[c])); return api; },
      is(c, v) { filters.push((r) => (r[c] ?? null) === v); return api; },
      not(c, o, v) { const vs = String(v).replace(/[()]/g, "").split(","); filters.push((r) => (o === "in" ? !vs.includes(r[c]) : r[c] !== v)); return api; },
      order(col, { ascending = true } = {}) { order = { col, asc: ascending }; return api; },
      limit(n) { limit = n; return api; },
      single() { one = "single"; return Promise.resolve(run()); },
      maybeSingle() { one = "maybe"; return Promise.resolve(run()); },
      then(res, rej) { return Promise.resolve(run()).then(res, rej); },
    };
    return api;
  };
  return {
    from,
    rpc: async (name, args) => {
      if (!rpc[name]) return { data: null, error: { message: `no rpc ${name}` } };
      try { return { data: await rpc[name](args, db), error: null }; } catch (e) { return { data: null, error: { message: e.message } }; }
    },
    auth: { getUser: async () => ({ data: { user: null }, error: { message: "no" } }) },
  };
}
