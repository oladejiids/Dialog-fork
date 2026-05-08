import type { ReactNode } from 'react'
import { Children, useEffect, useMemo, useState } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  formatDiscordTimestampToken,
  formatDiscordTimestampTooltip,
  splitDiscordTimestampText,
} from '@/lib/discord-timestamp'
import { cn } from '@/lib/utils'

interface DiscordTimeTextProps {
  text: string
  className?: string
  plainTextRenderer?: (text: string) => ReactNode
}

export function renderMarkdownChildrenWithDiscordTimes(children: ReactNode): ReactNode {
  return Children.toArray(children).map((child, idx) =>
    typeof child === 'string' ? <DiscordTimeText key={`discord-time-${idx}`} text={child} /> : child,
  )
}

export function DiscordTimeText({ text, className, plainTextRenderer }: DiscordTimeTextProps) {
  const segments = useMemo(() => splitDiscordTimestampText(text), [text])
  const hasRelativeTokens = useMemo(
    () => segments.some((segment) => segment.type === 'timestamp' && segment.token.style === 'R'),
    [segments],
  )
  const [nowMs, setNowMs] = useState(() => Date.now())

  useEffect(() => {
    if (!hasRelativeTokens) return
    const intervalId = window.setInterval(() => setNowMs(Date.now()), 30000)
    return () => window.clearInterval(intervalId)
  }, [hasRelativeTokens])

  return (
    <span className={className}>
      {segments.map((segment, idx) => {
        if (segment.type === 'text') {
          if (!segment.value) return null
          if (plainTextRenderer) {
            return <span key={`discord-plain-${idx}`}>{plainTextRenderer(segment.value)}</span>
          }
          return <span key={`discord-plain-${idx}`}>{segment.value}</span>
        }

        const display = formatDiscordTimestampToken(segment.token, { nowMs })
        const tooltip = formatDiscordTimestampTooltip(segment.token.unixSeconds)
        return (
          <Tooltip key={`discord-token-${idx}`}>
            <TooltipTrigger asChild>
              <span
                className={cn(
                  'inline-flex items-center rounded-md bg-muted px-1.5 py-0.5 align-baseline text-xs font-medium text-foreground',
                )}
              >
                {display}
              </span>
            </TooltipTrigger>
            <TooltipContent sideOffset={6}>{tooltip}</TooltipContent>
          </Tooltip>
        )
      })}
    </span>
  )
}
