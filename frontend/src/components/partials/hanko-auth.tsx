import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'

const hankoApi = import.meta.env.VITE_HANKO_API_URL as string | undefined

export default function HankoAuthInline() {
  const navigate = useNavigate()
  const ref = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!hankoApi) return
    import('@teamhanko/hanko-elements').then(({ register }) => {
      register(hankoApi).catch(() => {})
    })
  }, [])

  useEffect(() => {
    if (!hankoApi) return
    let off: (() => void) | undefined
    let mounted = true
    ;(async () => {
      try {
        const mod = await import('@teamhanko/hanko-elements')
        const HankoClass = (mod as { Hanko: new (api: string) => { onSessionCreated: (callback: () => void) => () => void } }).Hanko
        const hanko = new HankoClass(hankoApi)
        off = hanko.onSessionCreated(() => {
          if (mounted) navigate('/', { replace: true })
        })
      } catch {
        // ignore
      }
    })()
    return () => {
      mounted = false
      off?.()
    }
  }, [navigate])

  return (
    <div ref={ref} className="dark">
      <hanko-auth />
    </div>
  )
}
