import { useCallback, useEffect, useState } from 'react'
import { apiUrl } from '@/lib/api'
import { extractErrorMessage } from '@/lib/error-handler'

export type ShareLink = {
  id: string
  resourceType: string
  resourceId: string
  createdBy?: string
  createdAt: string
  revokedAt?: string
  viewCount: number
  lastViewedAt?: string
}

type UseShareLinksProps = {
  resourceId: string
}

export function useShareLinks({ resourceId }: UseShareLinksProps) {
  const [links, setLinks] = useState<ShareLink[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [hasPermission, setHasPermission] = useState(true)

  const fetchLinks = useCallback(async () => {
    if (!resourceId) return

    setLoading(true)
    setError(null)
    setHasPermission(true)

    try {
      const response = await fetch(apiUrl(`/videos/${resourceId}/sharelinks`), {
        credentials: 'include',
      })

      if (!response.ok) {
        if (response.status === 403) {
          // User doesn't have permission to view share links
          setLinks([])
          setHasPermission(false)
          return
        }
        throw new Error('Failed to fetch share links')
      }

      const data: ShareLink[] = await response.json()
      setLinks(data)
      setHasPermission(true)
    } catch (err) {
      const message = extractErrorMessage(err)
      setError(message || 'Failed to fetch share links')
      setLinks([])
    } finally {
      setLoading(false)
    }
  }, [resourceId])

  useEffect(() => {
    fetchLinks()
  }, [fetchLinks])

  const create = useCallback(async (): Promise<ShareLink | null> => {
    if (!resourceId) return null

    setError(null)

    try {
      const response = await fetch(apiUrl(`/videos/${resourceId}/sharelinks`), {
        method: 'POST',
        credentials: 'include',
      })

      if (!response.ok) {
        let errorData;
        try {
          errorData = await response.json();
        } catch {
          throw new Error('Failed to create share link');
        }
        const message = extractErrorMessage(errorData);
        throw new Error(message || 'Failed to create share link');
      }

      const newLink: ShareLink = await response.json()
      setLinks(prev => [newLink, ...prev])
      return newLink
    } catch (err) {
      const message = extractErrorMessage(err)
      setError(message || 'Failed to create share link')
      return null
    }
  }, [resourceId])

  const revoke = useCallback(async (id: string): Promise<boolean> => {
    if (!id) return false

    setError(null)

    try {
      const response = await fetch(apiUrl(`/sharelinks/${id}`), {
        method: 'DELETE',
        credentials: 'include',
      })

      if (!response.ok) {
        let errorData;
        try {
          errorData = await response.json();
        } catch {
          throw new Error('Failed to revoke share link');
        }
        const message = extractErrorMessage(errorData);
        throw new Error(message || 'Failed to revoke share link');
      }

      setLinks(prev => prev.filter(link => link.id !== id))
      return true
    } catch (err) {
      const message = extractErrorMessage(err)
      setError(message || 'Failed to revoke share link')
      return false
    }
  }, [])

  const copy = useCallback(async (url: string): Promise<boolean> => {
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

  const getShareUrl = useCallback((shareId: string) => {
    const baseUrl = window.location.origin
    return `${baseUrl}/share/${shareId}`
  }, [])

  return { 
    links, 
    loading, 
    error,
    hasPermission,
    create, 
    revoke, 
    copy, 
    reload: fetchLinks,
    getShareUrl
  }
}
