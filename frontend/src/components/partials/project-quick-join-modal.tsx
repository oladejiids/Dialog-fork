import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button } from '@/components/ui/button'
import { apiUrl } from '@/lib/api'
import { AlertCircle, CheckCircle2, Plus } from 'lucide-react'

type ProjectItem = {
  slug: string
  name: string
  description?: string | null
}

type Props = {
  open: boolean
  onNext: () => void
  onClose?: () => void
}

export function ProjectQuickJoinModal({ open, onNext, onClose }: Props) {
  const [loading, setLoading] = useState(false)
  const [joining, setJoining] = useState<string | null>(null)
  const [projects, setProjects] = useState<ProjectItem[]>([])
  const [myProjects, setMyProjects] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)

  const fetchData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      // Team projects
      const projRes = await fetch(apiUrl('/projects'), { credentials: 'include' })
      if (projRes.ok) {
        const data = await projRes.json()
        const items = Array.isArray(data?.items) ? data.items : Array.isArray(data) ? data : []
        setProjects(items.map((p: { slug: string; name: string; description?: string | null }) => ({ slug: p.slug, name: p.name, description: p.description ?? null })))
      } else {
        setProjects([])
      }
      // My projects
      const mineRes = await fetch(apiUrl('/me/projects'), { credentials: 'include' })
      if (mineRes.ok) {
        const list = await mineRes.json()
        const set = new Set<string>(Array.isArray(list) ? list.map((p: { slug: string }) => p.slug) : [])
        setMyProjects(set)
      } else {
        setMyProjects(new Set())
      }
    } catch {
      setError('Failed to load projects')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (open) fetchData()
  }, [open, fetchData])

  const handleJoin = useCallback(async (slug: string) => {
    setJoining(slug)
    setError(null)
    try {
      const res = await fetch(apiUrl(`/projects/${slug}/join`), {
        method: 'POST',
        credentials: 'include',
      })
      if (res.ok || res.status === 409) {
        setMyProjects(prev => new Set<string>([...prev, slug]))
      } else {
        let msg = 'Failed to join project'
        try {
          const data = await res.json()
          msg = data?.error?.message || msg
        } catch {
          // Ignore JSON parse errors
        }
        setError(msg)
      }
    } catch {
      setError('Network error while joining')
    } finally {
      setJoining(null)
    }
  }, [])

  const hasProjects = projects.length > 0
  // const allJoined = useMemo(() => hasProjects && projects.every(p => myProjects.has(p.slug)), [hasProjects, projects, myProjects])

  if (typeof window === 'undefined' || !open) return null

  const body = (
    <div className="fixed inset-0 z-[200]">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className="relative z-10 flex h-full items-center justify-center px-4 py-6 sm:px-6 sm:py-10">
        <div className="w-full max-w-2xl rounded-lg border bg-background p-5 sm:p-6 shadow-lg" role="dialog" aria-modal="true">
          <div className="mb-4 flex items-center justify-between">
            <div className="text-lg font-semibold">Join Projects</div>
            {onClose && (
              <button onClick={onClose} aria-label="Close" className="text-sm text-muted-foreground">Close</button>
            )}
          </div>

          {error && (
            <div className="mb-3 rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive flex items-center gap-2">
              <AlertCircle className="size-4" /> {error}
            </div>
          )}

          {loading ? (
            <div className="h-48 grid place-items-center text-muted-foreground">Loading projects…</div>
          ) : hasProjects ? (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">Add yourself to projects in this team so you can start sharing and see updates.</p>
              <div className="max-h-72 overflow-auto rounded-md border">
                {projects.map((p) => {
                  const joined = myProjects.has(p.slug)
                  return (
                    <div key={p.slug} className="flex items-center justify-between px-3 py-2 border-b last:border-b-0 bg-muted/20">
                      <div className="min-w-0 pr-3">
                        <div className="font-medium truncate">{p.name}</div>
                        {p.description ? (
                          <div className="text-xs text-muted-foreground truncate">{p.description}</div>
                        ) : null}
                      </div>
                      {joined ? (
                        <div className="flex items-center gap-1 text-green-600 text-sm">
                          <CheckCircle2 className="size-4" /> Joined
                        </div>
                      ) : (
                        <Button size="sm" disabled={joining === p.slug} onClick={() => handleJoin(p.slug)}>
                          {joining === p.slug ? 'Joining…' : 'Join'}
                        </Button>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          ) : (
            <div className="rounded-lg border bg-muted/30 p-4">
              <div className="flex items-start gap-3">
                <AlertCircle className="h-5 w-5 text-primary mt-0.5" />
                <div>
                  <div className="font-medium">No projects in this team yet</div>
                  <div className="text-sm text-muted-foreground">Create at least one project to start using Dialog for sharing updates.</div>
                </div>
              </div>
              <div className="mt-3">
                <a href="/projects">
                  <Button>
                    <Plus className="mr-2 size-4" /> Create a project
                  </Button>
                </a>
              </div>
            </div>
          )}

          {hasProjects && (
            <div className="mt-5 flex justify-end">
              <Button onClick={onNext}>
                Next
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  )

  return createPortal(body, document.body)
}
