export const PAGE_ROWS = 1000;

export async function allRows(make, size = PAGE_ROWS, max = 50000) {
  let rows = [];
  for (let from = 0; from < max; from += size) {
    const r = await make().range(from, from + size - 1);
    if (r.error) return { data: rows, error: r.error };
    rows = rows.concat(r.data || []);
    if (!r.data || r.data.length < size) break;
  }
  return { data: rows, error: null };
}
