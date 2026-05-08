export type DiscordTimestampStyle = 't' | 'T' | 'd' | 'D' | 'f' | 'F' | 'R'

export interface ParsedDiscordTimestampToken {
  raw: string
  unixSeconds: number
  style: DiscordTimestampStyle
}

export type DiscordTimestampTextSegment =
  | { type: 'text'; value: string }
  | { type: 'timestamp'; token: ParsedDiscordTimestampToken }

const TOKEN_REGEX = /<t:(-?\d{1,13})(?::([A-Za-z]))?>/g
const TOKEN_EXACT_REGEX = /^<t:(-?\d{1,13})(?::([A-Za-z]))?>$/

const STYLE_SET = new Set<DiscordTimestampStyle>(['t', 'T', 'd', 'D', 'f', 'F', 'R'])

const styleLabels: Record<DiscordTimestampStyle, string> = {
  t: 'Short Time',
  T: 'Long Time',
  d: 'Short Date',
  D: 'Long Date',
  f: 'Short Date/Time',
  F: 'Long Date/Time',
  R: 'Relative',
}

const formatterCache = new Map<string, Intl.DateTimeFormat>()

function normalizeStyle(style?: string): DiscordTimestampStyle | null {
  if (!style) return 'f'
  if (style === 'r') return 'R'
  if (!STYLE_SET.has(style as DiscordTimestampStyle)) return null
  return style as DiscordTimestampStyle
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

function getZonedFormatter(timeZone: string): Intl.DateTimeFormat {
  const key = `${timeZone}:h23`
  const existing = formatterCache.get(key)
  if (existing) return existing

  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })
  formatterCache.set(key, formatter)
  return formatter
}

function getZonedDateParts(date: Date, timeZone: string): {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
} {
  const parts = getZonedFormatter(timeZone).formatToParts(date)
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))

  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
    second: Number(values.second),
  }
}

function parseDateTimeLocalInput(value: string): {
  year: number
  month: number
  day: number
  hour: number
  minute: number
} | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value.trim())
  if (!match) return null

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hour = Number(match[4])
  const minute = Number(match[5])

  if (month < 1 || month > 12) return null
  if (day < 1 || day > 31) return null
  if (hour < 0 || hour > 23) return null
  if (minute < 0 || minute > 59) return null

  return { year, month, day, hour, minute }
}

function formatAbsoluteTimestamp(
  unixSeconds: number,
  style: Exclude<DiscordTimestampStyle, 'R'>,
  locale?: string,
): string {
  const date = new Date(unixSeconds * 1000)
  const optionsByStyle: Record<
    Exclude<DiscordTimestampStyle, 'R'>,
    Intl.DateTimeFormatOptions
  > = {
    t: { hour: 'numeric', minute: '2-digit' },
    T: { hour: 'numeric', minute: '2-digit', second: '2-digit' },
    d: { year: 'numeric', month: '2-digit', day: '2-digit' },
    D: { year: 'numeric', month: 'long', day: 'numeric' },
    f: { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' },
    F: {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    },
  }

  return new Intl.DateTimeFormat(locale, optionsByStyle[style]).format(date)
}

function formatRelativeFromNow(unixSeconds: number, locale?: string, nowMs?: number): string {
  const now = nowMs ?? Date.now()
  const diffSeconds = Math.round(unixSeconds - now / 1000)
  if (Math.abs(diffSeconds) < 5) return 'now'

  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  const abs = Math.abs(diffSeconds)

  if (abs < 60) return rtf.format(diffSeconds, 'second')

  const diffMinutes = Math.round(diffSeconds / 60)
  if (Math.abs(diffMinutes) < 60) return rtf.format(diffMinutes, 'minute')

  const diffHours = Math.round(diffMinutes / 60)
  if (Math.abs(diffHours) < 24) return rtf.format(diffHours, 'hour')

  const diffDays = Math.round(diffHours / 24)
  if (Math.abs(diffDays) < 7) return rtf.format(diffDays, 'day')

  const diffWeeks = Math.round(diffDays / 7)
  if (Math.abs(diffWeeks) < 5) return rtf.format(diffWeeks, 'week')

  const diffMonths = Math.round(diffDays / 30.4375)
  if (Math.abs(diffMonths) < 12) return rtf.format(diffMonths, 'month')

  const diffYears = Math.round(diffDays / 365.25)
  return rtf.format(diffYears, 'year')
}

export const DISCORD_TIMESTAMP_STYLE_OPTIONS: Array<{
  value: DiscordTimestampStyle
  label: string
}> = (['R', 't', 'T', 'd', 'D', 'f', 'F'] as DiscordTimestampStyle[]).map((style) => ({
  value: style,
  label: styleLabels[style],
}))

export function parseDiscordTimestampToken(raw: string): ParsedDiscordTimestampToken | null {
  const match = TOKEN_EXACT_REGEX.exec(raw.trim())
  if (!match) return null

  const unixSeconds = Number(match[1])
  const style = normalizeStyle(match[2])
  if (!Number.isFinite(unixSeconds) || !Number.isInteger(unixSeconds) || style === null) {
    return null
  }

  return {
    raw: match[0],
    unixSeconds,
    style,
  }
}

export function splitDiscordTimestampText(text: string): DiscordTimestampTextSegment[] {
  if (!text) return [{ type: 'text', value: '' }]

  const segments: DiscordTimestampTextSegment[] = []
  TOKEN_REGEX.lastIndex = 0

  let lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = TOKEN_REGEX.exec(text)) !== null) {
    const start = match.index
    const end = TOKEN_REGEX.lastIndex
    const raw = match[0]

    if (start > lastIndex) {
      segments.push({ type: 'text', value: text.slice(lastIndex, start) })
    }

    const parsed = parseDiscordTimestampToken(raw)
    if (parsed) {
      segments.push({ type: 'timestamp', token: parsed })
    } else {
      segments.push({ type: 'text', value: raw })
    }

    lastIndex = end
  }

  if (lastIndex < text.length) {
    segments.push({ type: 'text', value: text.slice(lastIndex) })
  }

  return segments
}

