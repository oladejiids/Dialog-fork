import { GalleryVerticalEnd } from "lucide-react"

import HankoAuthInline from "@/components/partials/hanko-auth"
import { useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'

export default function LoginPage() {
  const { isAuthenticated } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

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
          <div className="bg-primary text-primary-foreground flex size-6 items-center justify-center rounded-md">
            <GalleryVerticalEnd className="size-4" />
          </div>
          Ascents Dialog
        </a>
  <HankoAuthInline />
      </div>
    </div>
  )
}
