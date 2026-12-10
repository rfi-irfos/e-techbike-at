import { useState, useEffect, useCallback, useRef } from 'react'
import type { SiteContent } from '../types/content'
import { ghRead, ghReadText, ghWrite, b64Encode, CONTENT_PATH, UPLOADS_DIR } from '../lib/github'
import { merge3 } from '../lib/merge3'

// The write-proxy caps the whole JSON request body at 5MB (server.js), and the image
// is base64-encoded inside it (~1.37x inflation) — so raw files above ~3MB fail there
// with no useful feedback in the UI. Unresized phone-camera photos routinely exceed
// that. Downscale + re-encode as JPEG client-side first so uploads stay well under it.
const PROXY_BODY_LIMIT = 5_000_000
const DOWNSCALE_THRESHOLD = 1_500_000

async function downscaleImage(file: File, maxDim = 2000, quality = 0.85): Promise<Blob> {
  const objectUrl = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('image decode failed'))
      el.src = objectUrl
    })
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(img.width * scale)
    canvas.height = Math.round(img.height * scale)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('canvas context unavailable')
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('canvas toBlob failed')), 'image/jpeg', quality)
    })
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

export function useContent() {
  const [content, setContent]   = useState<SiteContent | null>(null)
  const [loading, setLoading]   = useState(true)
  const [saving, setSaving]     = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const shaRef = useRef<string | null>(null)
  // Stand, auf dem der Admin-Entwurf aufbaut (Basis für den Drei-Wege-Merge).
  const baseRef = useRef<SiteContent | null>(null)
  // true, wenn content.json nicht geladen werden konnte und nur Demo-Inhalte da sind:
  // dann wird Speichern gesperrt, sonst überschreibt die Demo den Live-Katalog.
  const [loadFailed, setLoadFailed] = useState(false)

  useEffect(() => {
    ;(async () => {
      try {
        // Same-origin, served by the GitHub Pages deploy itself. raw.githubusercontent.com
        // was fetched here previously on every page load; under real traffic that pattern
        // gets rate-limited (429) by GitHub's abuse detection, and the catch below then
        // silently served stale bundled demo content with no visible error.
        const res = await fetch(`${import.meta.env.BASE_URL}content.json`, { cache: 'no-store' })
        if (!res.ok) throw new Error('missing')
        const loaded = await res.json()
        baseRef.current = loaded
        setContent(loaded)
      } catch {
        const { defaultContent } = await import('../types/defaultContent')
        setLoadFailed(true)
        setContent(defaultContent)
      } finally {
        setLoading(false)
      }
    })()
  }, [])

  // Lazily prime the SHA so we can update (not just create) the file
  const ensureSha = useCallback(async () => {
    if (shaRef.current) return shaRef.current
    try {
      const file = await ghRead(CONTENT_PATH)
      shaRef.current = file.sha
    } catch {
      shaRef.current = null  // file doesn't exist yet — first save creates it
    }
    return shaRef.current
  }, [])

  // Speichert den Entwurf. Vorher wird der aktuelle Repo-Stand gelesen: hat sich
  // content.json seit dem Laden geändert (direkter git push, zweiter Admin-Tab),
  // werden die lokalen Änderungen per Drei-Wege-Merge darauf gelegt, statt den
  // fremden Stand zu überschreiben. Rückgabe: der tatsächlich gespeicherte Inhalt.
  const save = useCallback(async (updated: SiteContent): Promise<SiteContent | null> => {
    if (loadFailed) {
      console.error('Save blocked: content.json was not loaded, editing demo content')
      return null
    }
    setSaving(true)
    try {
      const msg = 'content: update via admin panel'
      const writeMerged = async (): Promise<SiteContent> => {
        let sha: string | null
        let toWrite = updated
        try {
          const remote = await ghReadText(CONTENT_PATH)
          sha = remote.sha
          const remoteContent = JSON.parse(remote.text) as SiteContent
          if (baseRef.current && JSON.stringify(remoteContent) !== JSON.stringify(baseRef.current)) {
            toWrite = merge3(baseRef.current, updated, remoteContent) as SiteContent
          }
        } catch (e) {
          // Lesen fehlgeschlagen (z. B. API-Limit): mit bekanntem sha schreiben;
          // ist er veraltet, antwortet GitHub mit 409 und es wird nichts überschrieben.
          console.warn('Remote read before save failed:', e)
          sha = await ensureSha()
        }
        const file = await ghWrite(CONTENT_PATH, b64Encode(JSON.stringify(toWrite, null, 2)), sha, msg)
        shaRef.current = file?.sha ?? null
        return toWrite
      }
      let saved: SiteContent
      try {
        saved = await writeMerged()
      } catch (e) {
        // 409: zwischen Lesen und Schreiben kam eine Änderung dazu → einmal neu mergen.
        if (!(e instanceof Error && e.message.includes('(409)'))) throw e
        shaRef.current = null
        saved = await writeMerged()
      }
      baseRef.current = saved
      setContent(saved)
      return saved
    } catch (e) {
      console.error('Save failed:', e)
      return null
    } finally {
      setSaving(false)
    }
  }, [ensureSha, loadFailed])

  const uploadImage = useCallback(async (file: File): Promise<string | null> => {
    setUploadError(null)
    let blob: Blob = file
    let name = file.name
    if (file.size > DOWNSCALE_THRESHOLD) {
      try {
        blob = await downscaleImage(file)
        name = file.name.replace(/\.\w+$/, '') + '.jpg'
      } catch (e) {
        console.error('Downscale failed, uploading original:', e)
      }
    }
    return new Promise(resolve => {
      const reader = new FileReader()
      reader.onload = async () => {
        try {
          const b64 = (reader.result as string).split(',')[1]
          if (b64.length > PROXY_BODY_LIMIT * 0.9) {
            setUploadError(`Bild ist nach Verkleinerung noch ${Math.round(blob.size / 1024)} KB groß — bitte ein kleineres Bild verwenden.`)
            resolve(null)
            return
          }
          const safe = name.replace(/[^a-zA-Z0-9._-]/g, '-').toLowerCase()
          const filename = `${Date.now()}-${safe}`
          const path = `${UPLOADS_DIR}/${filename}`
          await ghWrite(path, b64, null, `upload: ${filename}`)
          // Relative path, resolved same-origin against the deploy — matches every
          // other image reference in content.json. Now that content/uploads changes
          // trigger a real deploy again, this file will actually exist there.
          resolve(`${UPLOADS_DIR.replace(/^public\//, '')}/${filename}`)
        } catch (e) {
          console.error('Upload failed:', e)
          setUploadError(e instanceof Error ? e.message : 'Upload fehlgeschlagen')
          resolve(null)
        }
      }
      reader.readAsDataURL(blob)
    })
  }, [])

  return { content, loading, loadFailed, saving, save, uploadImage, uploadError }
}
