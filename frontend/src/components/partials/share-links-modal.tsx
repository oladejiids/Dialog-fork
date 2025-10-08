import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Copy, Loader2, Trash2, X } from 'lucide-react'
import { useShareLinks } from '@/hooks/use-share-links'

type Props = {
  resourceKey: string
  resourceTitle?: string
  currentUrl: string
  currentUserName?: string
  open: boolean
  onClose: () => void
}

export default function ShareLinksModal({ resourceKey, resourceTitle, currentUrl, currentUserName = 'You', open, onClose }: Props) {
  const { links, create, revoke, copy, reload } = useShareLinks(resourceKey)
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; message: string } | null>(null)
  const [creating, setCreating] = useState(false)
  const [revokingId, setRevokingId] = useState<string | null>(null)
  const [copyingId, setCopyingId] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    reload()
    setFeedback(null)
    setCreating(false)
    setRevokingId(null)
    setCopyingId(null)
  }, [open, reload])

  const hasLinks = links.length > 0

  if (!open) return null

  const handleClose = () => {
    setFeedback(null)
    setCreating(false)
    setRevokingId(null)
    setCopyingId(null)
    onClose()
  }

  const handleCreateLink = async () => {
    if (creating) return
    setCreating(true)
    setFeedback(null)
    try {
      create(currentUrl, currentUserName)
      setFeedback({ kind: 'success', message: 'New share link created successfully.' })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to create share link.'
      setFeedback({ kind: 'error', message })
    } finally {
      setCreating(false)
    }
  }

  const handleCopyLink = async (id: string, url: string) => {
    setCopyingId(id)
    setFeedback(null)
    try {
      const success = await copy(url)
      if (success) {
        setFeedback({ kind: 'success', message: 'Link copied to clipboard.' })
      } else {
        setFeedback({ kind: 'error', message: 'Unable to copy link. Please copy it manually.' })
      }
    } finally {
      setCopyingId(null)
    }
  }

  const handleRevokeLink = (id: string) => {
    setRevokingId(id)
    setFeedback(null)
    try {
      revoke(id)
      setFeedback({ kind: 'success', message: 'Share link revoked.' })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to revoke share link.'
      setFeedback({ kind: 'error', message })
    } finally {
      setRevokingId(null)
    }
  }

  return (
    <div className="fixed inset-0 z-[70]">
      <div className="absolute inset-0 bg-black/50" onClick={handleClose} />
      <div className="relative z-10 flex h-full items-center justify-center px-4 py-6 sm:px-6 sm:py-10">
        <div
          className="w-full max-w-3xl rounded-lg border bg-background p-4 shadow-lg sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="share-links-modal-title"
        >
          <div className="mb-3 flex items-center justify-between">
            <div id="share-links-modal-title" className="text-base font-medium">Share links{resourceTitle ? ` — ${resourceTitle}` : ''}</div>
            <Button variant="ghost" size="sm" onClick={handleClose} aria-label="Close share links modal">
              <X className="mr-1 size-4" /> Close
            </Button>
          </div>
          {feedback ? (
            <div
              className={`mb-3 rounded-md border px-3 py-2 text-xs ${
                feedback.kind === 'success'
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                  : 'border-destructive/50 bg-destructive/10 text-destructive'
              }`}
            >
              {feedback.message}
            </div>
          ) : null}
          <div className="mb-3 text-sm text-muted-foreground">
            Create and manage perma-links. Anyone with the link can view this resource without signing in.
          </div>
          <div className="mb-3">
            <Button onClick={handleCreateLink} disabled={creating}>
              {creating ? (
                <>
                  <Loader2 className="mr-2 size-4 animate-spin" /> Creating…
                </>
              ) : (
                'Create new link'
              )}
            </Button>
          </div>
          <div className="max-h-[50vh] overflow-auto rounded-md border">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-muted/50 text-xs text-muted-foreground">
                  <th className="px-3 py-2 text-left font-medium">Link</th>
                  <th className="px-3 py-2 text-left font-medium">Shared by</th>
                  <th className="px-3 py-2 text-left font-medium">When</th>
                  <th className="px-3 py-2 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {!hasLinks ? (
                  <tr>
                    <td className="px-3 py-4 text-muted-foreground" colSpan={4}>No share links yet.</td>
                  </tr>
                ) : (
                  links.map((l) => (
                    <tr key={l.id} className="border-t">
                      <td className="px-3 py-2">
                        <a href={l.url} target="_blank" rel="noreferrer" className="break-all text-blue-600 hover:underline">{l.url}</a>
                      </td>
                      <td className="px-3 py-2">{l.by}</td>
                      <td className="px-3 py-2">{new Date(l.createdAt).toLocaleString()}</td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <Button
                            size="icon"
                            variant="outline"
                            onClick={() => handleCopyLink(l.id, l.url)}
                            aria-label={`Copy share link created by ${l.by}`}
                            disabled={copyingId === l.id || revokingId === l.id}
                          >
                            {copyingId === l.id ? <Loader2 className="size-4 animate-spin" /> : <Copy className="size-4" />}
                          </Button>
                          <Button
                            size="icon"
                            variant="destructive"
                            onClick={() => handleRevokeLink(l.id)}
                            aria-label={`Delete share link created by ${l.by}`}
                            disabled={revokingId === l.id || copyingId === l.id}
                          >
                            {revokingId === l.id ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  )
}
