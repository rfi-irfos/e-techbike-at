export function browseHash(catId: string | null, subId: string | null) {
  if (!catId) return '#products'
  return `#products/${encodeURIComponent(catId)}${subId ? `/${encodeURIComponent(subId)}` : ''}`
}
