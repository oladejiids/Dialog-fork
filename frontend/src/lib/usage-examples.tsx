/**
 * Example usage of error handling, caching, and skeleton utilities
 * 
 * This file demonstrates best practices for using the cross-cutting UX utilities
 * in the Ascents Dialog frontend application.
 */

import { useState, useEffect } from 'react'
import { handleApiError, handleFetchError, withErrorHandling } from '@/lib/error-handler'
import { localCache, CACHE_KEYS, CACHE_TTL } from '@/lib/cache'
import { ProjectGridSkeleton } from '@/components/ui/skeletons'
import { toast } from 'sonner'
import { apiUrl, coerceArrayResponse } from '@/lib/api'

/**
 * Example 1: Basic error handling with toast
 */
async function exampleBasicErrorHandling() {
  try {
    const response = await fetch(apiUrl('/projects'))
    
    if (!response.ok) {
      // Automatically shows error toast
      await handleFetchError(response, {
        context: 'Loading projects',
      })
      return
    }
    
    const payload = await response.json()
    return coerceArrayResponse(payload)
  } catch (error) {
    // Handles unexpected errors
    handleApiError(error, {
      context: 'Failed to fetch projects',
      fallbackMessage: 'Unable to load projects',
    })
  }
}

/**
 * Example 2: Using withErrorHandling wrapper
 */
async function exampleWithErrorHandling() {
  const result = await withErrorHandling(
    async () => {
      const response = await fetch(apiUrl('/videos'))
      if (!response.ok) throw new Error('Failed to fetch videos')
      return response.json()
    },
    {
      context: 'Loading videos',
      showToast: true,
    }
  )
  
  // result will be null if error occurred
  if (result) {
    console.log('Videos:', result)
  }
}

/**
 * Example 3: Using cache with fetch
 */
async function exampleCachedFetch() {
  const cacheKey = CACHE_KEYS.TEAMS
  
  // Try to get from cache first
  const cached = localCache.get(cacheKey)
  if (cached) {
    return cached
  }
  
  // Fetch fresh data
  const response = await fetch(apiUrl('/teams'), { credentials: 'include' })
  if (!response.ok) {
    await handleFetchError(response, { context: 'Loading teams' })
    return []
  }
  
  const data = await response.json()
  
  // Store in cache with medium TTL (5 minutes)
  localCache.set(cacheKey, data, { ttl: CACHE_TTL.MEDIUM })
  
  return data
}

/**
 * Example 4: Using getOrFetch helper
 */
async function exampleGetOrFetch() {
  return await localCache.getOrFetch(
    CACHE_KEYS.TEAMS,
    async () => {
      const response = await fetch(apiUrl('/teams'), { credentials: 'include' })
      if (!response.ok) throw new Error('Failed to fetch teams')
      return response.json()
    },
    { ttl: CACHE_TTL.MEDIUM }
  )
}

/**
 * Example 5: Component with loading skeleton
 */
type ExampleProject = { slug: string; name: string }

function ExampleProjectList() {
  const [projects, setProjects] = useState<ExampleProject[]>([])
  const [loading, setLoading] = useState(true)
  
  useEffect(() => {
    async function loadProjects() {
      try {
        setLoading(true)
        
        // Use cache
        const data = await localCache.getOrFetch(
          'projects:all',
          async () => {
            const response = await fetch(apiUrl('/projects'), { credentials: 'include' })
            if (!response.ok) {
              await handleFetchError(response, { context: 'Loading projects' })
              throw new Error('Failed to fetch')
            }
            const payload = await response.json()
            return coerceArrayResponse<ExampleProject>(payload)
          },
          { ttl: CACHE_TTL.MEDIUM }
        )
        
        const normalized = coerceArrayResponse<ExampleProject>(data)
        setProjects(normalized)
      } catch (error) {
        handleApiError(error, {
          context: 'Loading projects',
          showToast: true,
        })
      } finally {
        setLoading(false)
      }
    }
    
    loadProjects()
  }, [])
  
  // Show skeleton while loading
  if (loading) {
    return <ProjectGridSkeleton count={8} />
  }
  
  // Render projects...
  return (
    <div>
      {projects.map((project: { slug: string; name: string }) => (
        <div key={project.slug}>{project.name}</div>
      ))}
    </div>
  )
}

/**
 * Example 6: Showing success toasts
 */
async function exampleSuccessToast() {
  try {
    const response = await fetch(apiUrl('/projects'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ name: 'New Project' }),
    })
    
    if (!response.ok) {
      await handleFetchError(response, { context: 'Creating project' })
      return
    }
    
    // Show success toast
    toast.success('Project created successfully')
    
    return response.json()
  } catch (error) {
    handleApiError(error, { context: 'Creating project' })
  }
}

/**
 * Example 7: Manual error handling without toast
 */
async function exampleManualError() {
  try {
    const response = await fetch(apiUrl('/videos/123'))
    
    if (!response.ok) {
      const errorMessage = await handleFetchError(response, {
        showToast: false, // Don't show toast
      })
      
      // Handle error manually
      console.error('Error:', errorMessage)
      return null
    }
    
    return response.json()
  } catch (error) {
    const message = handleApiError(error, { showToast: false })
    console.error('Error:', message)
    return null
  }
}

/**
 * Example 8: Clearing caches on logout or team switch
 */
function exampleCacheClear() {
  // Clear all caches
  import('@/lib/cache').then(({ clearAllCaches }) => clearAllCaches())
  
  // Or clear specific caches
  import('@/lib/cache').then(({ clearTeamCaches, clearProjectCaches }) => {
    clearTeamCaches()
    clearProjectCaches()
  })
}

export {
  exampleBasicErrorHandling,
  exampleWithErrorHandling,
  exampleCachedFetch,
  exampleGetOrFetch,
  ExampleProjectList,
  exampleSuccessToast,
  exampleManualError,
  exampleCacheClear,
}
