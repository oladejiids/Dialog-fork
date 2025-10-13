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

  console.log('[ShareResolver] Component mounted! ID:', id)

  useEffect(() => {
    if (!id) {
      navigate('/404', { replace: true })
      return
    }

    console.log('[ShareResolver] Starting resolution for share ID:', id)
    console.log('[ShareResolver] isAuthenticated:', isAuthenticated)
    console.log('[ShareResolver] profile:', profile)

    const checkAndRedirect = async () => {
      try {
        // First, resolve the share link to get resource info and team ID
        console.log('[ShareResolver] Fetching share info...')
        const response = await fetch(apiUrl(`share/${id}/info`), {
          credentials: 'include',
        })

        console.log('[ShareResolver] Share info response status:', response.status)

        if (!response.ok) {
          if (response.status === 404 || response.status === 410) {
            setError('This share link is invalid, expired, or has been revoked.')
            setChecking(false)
            return
          }
          throw new Error('Failed to resolve share link')
        }

        const shareInfo: ShareLinkInfo = await response.json()
        console.log('[ShareResolver] Share info:', shareInfo)

        // If user is authenticated, check if they have direct access
        if (isAuthenticated && profile) {
          console.log('[ShareResolver] User is authenticated, checking access')
          // Determine the project slug based on resource type
          const projectSlug = shareInfo.resourceType === 'video' 
            ? shareInfo.projectSlug 
            : shareInfo.resourceId // For projects, resourceId IS the slug
          
          console.log('[ShareResolver] Project slug:', projectSlug)
          
          if (projectSlug) {
            console.log('[ShareResolver] Checking project access for:', projectSlug)
            
            // Use the project info endpoint to check if user is a member
            const projectInfoResponse = await fetch(apiUrl(`projects/${projectSlug}/info`), {
              credentials: 'include',
            })

            console.log('[ShareResolver] Project info response status:', projectInfoResponse.status)

            if (projectInfoResponse.ok) {
              const projectInfo = await projectInfoResponse.json()
              console.log('[ShareResolver] Project info:', projectInfo)
              console.log('[ShareResolver] Current team:', profile.team?.id)

              if (projectInfo.isMember) {
                console.log('[ShareResolver] User IS a member!')
                // User has access! Check if we need to switch teams
                if (projectInfo.teamId !== profile.team?.id) {
                  // User is a member but in a different team, switch teams first
                  console.log('[ShareResolver] Switching to team:', projectInfo.teamId)
                  const switchResponse = await fetch(apiUrl('/teams/switch'), {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    credentials: 'include',
                    body: JSON.stringify({ teamId: projectInfo.teamId }),
                  })

                  console.log('[ShareResolver] Switch response status:', switchResponse.status)

                  if (switchResponse.ok) {
                    // Team switched successfully, redirect to native page
                    console.log('[ShareResolver] Team switched, redirecting to native page')
                    if (shareInfo.resourceType === 'video') {
                      const redirectUrl = `/projects/${projectSlug}/${shareInfo.resourceId}`
                      console.log('[ShareResolver] Redirecting to:', redirectUrl)
                      window.location.href = redirectUrl
                    } else {
                      const redirectUrl = `/projects/${projectSlug}`
                      console.log('[ShareResolver] Redirecting to:', redirectUrl)
                      window.location.href = redirectUrl
                    }
                    return
                  } else {
                    console.log('[ShareResolver] Team switch failed')
                  }
                } else {
                  // Already on the correct team, redirect directly
                  console.log('[ShareResolver] Already on correct team, redirecting to native page')
                  if (shareInfo.resourceType === 'video') {
                    const redirectUrl = `/projects/${projectSlug}/${shareInfo.resourceId}`
                    console.log('[ShareResolver] Redirecting to:', redirectUrl)
                    navigate(redirectUrl, { replace: true })
                  } else {
                    const redirectUrl = `/projects/${projectSlug}`
                    console.log('[ShareResolver] Redirecting to:', redirectUrl)
                    navigate(redirectUrl, { replace: true })
                  }
                  return
                }
              } else {
                console.log('[ShareResolver] User is NOT a member')
              }
            } else {
              console.log('[ShareResolver] Project info request failed')
            }
          } else {
            console.log('[ShareResolver] No project slug available')
          }
        } else {
          console.log('[ShareResolver] User is not authenticated or profile not loaded')
        }

        // User is not authenticated or not a team member
        // Redirect to public shared view
        console.log('[ShareResolver] Redirecting to public share view')
        if (shareInfo.resourceType === 'video') {
          const redirectUrl = `/shared/video/${id}`
          console.log('[ShareResolver] Redirecting to:', redirectUrl)
          navigate(redirectUrl, { replace: true })
        } else {
          const redirectUrl = `/shared/project/${id}`
          console.log('[ShareResolver] Redirecting to:', redirectUrl)
          navigate(redirectUrl, { replace: true })
        }
      } catch (err) {
        console.error('[ShareResolver] Error:', err)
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
