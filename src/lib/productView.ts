import type { ProductItem } from '../types/content'
import { availableFirst, isUnavailable } from './availability'

// Ansicht der Produktliste im Baukasten (Filter-Knopf in der Kopfzeile). Rein ansichtsbezogen:
// content.json und die Reihenfolge auf der Website bleiben unberührt.

export type ProductSort = 'category' | 'name' | 'priceAsc' | 'priceDesc' | 'newest'
export type ProductFilter = 'all' | 'available' | 'unavailable'

export const PRODUCT_SORTS: Array<{ id: ProductSort; label: string }> = [
  { id: 'category', label: 'Nach Kategorie' },
  { id: 'name', label: 'Name A–Z' },
  { id: 'priceAsc', label: 'Preis: niedrig zuerst' },
  { id: 'priceDesc', label: 'Preis: hoch zuerst' },
  { id: 'newest', label: 'Zuletzt hinzugefügt' },
]

export const PRODUCT_FILTERS: Array<{ id: ProductFilter; label: string }> = [
  { id: 'all', label: 'Alle' },
  { id: 'available', label: 'Nur verfügbare' },
  { id: 'unavailable', label: 'Nur nicht verfügbare' },
]

// „€ 1.040,00“ → 1040. Ohne lesbare Zahl („Auf Anfrage“, leer) → NaN, solche Produkte stehen am Ende.
export function parsePrice(price: string | undefined): number {
  const m = (price ?? '').match(/\d[\d.]*(?:,\d+)?/)
  if (!m) return NaN
  return parseFloat(m[0].replace(/\./g, '').replace(',', '.'))
}

export function filterProducts(items: ProductItem[], query: string, filter: ProductFilter): ProductItem[] {
  const q = query.trim().toLowerCase()
  return items.filter(p => {
    if (filter === 'available' && isUnavailable(p)) return false
    if (filter === 'unavailable' && !isUnavailable(p)) return false
    return !q || `${p.name} ${p.category} ${p.price}`.toLowerCase().includes(q)
  })
}

// Flache Reihenfolge für alle Sortierungen außer „Nach Kategorie“. Array.sort ist stabil,
// gleiche Werte behalten also ihre gepflegte Reihenfolge.
export function sortProducts(items: ProductItem[], sort: Exclude<ProductSort, 'category'>): ProductItem[] {
  if (sort === 'newest') return [...items].reverse() // neue Produkte werden hinten angehängt
  if (sort === 'name') return [...items].sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true, sensitivity: 'base' }))
  const dir = sort === 'priceAsc' ? 1 : -1
  return [...items].sort((a, b) => {
    const pa = parsePrice(a.price), pb = parsePrice(b.price)
    if (Number.isNaN(pa) || Number.isNaN(pb)) return Number(Number.isNaN(pa)) - Number(Number.isNaN(pb))
    return (pa - pb) * dir
  })
}

// Gruppen in der Reihenfolge der Kategorie-Kacheln auf der Seite, unbekannte Kategorien
// alphabetisch dahinter. Innerhalb einer Gruppe stehen verfügbare Produkte zuerst.
export function groupByCategory(items: ProductItem[], knownOrder: string[]) {
  const extra = [...new Set(items.map(p => p.category || ''))]
    .filter(n => !knownOrder.includes(n))
    .sort((a, b) => a.localeCompare(b, 'de'))
  return [...knownOrder, ...extra]
    .map(name => ({ name, items: availableFirst(items.filter(p => (p.category || '') === name)) }))
    .filter(g => g.items.length > 0)
}