export function buildDiscordTimestampToken(
  unixSeconds: number,
  style: DiscordTimestampStyle = 'R',
): string {
  return `<t:${Math.trunc(unixSeconds)}:${style}>`
}

export function wallClockInTimezoneToUnixSeconds(
  dateTimeLocal: string,
  timeZone: string,
): number | null {
  const desired = parseDateTimeLocalInput(dateTimeLocal)
  if (!desired) return null

  try {
    let guessMs = Date.UTC(
      desired.year,
      desired.month - 1,
      desired.day,
      desired.hour,
      desired.minute,
      0,
      0,
    )

    for (let i = 0; i < 6; i += 1) {
      const zoned = getZonedDateParts(new Date(guessMs), timeZone)
      const desiredAsUtcMs = Date.UTC(
        desired.year,
        desired.month - 1,
        desired.day,
        desired.hour,
        desired.minute,
        0,
        0,
      )
      const zonedAsUtcMs = Date.UTC(
        zoned.year,
        zoned.month - 1,
        zoned.day,
        zoned.hour,
        zoned.minute,
        0,
        0,
      )
      const diffMinutes = Math.round((desiredAsUtcMs - zonedAsUtcMs) / 60000)
      if (diffMinutes === 0) {
        break
      }
      guessMs += diffMinutes * 60000
    }

    const check = getZonedDateParts(new Date(guessMs), timeZone)
    const matches =
      check.year === desired.year &&
      check.month === desired.month &&
      check.day === desired.day &&
      check.hour === desired.hour &&
      check.minute === desired.minute

    if (!matches) {
      return null
    }

    return Math.floor(guessMs / 1000)
  } catch {
    return null
  }
}

export function getCurrentDateTimeLocalInTimezone(timeZone: string): string {
  try {
    const now = getZonedDateParts(new Date(), timeZone)
    return `${now.year}-${pad2(now.month)}-${pad2(now.day)}T${pad2(now.hour)}:${pad2(now.minute)}`
  } catch {
    const now = new Date()
    return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}T${pad2(now.getHours())}:${pad2(now.getMinutes())}`
  }
}

export function formatDiscordTimestampToken(
  token: ParsedDiscordTimestampToken,
  options?: { locale?: string; nowMs?: number },
): string {
  if (token.style === 'R') {
    return formatRelativeFromNow(token.unixSeconds, options?.locale, options?.nowMs)
  }
  return formatAbsoluteTimestamp(token.unixSeconds, token.style, options?.locale)
}

export function formatDiscordTimestampTooltip(
  unixSeconds: number,
  options?: { locale?: string; timeZone?: string },
): string {
  return new Intl.DateTimeFormat(options?.locale, {
    dateStyle: 'full',
    timeStyle: 'long',
    timeZone: options?.timeZone,
  }).format(new Date(unixSeconds * 1000))
}
