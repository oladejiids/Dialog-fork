import { useState } from 'react'
import { Clock3 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { DiscordTimestampStyle } from '@/lib/discord-timestamp'
import { cn } from '@/lib/utils'
import { TimeTokenBuilder } from '@/components/time/time-token-builder'

interface TimeInsertPopoverProps {
  onInsert: (token: string) => void
  defaultStyle?: DiscordTimestampStyle
  defaultTimezone?: string
  buttonClassName?: string
  contentClassName?: string
}

export function TimeInsertPopover({
  onInsert,
  defaultStyle = 'R',
  defaultTimezone,
  buttonClassName,
  contentClassName,
}: TimeInsertPopoverProps) {
  const [open, setOpen] = useState(false)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={cn('h-8 w-8', buttonClassName)}
          title="Insert Discord time"
        >
          <Clock3 className="size-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className={cn('w-[380px] space-y-2', contentClassName)} align="end">
        <div>
          <h4 className="text-sm font-semibold">Insert Time</h4>
          <p className="text-xs text-muted-foreground">
            Generates Discord-style timestamps that display locally for each user.
          </p>
        </div>
        <TimeTokenBuilder
          defaultStyle={defaultStyle}
          defaultTimezone={defaultTimezone}
          onInsert={(token) => {
            onInsert(token)
            setOpen(false)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}
