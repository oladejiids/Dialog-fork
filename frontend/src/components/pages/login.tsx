import HankoAuthInline from "@/components/partials/hanko-auth"
import { useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'

export default function LoginPage() {
  const { isAuthenticated } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  // Set page title
  useEffect(() => {
    document.title = 'Login - Ascents Dialog'
  }, [])

  useEffect(() => {
    if (isAuthenticated) {
      const redirect = searchParams.get('redirect')
      navigate(redirect || '/', { replace: true })
    }
  }, [isAuthenticated, navigate, searchParams])

  return (
    <div className="bg flex min-h-svh flex-col items-center justify-center gap-6 p-6 md:p-10">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <a href="#" className="flex items-center gap-2 self-center font-medium">
          <img src="/assets/favicon.png" alt="Ascents Dialog" className="size-6" />
          Ascents Dialog
        </a>
  <HankoAuthInline />
      </div>
    </div>
  )
}
