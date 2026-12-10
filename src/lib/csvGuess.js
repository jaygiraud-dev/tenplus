export const NOT_A_DESCRIPTION = /status|type|reference|category|card|account|\bid\b/i;

export function guessByHeaders(headers = []) {
  if (!headers.length || headers.every((h) => /^Column \d+$/.test(h))) return null;
  const find = (...res) => { for (const re of res) { const h = headers.find((x) => re.test(String(x))); if (h) return h; } return ""; };
  const date = find(/^(transaction|trans\.?)[\s_]*date$/i, /^date$/i, /^(?!.*post).*date/i);
  const description = find(/merchant[\s_]*name/i, /merchant/i, /^(original )?description$/i, /^(payee|name|memo|details?)$/i);
  const amount = find(/^amount$/i, /^(transaction )?amount/i, /^debit$/i);
  const category = find(/merchant[\s_]*category/i, /^category$/i, /^(mcc|merchant type)/i);
  return date && description && amount ? { date, description, amount, ...(category ? { category } : {}) } : null;
}
