// GitHub reads (public repo, no auth) + writes via the RFI write-proxy.
// The GitHub token lives ONLY on the proxy (a Fly secret) — never in the
// browser. The admin authenticates writes with the password they already type.

const BASE = 'https://api.github.com'
const PROXY = 'https://proxy.rfi-irfos.com'
const SITE = 'bikeshop' // identifies this site to the proxy

export const OWNER   = import.meta.env.VITE_GH_OWNER   as string
export const REPO    = import.meta.env.VITE_GH_REPO    as string
const CONTENT_PATH  = (import.meta.env.VITE_GH_CONTENT_PATH  as string) || 'public/content.json'
const UPLOADS_DIR   = (import.meta.env.VITE_GH_UPLOADS_DIR   as string) || 'public/uploads'

export { CONTENT_PATH, UPLOADS_DIR }

// The admin password authenticates writes to the proxy. Persisted in localStorage
// so the admin stays logged in across browser restarts.
const PW_KEY = 'admin_pw'
let _pw = ''
try { _pw = localStorage.getItem(PW_KEY) || '' } catch { /* no storage */ }
export function setAdminPw(p: string) { _pw = p; try { localStorage.setItem(PW_KEY, p) } catch { /* ignore */ } }
export function clearAdminPw() { _pw = ''; try { localStorage.removeItem(PW_KEY) } catch { /* ignore */ } }
export function hasAdminPw() { return !!_pw }

const readHeaders = { 'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }

export interface GHFile {
  sha: string
  content: string  // base64-encoded
}

// Reads are public (public repo) — no auth needed.
export async function ghRead(path: string): Promise<GHFile> {
  const res = await fetch(`${BASE}/repos/${OWNER}/${REPO}/contents/${path}`, { headers: readHeaders })
  if (!res.ok) throw new Error(`GitHub API ${res.status} reading ${path}`)
  return res.json()
}

// Aktueller Stand einer Datei inkl. sha, frisch von der API (kein CDN-Cache).
// Die Contents-API liefert den Inhalt nur bis 1 MB mit; darüber per Blob-Endpunkt.
export async function ghReadText(path: string): Promise<{ sha: string; text: string }> {
  const f = await ghRead(path)
  if (f.content) return { sha: f.sha, text: b64Decode(f.content) }
  const res = await fetch(`${BASE}/repos/${OWNER}/${REPO}/git/blobs/${f.sha}`, {
    headers: { ...readHeaders, Accept: 'application/vnd.github.raw+json' },
  })
  if (!res.ok) throw new Error(`GitHub API ${res.status} reading blob ${path}`)
  return { sha: f.sha, text: await res.text() }
}

// Writes go through the proxy, which holds the token server-side.
export async function ghWrite(path: string, b64: string, sha: string | null, message: string): Promise<GHFile> {
  const res = await fetch(`${PROXY}/write`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ site: SITE, password: _pw, path, content: b64, sha: sha || undefined, message }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`Speichern fehlgeschlagen (${res.status}): ${data.error || 'Proxy-Fehler'}`)
  return { sha: data.sha, content: b64 }
}

export function b64Encode(str: string): string {
  return btoa(unescape(encodeURIComponent(str)))
}

export function b64Decode(b64: string): string {
  return decodeURIComponent(escape(atob(b64.replace(/\n/g, ''))))
}

export function isConfigured(): boolean {
  return !!(OWNER && REPO && _pw)
}

// Sensitive data (customers) — stored on Fly volume, never in the public repo.
export async function proxyRead(filePath: string): Promise<GHFile> {
  const res = await fetch(`${PROXY}/data/read`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ site: SITE, password: _pw, path: filePath }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`Lesen fehlgeschlagen (${res.status}): ${data.error || 'Proxy-Fehler'}`)
  return { sha: data.sha ?? null, content: data.content }
}

export async function proxyWrite(filePath: string, b64: string): Promise<void> {
  const res = await fetch(`${PROXY}/data/write`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ site: SITE, password: _pw, path: filePath, content: b64 }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`Speichern fehlgeschlagen (${res.status}): ${data.error || 'Proxy-Fehler'}`)
}

export async function ghTraffic(endpoint: string): Promise<unknown> {
  // Traffic API needs push access; without a browser token this returns 403
  // and the Analytics tab just shows "no data" (unchanged behaviour).
  const res = await fetch(`${BASE}/repos/${OWNER}/${REPO}/traffic/${endpoint}`, { headers: readHeaders })
  if (!res.ok) throw new Error(`GH Traffic ${res.status}`)
  return res.json()
}
