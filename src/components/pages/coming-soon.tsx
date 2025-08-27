import { Button } from "@/components/ui/button"
import { Sparkles } from "lucide-react"
import { Link } from "react-router-dom"

export default function ComingSoon() {
  return (
    <div className="flex flex-1 flex-col p-4 pt-0">
      <div className="flex flex-1 items-center justify-center">
        <div className="w-full max-w-xl rounded-lg border bg-card p-6 text-center shadow-sm">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
            <Sparkles className="h-6 w-6 text-primary" />
          </div>
          <h1 className="text-lg font-semibold">Coming Soon</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            We’re putting the finishing touches on this section. Check back soon for fresh insights and dashboards.
          </p>
          <div className="mt-4 flex items-center justify-center gap-2">
            <Button asChild variant="outline" size="sm">
              <Link to="/">Back to Home</Link>
            </Button>
            <Button asChild size="sm">
              <Link to="/projects">Go to Projects</Link>
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
