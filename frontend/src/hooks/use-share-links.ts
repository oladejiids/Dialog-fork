import { useCallback, useEffect, useState } from 'react'

export type ShareLink = {
  id: string
  url: string
  createdAt: string
  by: string
  resourceKey: string
}

const LS_KEY = 'shareLinks:v1'

function loadAll(): ShareLink[] {
  try {
    const raw = localStorage.getItem(LS_KEY)
    if (!raw) return []
    const arr = JSON.parse(raw) as ShareLink[]
    if (!Array.isArray(arr)) return []
    return arr
  } catch {
    return []
  }
}

function saveAll(items: ShareLink[]) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(items))
  } catch {
    // ignore
  }
}

export function useShareLinks(resourceKey: string) {
  const [links, setLinks] = useState<ShareLink[]>([])

  const reload = useCallback(() => {
    setLinks(loadAll().filter(x => x.resourceKey === resourceKey))
  }, [resourceKey])

  useEffect(() => {
    reload()
  }, [reload])

  const create = useCallback((url: string, by: string) => {
    const all = loadAll()
    const id = crypto.randomUUID()
    // Append the unique id to the URL so the backend can resolve permalinks
    let link = url
    try {
      const u = new URL(url, window.location.origin)
      u.searchParams.set('share', id)
      link = u.toString()
    } catch {
      link = url + (url.includes('?') ? '&' : '?') + 'share=' + encodeURIComponent(id)
    }
    const item: ShareLink = {
      id,
      url: link,
      createdAt: new Date().toISOString(),
      by,
      resourceKey,
    }
    all.unshift(item)
    saveAll(all)
    setLinks(all.filter(x => x.resourceKey === resourceKey))
    return item
  }, [resourceKey])

  const revoke = useCallback((id: string) => {
    const all = loadAll()
    const next = all.filter(x => x.id !== id)
    saveAll(next)
    setLinks(next.filter(x => x.resourceKey === resourceKey))
  }, [resourceKey])

  const copy = useCallback(async (url: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url)
        return true
      }
    } catch {
      // fall through to fallback
    }

    try {
      const textarea = document.createElement('textarea')
      textarea.value = url
      textarea.setAttribute('readonly', '')
      textarea.style.position = 'absolute'
      textarea.style.left = '-9999px'
      document.body.appendChild(textarea)
      textarea.select()
      const success = document.execCommand('copy')
      document.body.removeChild(textarea)
      return success
    } catch {
      return false
    }
  }, [])

  return { links, create, revoke, copy, reload }
}
