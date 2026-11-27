
export const cleanNum = (val) =>
  String(val)
    .replace(/[^0-9.\-]/g, "")
    .replace(/(?!^)-/g, "")
    .replace(/(\..*)\./g, "$1");

export const parseNum = (val) => {
  const cleaned = cleanNum(val);
  if (cleaned === "") return null;
  const n = parseFloat(cleaned);
  return isNaN(n) ? null : n;
};
