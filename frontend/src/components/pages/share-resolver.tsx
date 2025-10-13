"use client"
import { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { apiUrl } from '@/lib/api'
import { Loader2 } from 'lucide-react'

type ShareLinkInfo = {
  id: string
  resourceType: 'video' | 'project'
  resourceId: string
  teamId: string
  projectSlug?: string
}

export default function ShareResolver() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { isAuthenticated, profile } = useAuth()
  const [checking, setChecking] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!id) {
      navigate('/404', { replace: true })
      return
    }

    const checkAndRedirect = async () => {
      try {
        // First, resolve the share link to get resource info and team ID
        const response = await fetch(apiUrl(`share/${id}/info`), {
          credentials: 'include',
        })

        if (!response.ok) {
          if (response.status === 404 || response.status === 410) {
            setError('This share link is invalid, expired, or has been revoked.')
            setChecking(false)
            return
          }
          throw new Error('Failed to resolve share link')
        }

        const shareInfo: ShareLinkInfo = await response.json()

        // If user is authenticated, check if they're a member of the team
        if (isAuthenticated && profile) {
          // Check if user's current team matches the share link's team
          const isSameTeam = profile.team?.id === shareInfo.teamId

          if (isSameTeam) {
            // User is already in the right team, redirect to native page
            if (shareInfo.resourceType === 'video') {
              if (shareInfo.projectSlug) {
                navigate(`/projects/${shareInfo.projectSlug}/${shareInfo.resourceId}`, { replace: true })
              } else {
                // Fallback if projectSlug is missing
                navigate(`/shared/video/${id}`, { replace: true })
              }
            } else {
              navigate(`/projects/${shareInfo.resourceId}`, { replace: true })
            }
            return
          }

          // Check if user is a member of the share link's team
          const teamsResponse = await fetch(apiUrl('/teams'), {
            credentials: 'include',
          })

          if (teamsResponse.ok) {
            const teams = await teamsResponse.json()
            const isMember = teams.some((team: { id: string }) => team.id === shareInfo.teamId)

            if (isMember) {
              // User is a member but in a different team, switch teams
              const switchResponse = await fetch(apiUrl('/teams/switch'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({ teamId: shareInfo.teamId }),
              })

              if (switchResponse.ok) {
                // Team switched successfully, reload to update context
                // Then redirect to the native page
                if (shareInfo.resourceType === 'video') {
                  if (shareInfo.projectSlug) {
                    window.location.href = `/projects/${shareInfo.projectSlug}/${shareInfo.resourceId}`
                  } else {
                    window.location.href = `/shared/video/${id}`
                  }
                } else {
                  window.location.href = `/projects/${shareInfo.resourceId}`
                }
                return
              }
            }
          }
        }

        // User is not authenticated or not a team member
        // Redirect to public shared view
        if (shareInfo.resourceType === 'video') {
          navigate(`/shared/video/${id}`, { replace: true })
        } else {
          navigate(`/shared/project/${id}`, { replace: true })
        }
      } catch (err) {
        console.error('Share link resolution error:', err)
        setError('Failed to load shared content. Please try again.')
        setChecking(false)
      }
    }

    checkAndRedirect()
  }, [id, isAuthenticated, profile, navigate])

  if (error) {
    return (
      <div className="flex min-h-svh items-center justify-center p-4">
        <div className="w-full max-w-md rounded-lg border bg-card p-6 text-center">
          <div className="mb-4 text-destructive text-lg font-medium">
            Unable to Access Shared Content
          </div>
          <div className="text-sm text-muted-foreground mb-4">
            {error}
          </div>
          <button
            onClick={() => navigate('/')}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Go Home
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-h-svh items-center justify-center p-4">
      <div className="flex flex-col items-center gap-4 text-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <div className="text-sm text-muted-foreground">
          {checking ? 'Loading shared content...' : 'Redirecting...'}
        </div>
      </div>
    </div>
  )
}
