/**
 * Timezone utilities for handling UTC timestamps from the backend
 */

/**
 * Get the user's timezone from the browser
 * @returns Timezone string (e.g., "America/New_York", "Europe/London")
 */
export function getUserTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone
}

/**
 * Convert a UTC timestamp string to the user's local Date object
 * The browser automatically handles the conversion when parsing ISO strings
 * @param utcTimestamp - ISO 8601 UTC timestamp string from backend
 * @returns Date object in user's local timezone
 */
export function utcToLocalDate(utcTimestamp: string): Date {
  return new Date(utcTimestamp)
}

/**
 * Format a UTC timestamp to user's local time string
 * @param utcTimestamp - ISO 8601 UTC timestamp string from backend
 * @param formatString - date-fns format string (e.g., 'MMM d, HH:mm')
 * @returns Formatted string in user's local timezone
 */
export function formatUTCToLocal(
  utcTimestamp: string,
  formatString: string = 'MMM d, HH:mm'
): string {
  const localDate = utcToLocalDate(utcTimestamp)
  // Use Intl.DateTimeFormat for proper locale formatting
  const options: Intl.DateTimeFormatOptions = {}
  
  if (formatString.includes('MMM')) {
    options.month = 'short'
  }
  if (formatString.includes('d')) {
    options.day = 'numeric'
  }
  if (formatString.includes('HH:mm')) {
    options.hour = '2-digit'
    options.minute = '2-digit'
    options.hour12 = false
  }
  
  return new Intl.DateTimeFormat('en-US', options).format(localDate)
}

/**
 * Get timezone offset string (e.g., "GMT+5:30", "GMT-8:00")
 * @returns Timezone offset string
 */
export function getTimezoneOffset(): string {
  const offset = -new Date().getTimezoneOffset()
  const hours = Math.floor(Math.abs(offset) / 60)
  const minutes = Math.abs(offset) % 60
  const sign = offset >= 0 ? '+' : '-'
  return `GMT${sign}${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

/**
 * Check if a date string is today in the user's timezone
 * @param dateString - ISO date string
 * @returns boolean
 */
export function isToday(dateString: string): boolean {
  const date = utcToLocalDate(dateString)
  const today = new Date()
  return (
    date.getDate() === today.getDate() &&
    date.getMonth() === today.getMonth() &&
    date.getFullYear() === today.getFullYear()
  )
}

/**
 * Convert local time to UTC for sending to backend
 * @param localDate - Local Date object
 * @returns ISO 8601 UTC timestamp string
 */
export function localToUTC(localDate: Date): string {
  return localDate.toISOString()
}
