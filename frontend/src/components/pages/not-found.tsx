import { Button } from "@/components/ui/button"
import { Link } from "react-router-dom"
import { TriangleAlert } from "lucide-react"
import { useAuth } from "@/context/AuthContext"
import { useEffect } from "react"

export default function NotFound() {
  const { isAuthenticated } = useAuth()

  // Set page title
  useEffect(() => {
    document.title = '404 - Page Not Found - Ascents Dialog'
  }, [])

  return (
    <div className="min-h-svh p-4 pt-0 grid place-items-center">
      <div className="w-full max-w-xl rounded-lg border bg-card p-6 text-center shadow-sm">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10">
            <TriangleAlert className="h-6 w-6 text-destructive" />
          </div>
          <h1 className="text-lg font-semibold">404 — Page not found</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            We couldn’t find the page you were looking for. It might have been moved, renamed, or it never existed.
          </p>
          <div className="mt-4">
            {!isAuthenticated ? (
              <Button asChild variant="outline" className="w-full">
                <Link to="/">Back to Home</Link>
              </Button>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                <Button asChild variant="outline">
                  <Link to="/">Back to Home</Link>
                </Button>
                <Button asChild>
                  <Link to="/projects">Browse Projects</Link>
                </Button>
              </div>
            )}
          </div>
        </div>
    </div>
  )
}
