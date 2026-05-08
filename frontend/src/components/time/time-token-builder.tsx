import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { DiscordTimeText } from '@/components/time/discord-time-text'
import {
  DISCORD_TIMESTAMP_STYLE_OPTIONS,
  type DiscordTimestampStyle,
  buildDiscordTimestampToken,
  getCurrentDateTimeLocalInTimezone,
  wallClockInTimezoneToUnixSeconds,
} from '@/lib/discord-timestamp'
import { getUserTimezone } from '@/lib/timezone'
import { STANDARD_TIMEZONES, formatTimezoneDisplay } from '@/lib/timezones'
import { cn } from '@/lib/utils'

interface TimeTokenBuilderProps {
  onInsert?: (token: string) => void
  defaultStyle?: DiscordTimestampStyle
  defaultTimezone?: string
  className?: string
}

export function TimeTokenBuilder({
  onInsert,
  defaultStyle = 'R',
  defaultTimezone,
  className,
}: TimeTokenBuilderProps) {
  const splitDateTimeLocal = (value: string): { date: string; time: string } => {
    const [datePart, timePart] = String(value || '').split('T')
    return {
      date: datePart || '',
      time: (timePart || '').slice(0, 5),
    }
  }

  const fallbackTimezone = useMemo(() => defaultTimezone ?? getUserTimezone(), [defaultTimezone])
  const [style, setStyle] = useState<DiscordTimestampStyle>(defaultStyle)
  const [timezone, setTimezone] = useState(fallbackTimezone)
  const initialDateTime = useMemo(
    () => splitDateTimeLocal(getCurrentDateTimeLocalInTimezone(fallbackTimezone)),
    [fallbackTimezone],
  )
  const [datePart, setDatePart] = useState(initialDateTime.date)
  const [timePart, setTimePart] = useState(initialDateTime.time)

  useEffect(() => {
    setStyle(defaultStyle)
  }, [defaultStyle])

  useEffect(() => {
    setTimezone(fallbackTimezone)
  }, [fallbackTimezone])

  useEffect(() => {
    if (!datePart || !timePart) {
      const next = splitDateTimeLocal(getCurrentDateTimeLocalInTimezone(timezone))
      setDatePart(next.date)
      setTimePart(next.time)
    }
  }, [datePart, timePart, timezone])

  const timezoneOptions = useMemo(() => {
    if (STANDARD_TIMEZONES.some((candidate) => candidate.value === timezone)) {
      return STANDARD_TIMEZONES
    }

    return [
      {
        value: timezone,
        label: timezone,
        offset: '',
        cities: [],
      },
      ...STANDARD_TIMEZONES,
    ]
  }, [timezone])

  const dateTimeLocal = useMemo(() => {
    if (!datePart || !timePart) return ''
    return `${datePart}T${timePart}`
  }, [datePart, timePart])

  const unixSeconds = useMemo(
    () => wallClockInTimezoneToUnixSeconds(dateTimeLocal, timezone),
    [dateTimeLocal, timezone],
  )

  const token = useMemo(() => {
    if (unixSeconds === null) return ''
    return buildDiscordTimestampToken(unixSeconds, style)
  }, [style, unixSeconds])

  const disabled = !token

  const handleCopy = async () => {
    if (!token) return
    try {
      await navigator.clipboard.writeText(token)
      toast.success('Timestamp token copied')
    } catch (error) {
      console.error('Failed to copy timestamp token:', error)
      toast.error('Unable to copy token')
    }
  }

  return (
    <div className={cn('space-y-3', className)}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label className="text-xs">Date</Label>
          <Input type="date" value={datePart} onChange={(event) => setDatePart(event.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">Time</Label>
          <Input type="time" step={60} value={timePart} onChange={(event) => setTimePart(event.target.value)} />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label className="text-xs">Style</Label>
          <Select value={style} onValueChange={(value) => setStyle(value as DiscordTimestampStyle)}>
            <SelectTrigger>
              <SelectValue placeholder="Choose style" />
            </SelectTrigger>
            <SelectContent>
              {DISCORD_TIMESTAMP_STYLE_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.value} - {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs">Timezone</Label>
        <Select value={timezone} onValueChange={setTimezone}>
          <SelectTrigger>
            <SelectValue placeholder="Choose timezone" />
          </SelectTrigger>
          <SelectContent className="max-h-80">
            {timezoneOptions.map((candidate) => (
              <SelectItem key={candidate.value} value={candidate.value}>
                {candidate.offset ? formatTimezoneDisplay(candidate) : candidate.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs">Token</Label>
        <div className="rounded-md border bg-muted/30 px-3 py-2 font-mono text-xs">
          {token || 'Invalid date/time for selected timezone'}
        </div>
      </div>

      {token && (
        <div className="space-y-1.5">
          <Label className="text-xs">Preview (local to viewer)</Label>
          <div className="rounded-md border bg-background px-3 py-2 text-sm">
            <DiscordTimeText text={token} />
          </div>
        </div>
      )}

      <div className="flex items-center justify-end gap-2">
        <Button type="button" variant="outline" onClick={handleCopy} disabled={disabled}>
          Copy Token
        </Button>
        {onInsert && (
          <Button type="button" onClick={() => token && onInsert(token)} disabled={disabled}>
            Insert
          </Button>
        )}
      </div>
    </div>
  )
}
