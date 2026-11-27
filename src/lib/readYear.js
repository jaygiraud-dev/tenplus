export function fixReadYear(out, today = new Date()) {
  const d = out?.date && /^\d{4}-\d{2}-\d{2}$/.test(out.date) ? new Date(out.date + "T12:00:00") : null;
  if (!d || today - d < 300 * 86400000) return out;
  const y = today.getFullYear();
  for (const year of [y, y - 1]) {
    const cand = `${year}${out.date.slice(4)}`;
    const cd = new Date(cand + "T12:00:00");
    if (cd <= today && today - cd < 300 * 86400000) return { ...out, date: cand, date_note: `Read as ${out.date} — changed to ${cand}; check it` };
  }
  return out;
}
