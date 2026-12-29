// "2,5" and "2.5" are both two and a half. Anything that is not a plain
// positive number is refused (null).
const MAX_QTY = 1000000;

export function parseQty(input) {
  const text = String(input ?? '').trim();
  if (!/^(\d+([.,]\d*)?|[.,]\d+)$/.test(text)) return null;
  const value = Math.round(Number(text.replace(',', '.')) * 1000) / 1000;
  if (!(value > 0) || value > MAX_QTY) return null;
  return value;
}
