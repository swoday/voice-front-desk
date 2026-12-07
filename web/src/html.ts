export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function formatUsd(amount: number): string {
  if (amount >= 1) {
    return "$" + trimZeros(amount.toFixed(2));
  }
  return "$" + trimZeros(amount.toFixed(4));
}

export function formatUsdCents(amount: number): string {
  return "$" + amount.toFixed(2);
}

export function formatUsdExact(amount: number): string {
  if (amount === 0) return "$0";
  return "$" + trimZeros(amount.toFixed(8));
}

/** Full ledger precision (up to 10 decimal places), not a 4-decimal headline. */
export function formatUsdFull(amount: number): string {
  if (amount === 0) return "$0";
  return "$" + trimZeros(amount.toFixed(10));
}

function trimZeros(value: string): string {
  return value.replace(/(\.\d*?[1-9])0+$/, "$1").replace(/\.0+$/, "");
}
