import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'

/**
 * Custom hook that redirects unauthenticated users to the login page.
 * Use this in any component that requires authentication.
 * 
 * @example
 * ```tsx
 * function ProtectedPage() {
 *   useRequireAuth()
 *   // Rest of your component logic
 * }
 * ```
 */
export function useRequireAuth() {
  const { isAuthenticated, loading } = useAuth()
  const navigate = useNavigate()

  useEffect(() => {
    if (!loading && !isAuthenticated) {
      navigate('/login', { replace: true })
    }
  }, [loading, isAuthenticated, navigate])

  return { isAuthenticated, loading }
}
