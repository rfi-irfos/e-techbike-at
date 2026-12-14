import type { ProductItem } from '../types/content'
import { availableFirst, isUnavailable } from './availability'

// Ansicht der Produktliste im Baukasten (Filter-Knopf in der Kopfzeile). Rein ansichtsbezogen:
// content.json und die Reihenfolge auf der Website bleiben unberührt.
//
// Eine einzige Auswahl statt Sortierung + Filter getrennt: ein Klick wählt die fertige Ansicht.

export type ProductView = 'category' | 'available' | 'unavailable' | 'priceAsc' | 'priceDesc' | 'name' | 'newest'

export const PRODUCT_VIEWS: Array<{ id: ProductView; label: string }> = [
  { id: 'category', label: 'Alle, nach Kategorie' },
  { id: 'available', label: 'Nur verfügbare' },
  { id: 'unavailable', label: 'Nur nicht verfügbare' },
  { id: 'priceAsc', label: 'Preis: niedrig zuerst' },
  { id: 'priceDesc', label: 'Preis: hoch zuerst' },
  { id: 'name', label: 'Name A–Z' },
  { id: 'newest', label: 'Zuletzt hinzugefügt' },
]

type Group = { name: string; items: ProductItem[] }
type Flat = Exclude<ProductView, 'category' | 'available' | 'unavailable'>

// „€ 1.040,00“ → 1040. Ohne lesbare Zahl („Auf Anfrage“, leer) → NaN, solche Produkte stehen am Ende.
export function parsePrice(price: string | undefined): number {
  const m = (price ?? '').match(/\d[\d.]*(?:,\d+)?/)
  if (!m) return NaN
  return parseFloat(m[0].replace(/\./g, '').replace(',', '.'))
}

// Flache Reihenfolge. Array.sort ist stabil, gleiche Werte behalten ihre gepflegte Reihenfolge.
function sortFlat(items: ProductItem[], view: Flat): ProductItem[] {
  if (view === 'newest') return [...items].reverse() // neue Produkte werden hinten angehängt
  if (view === 'name') return [...items].sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true, sensitivity: 'base' }))
  const dir = view === 'priceAsc' ? 1 : -1
  return [...items].sort((a, b) => {
    const pa = parsePrice(a.price), pb = parsePrice(b.price)
    if (Number.isNaN(pa) || Number.isNaN(pb)) return Number(Number.isNaN(pa)) - Number(Number.isNaN(pb))
    return (pa - pb) * dir
  })
}

// Gruppen in der Reihenfolge der Kategorie-Kacheln auf der Seite, unbekannte Kategorien
// alphabetisch dahinter. Innerhalb einer Gruppe stehen verfügbare Produkte zuerst.
function groupByCategory(items: ProductItem[], knownOrder: string[]): Group[] {
  const extra = [...new Set(items.map(p => p.category || ''))]
    .filter(n => !knownOrder.includes(n))
    .sort((a, b) => a.localeCompare(b, 'de'))
  return [...knownOrder, ...extra]
    .map(name => ({ name, items: availableFirst(items.filter(p => (p.category || '') === name)) }))
    .filter(g => g.items.length > 0)
}

// Sucht und wendet die gewählte Ansicht an. „category“, „available“ und „unavailable“ bleiben
// nach Kategorie gruppiert, die anderen Ansichten sind eine flache Liste ohne Gruppenköpfe.
export function applyProductView(items: ProductItem[], view: ProductView, query: string, knownOrder: string[]) {
  const q = query.trim().toLowerCase()
  const hits = items.filter(p => {
    if (view === 'available' && isUnavailable(p)) return false
    if (view === 'unavailable' && !isUnavailable(p)) return false
    return !q || `${p.name} ${p.category} ${p.price}`.toLowerCase().includes(q)
  })
  const grouped = view === 'category' || view === 'available' || view === 'unavailable'
  const groups: Group[] = grouped ? groupByCategory(hits, knownOrder) : [{ name: '', items: sortFlat(hits, view as Flat) }]
  return { grouped, groups, count: hits.length }
}
