import { useState, useEffect, useCallback } from "react"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { apiUrl } from "@/lib/api"
import { Loader2 } from "lucide-react"

type Project = {
  slug: string
  name: string
}

type MoveVideoModalProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  videoId: string
  currentProjectSlug: string
  onSuccess?: (newProjectSlug: string) => void
}

export function MoveVideoModal({ open, onOpenChange, videoId, currentProjectSlug, onSuccess }: MoveVideoModalProps) {
  const [projects, setProjects] = useState<Project[]>([])
  const [selectedProjectSlug, setSelectedProjectSlug] = useState<string>("")
  const [loading, setLoading] = useState(false)
  const [moving, setMoving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const fetchProjects = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const response = await fetch(apiUrl('/projects?limit=200'), {
        credentials: 'include',
      })
      if (!response.ok) {
        throw new Error('Failed to fetch projects')
      }
      const data = await response.json()
      // Filter out current project
      const availableProjects = (data.items || []).filter(
        (p: Project) => p.slug !== currentProjectSlug
      )
      setProjects(availableProjects)
    } catch (err) {
      console.error('Error fetching projects:', err)
      setError('Failed to load projects')
    } finally {
      setLoading(false)
    }
  }, [currentProjectSlug])

  useEffect(() => {
    if (open) {
      fetchProjects()
    }
  }, [open, fetchProjects])

  const handleMove = async () => {
    if (!selectedProjectSlug) return

    setMoving(true)
    setError(null)
    try {
      const response = await fetch(apiUrl(`/videos/${videoId}/move`), {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        credentials: 'include',
        body: JSON.stringify({ projectSlug: selectedProjectSlug }),
      })

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({ error: 'Failed to move video' }))
        throw new Error(errorData.error || 'Failed to move video')
      }

      const data = await response.json()
      onOpenChange(false)
      setSelectedProjectSlug('')
      onSuccess?.(data.projectSlug || selectedProjectSlug)
    } catch (err) {
      console.error('Error moving video:', err)
      setError(err instanceof Error ? err.message : 'Failed to move video')
    } finally {
      setMoving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Move Video to Project</DialogTitle>
          <DialogDescription>
            Select a project to move this video to. This will update the video's project association.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 py-4">
          <div className="grid gap-2">
            <Label htmlFor="project">Destination Project</Label>
            {loading ? (
              <div className="flex items-center justify-center py-4">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </div>
            ) : projects.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No other projects available. Create a new project first.
              </p>
            ) : (
              <Select value={selectedProjectSlug} onValueChange={setSelectedProjectSlug}>
                <SelectTrigger id="project">
                  <SelectValue placeholder="Select a project" />
                </SelectTrigger>
                <SelectContent>
                  {projects.map((project) => (
                    <SelectItem key={project.slug} value={project.slug}>
                      {project.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
          {error && (
            <p className="text-sm text-destructive">{error}</p>
          )}
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => {
              onOpenChange(false)
              setSelectedProjectSlug('')
              setError(null)
            }}
            disabled={moving}
          >
            Cancel
          </Button>
          <Button
            onClick={handleMove}
            disabled={!selectedProjectSlug || moving || projects.length === 0}
          >
            {moving ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Moving...
              </>
            ) : (
              'Move Video'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
