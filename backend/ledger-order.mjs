export const historyPageSize = 30;

export function newestFirst(a,b) {
  return (b.createdAt || 0) - (a.createdAt || 0) ||
    (b.sequence || 0) - (a.sequence || 0) ||
    (a.id < b.id ? -1 : Number(a.id > b.id));
}

export function pageOffset(value,total) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? Math.min(parsed,total) : 0;
}
