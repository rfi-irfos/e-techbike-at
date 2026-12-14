import type { ProductItem } from '../types/content'

// „Nicht verfügbar“ steht als freier Text im Badge-Feld des Produkt-Fensters, nicht in einem
// eigenen Feld. Deshalb tolerant erkennen: Groß-/Kleinschreibung, „verfuegbar“ ohne Umlaut
// und die üblichen Alternativen („nicht lieferbar“, „ausverkauft“, „vergriffen“).
const UNAVAILABLE = /nicht\s+(verf(ü|ue|u)gbar|lieferbar|auf\s+lager)|ausverkauft|vergriffen/i

type HasBadge = Pick<ProductItem, 'badge'>

export const isUnavailable = (p: HasBadge): boolean => !!p.badge && UNAVAILABLE.test(p.badge)

// Verfügbare zuerst. Bewusst eine Aufteilung statt sort(): die gepflegte Reihenfolge
// bleibt in beiden Gruppen garantiert unverändert.
export function availableFirst<T extends HasBadge>(items: T[]): T[] {
  return [...items.filter(p => !isUnavailable(p)), ...items.filter(isUnavailable)]
}
