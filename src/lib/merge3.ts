// Drei-Wege-Merge für content.json.
//
// base   = Stand, auf dem die lokale Bearbeitung aufbaut (zuletzt geladen/gespeichert)
// local  = Entwurf im Admin
// remote = aktueller Stand im Repo (z. B. nach einem direkten git push oder einem
//          zweiten Admin-Tab)
//
// Regel: Was nur eine Seite geändert hat, wird übernommen. Listen mit `id` (Produkte,
// Kategorien, News, …) werden pro Eintrag zusammengeführt, damit ein alter Tab
// fremde neue Einträge nicht löscht und gelöschte nicht wiederbelebt. Ändern beide
// Seiten denselben einzelnen Wert, gewinnt die lokale Bearbeitung.

type Obj = Record<string, unknown>
type IdItem = Obj & { id: string }

const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v)
const isIdArr = (v: unknown): v is IdItem[] =>
  Array.isArray(v) && v.every(x => isObj(x) && typeof x.id === 'string')

export function merge3(base: unknown, local: unknown, remote: unknown): unknown {
  if (eq(local, base)) return remote
  if (eq(remote, base) || eq(local, remote)) return local
  if (isObj(base) && isObj(local) && isObj(remote)) {
    const out: Obj = {}
    for (const k of new Set([...Object.keys(remote), ...Object.keys(local), ...Object.keys(base)])) {
      const v = merge3(base[k], local[k], remote[k])
      if (v !== undefined) out[k] = v
    }
    return out
  }
  if (isIdArr(base) && isIdArr(local) && isIdArr(remote)) return mergeIdList(base, local, remote)
  return local
}

function mergeIdList(base: IdItem[], local: IdItem[], remote: IdItem[]): IdItem[] {
  const B = new Map(base.map(x => [x.id, x]))
  const L = new Map(local.map(x => [x.id, x]))
  const R = new Map(remote.map(x => [x.id, x]))

  // Reihenfolge: die Seite, die umsortiert hat, bestimmt sie (sonst Remote).
  const shared = (list: IdItem[], other: Map<string, IdItem>) => list.filter(x => other.has(x.id)).map(x => x.id)
  const localReordered = !eq(shared(base, L), shared(local, B))
  const remoteReordered = !eq(shared(base, R), shared(remote, B))
  let ids: string[] = localReordered && !remoteReordered
    ? [...local.map(x => x.id), ...remote.map(x => x.id).filter(id => !L.has(id))]
    : remote.map(x => x.id)

  // Lokal neu angelegte Einträge hinter ihrem lokalen Vorgänger einfügen.
  local.forEach((x, i) => {
    if (B.has(x.id) || ids.includes(x.id)) return
    let at = 0
    for (let j = i - 1; j >= 0; j--) {
      const p = ids.indexOf(local[j].id)
      if (p !== -1) { at = p + 1; break }
    }
    ids.splice(at, 0, x.id)
  })

  ids = ids.filter((id, i) => ids.indexOf(id) === i)
  const out: IdItem[] = []
  for (const id of ids) {
    const b = B.get(id), l = L.get(id), r = R.get(id)
    if (!b) { const v = l ?? r; if (v) out.push(v); continue }   // neu auf einer Seite
    if (!l && !r) continue                                         // beidseitig gelöscht
    if (!l) { if (!eq(r, b)) out.push(r as IdItem); continue }     // lokal gelöscht (Remote-Bearbeitung bleibt)
    if (!r) { if (!eq(l, b)) out.push(l); continue }               // remote gelöscht (lokale Bearbeitung bleibt)
    out.push(merge3(b, l, r) as IdItem)
  }
  return out
}
