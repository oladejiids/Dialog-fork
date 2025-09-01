// no React import needed with React 17+ JSX transform
import { Button } from '@/components/ui/button'
import { Copy, Trash2 } from 'lucide-react'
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
  const { links, create, revoke, copy } = useShareLinks(resourceKey)
  if (!open) return null
  return (
    <div className="fixed inset-0 z-[70]">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
  <div className="absolute left-1/2 top-1/2 w-full max-w-4xl -translate-x-1/2 -translate-y-1/2 rounded-lg border bg-background p-4 shadow-lg">
        <div className="mb-3 flex items-center justify-between">
          <div className="text-base font-medium">Share links{resourceTitle ? ` — ${resourceTitle}` : ''}</div>
          <Button variant="ghost" size="sm" onClick={onClose}>Close</Button>
        </div>
        <div className="mb-3 text-sm text-muted-foreground">
          Create and manage perma-links. Anyone with the link can view this resource without signing in.
        </div>
        <div className="mb-3">
          <Button
            onClick={() => create(currentUrl, currentUserName)}
          >
            Create new link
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
              {links.length === 0 ? (
                <tr>
                  <td className="px-3 py-4 text-muted-foreground" colSpan={4}>No share links yet.</td>
                </tr>
              ) : links.map(l => (
                <tr key={l.id} className="border-t">
                  <td className="px-3 py-2">
                    <a href={l.url} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline break-all">{l.url}</a>
                  </td>
                  <td className="px-3 py-2">{l.by}</td>
                  <td className="px-3 py-2">{new Date(l.createdAt).toLocaleString()}</td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      <Button size="icon" variant="outline" onClick={() => copy(l.url)} aria-label="Copy link">
                        <Copy className="size-4" />
                      </Button>
                      <Button size="icon" variant="destructive" onClick={() => revoke(l.id)} aria-label="Delete link">
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
