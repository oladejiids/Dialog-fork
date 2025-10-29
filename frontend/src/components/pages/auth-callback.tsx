import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'

const hankoApi = import.meta.env.VITE_HANKO_API_URL as string | undefined

export default function AuthCallbackPage() {
  const navigate = useNavigate()
  const ref = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!hankoApi) return
    import('@teamhanko/hanko-elements').then(({ register }) => {
      register(hankoApi).catch(() => {})
    })
  }, [])

  useEffect(() => {
    const el = ref.current?.querySelector('hanko-auth') as HTMLElement | null
    if (!el) return
    const handler = () => navigate('/', { replace: true })
    el.addEventListener('onSessionCreated', handler as EventListener)
    return () => el.removeEventListener('onSessionCreated', handler as EventListener)
  }, [navigate])

  return (
    <div className="min-h-svh flex items-center justify-center p-6">
      <div ref={ref} className="w-full max-w-sm rounded-lg border p-4">
        <hanko-auth />
      </div>
    </div>
  )
}
