import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useDialog } from '@/context/DialogContext'
import { Copy, Loader2, Trash2, X, QrCode, Eye, Calendar, ExternalLink } from 'lucide-react'
import { useShareLinks } from '@/hooks/use-share-links'
import QRCode from 'qrcode'

type Props = {
  resourceId: string
  resourceTitle?: string
  open: boolean
  onClose: () => void
}

export default function ShareLinksModal({ resourceId, resourceTitle, open, onClose }: Props) {
  const { confirm } = useDialog()
  const { links, loading, error, hasPermission, create, revoke, copy, reload, getShareUrl } = useShareLinks({ resourceId })
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; message: string } | null>(null)
  const [creating, setCreating] = useState(false)
  const [revokingId, setRevokingId] = useState<string | null>(null)
  const [copyingId, setCopyingId] = useState<string | null>(null)
  const [showQR, setShowQR] = useState<string | null>(null)
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    reload()
    setFeedback(null)
    setCreating(false)
    setRevokingId(null)
    setCopyingId(null)
    setShowQR(null)
  }, [open, reload])

  useEffect(() => {
    if (error) {
      setFeedback({ kind: 'error', message: error })
    }
  }, [error])

  const hasLinks = links.length > 0

  if (!open) return null

  const handleClose = () => {
    setFeedback(null)
    setCreating(false)
    setRevokingId(null)
    setCopyingId(null)
    setShowQR(null)
    onClose()
  }

  const handleCreateLink = async () => {
    if (creating) return
    setCreating(true)
    setFeedback(null)
    try {
      const result = await create()
      if (result) {
        setFeedback({ kind: 'success', message: 'New share link created successfully.' })
      } else {
        setFeedback({ kind: 'error', message: error || 'Failed to create share link.' })
      }
    } finally {
      setCreating(false)
    }
  }

  const handleCopyLink = async (shareId: string) => {
    setCopyingId(shareId)
    setFeedback(null)
    try {
      const url = getShareUrl(shareId)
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

  const handleRevokeLink = async (id: string) => {
    const ok = await confirm({
      title: 'Revoke Share Link',
      message: 'Are you sure you want to revoke this share link? It will no longer be accessible.',
      variant: 'destructive',
    })
    if (!ok) return

    setRevokingId(id)
    setFeedback(null)
    try {
      const success = await revoke(id)
      if (success) {
        setFeedback({ kind: 'success', message: 'Share link revoked.' })
      } else {
        setFeedback({ kind: 'error', message: error || 'Failed to revoke share link.' })
      }
    } finally {
      setRevokingId(null)
    }
  }

  const handleShowQR = async (shareId: string) => {
    const url = getShareUrl(shareId)
    try {
      const dataUrl = await QRCode.toDataURL(url, {
        width: 300,
        margin: 2,
      })
      setQrDataUrl(dataUrl)
      setShowQR(shareId)
    } catch {
      setFeedback({ kind: 'error', message: 'Failed to generate QR code.' })
    }
  }

  const formatDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    } catch {
      return iso
    }
  }

  return (
    <div className="fixed inset-0 z-[70]">
      <div className="absolute inset-0 bg-black/50" onClick={handleClose} />
      <div className="relative z-10 flex h-full items-center justify-center px-4 py-6 sm:px-6 sm:py-10">
        <div
          className="w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-lg border bg-background p-4 shadow-lg sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="share-links-modal-title"
        >
          <div className="mb-3 flex items-center justify-between">
            <div id="share-links-modal-title" className="text-base font-medium">
              Share links{resourceTitle ? ` — ${resourceTitle}` : ''}
            </div>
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

          {/* Show permission warning if user lacks permission */}
          {!hasPermission && !loading ? (
            <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-4 text-sm text-amber-800">
              <p className="font-medium mb-1">Permission required</p>
              <p className="text-xs">
                You need to be the video uploader or project owner to view and manage share links.
              </p>
            </div>
          ) : (
            <>
              <div className="mb-4 text-sm text-muted-foreground">
                Create and manage share links. Anyone with the link can view this video without signing in.
                <br />
                <strong className="text-foreground">Share links are visible to all team members</strong> with permission to manage this video.
              </div>

              {/* Create new share link section */}
              <div className="mb-4">
                <Button onClick={handleCreateLink} disabled={creating} size="sm">
                  {creating ? (
                    <>
                      <Loader2 className="mr-2 size-4 animate-spin" /> Creating…
                    </>
                  ) : (
                    'Create new link'
                  )}
                </Button>
              </div>

              {/* Existing share links */}
              <div className="rounded-md border overflow-hidden">
                <div className="bg-muted/50 px-3 py-2 text-xs font-medium text-muted-foreground">
                  Existing links {hasLinks && `(${links.length})`}
                </div>
            
                {loading && (
                  <div className="px-3 py-8 text-center text-sm text-muted-foreground">
                    <Loader2 className="inline-block size-4 animate-spin mr-2" />
                    Loading share links...
                  </div>
                )}

                {!loading && !hasLinks && (
                  <div className="px-3 py-8 text-center text-sm text-muted-foreground">
                    No share links yet. Create one above to get started.
                  </div>
                )}

                {!loading && hasLinks && (
                  <div className="divide-y">
                    {links.map((link) => (
                      <div key={link.id} className="p-3 space-y-2">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-1">
                          <code className="text-xs bg-background px-2 py-1 rounded border break-all">
                            {getShareUrl(link.id)}
                          </code>
                        </div>

                        <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                          <span className="flex items-center gap-1">
                            <Calendar className="size-3" />
                            Created {formatDate(link.createdAt)}
                          </span>

                          {link.viewCount > 0 && (
                            <span className="flex items-center gap-1">
                              <Eye className="size-3" />
                              {link.viewCount} {link.viewCount === 1 ? 'view' : 'views'}
                            </span>
                          )}

                          {link.lastViewedAt && (
                            <span className="flex items-center gap-1">
                              <Eye className="size-3" />
                              Last viewed {formatDate(link.lastViewedAt)}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 flex-shrink-0">
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => handleCopyLink(link.id)}
                          aria-label="Copy share link"
                          disabled={copyingId === link.id || revokingId === link.id}
                          className="size-8"
                        >
                          {copyingId === link.id ? (
                            <Loader2 className="size-4 animate-spin" />
                          ) : (
                            <Copy className="size-4" />
                          )}
                        </Button>

                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => handleShowQR(link.id)}
                          aria-label="Show QR code"
                          className="size-8"
                        >
                          <QrCode className="size-4" />
                        </Button>

                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => window.open(getShareUrl(link.id), '_blank')}
                          aria-label="Open link in new tab"
                          className="size-8"
                        >
                          <ExternalLink className="size-4" />
                        </Button>

                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => handleRevokeLink(link.id)}
                          aria-label="Revoke share link"
                          disabled={revokingId === link.id || copyingId === link.id}
                          className="size-8 text-destructive hover:text-destructive"
                        >
                          {revokingId === link.id ? (
                            <Loader2 className="size-4 animate-spin" />
                          ) : (
                            <Trash2 className="size-4" />
                          )}
                        </Button>
                      </div>
                    </div>

                    {/* QR Code Display */}
                    {showQR === link.id && qrDataUrl && (
                      <div className="border-t pt-3 flex flex-col items-center gap-2">
                        <img src={qrDataUrl} alt="QR Code" className="w-48 h-48 border rounded" />
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setShowQR(null)}
                        >
                          Hide QR Code
                        </Button>
                      </div>
                    )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}