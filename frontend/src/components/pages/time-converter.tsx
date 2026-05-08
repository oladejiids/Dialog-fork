import { Clock3 } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { TimeTokenBuilder } from '@/components/time/time-token-builder'

export default function TimeConverterPage() {
  return (
    <div className="flex flex-1 flex-col gap-4 p-3 sm:p-4 md:p-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-xl">
            <Clock3 className="size-5" />
            Time Converter
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            Create Discord timestamps and preview how they appear in each viewer&apos;s local timezone.
          </p>
        </CardHeader>
        <CardContent>
          <TimeTokenBuilder />
        </CardContent>
      </Card>
    </div>
  )
}
