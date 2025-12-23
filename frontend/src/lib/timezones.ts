// Standard timezones similar to Linux system timezone picker
export interface TimezoneInfo {
  value: string // IANA timezone identifier
  label: string // Display name
  offset: string // UTC offset
  cities: string[] // Major cities in this timezone
}

export const STANDARD_TIMEZONES: TimezoneInfo[] = [
  {
    value: 'Pacific/Honolulu',
    label: 'Hawaii Standard Time',
    offset: 'UTC-10',
    cities: ['Honolulu', 'Hilo']
  },
  {
    value: 'America/Anchorage',
    label: 'Alaska Standard Time',
    offset: 'UTC-9',
    cities: ['Anchorage', 'Juneau']
  },
  {
    value: 'America/Los_Angeles',
    label: 'Pacific Standard Time',
    offset: 'UTC-8',
    cities: ['Los Angeles', 'San Francisco', 'Seattle']
  },
  {
    value: 'America/Denver',
    label: 'Mountain Standard Time',
    offset: 'UTC-7',
    cities: ['Denver', 'Phoenix', 'Salt Lake City']
  },
  {
    value: 'America/Chicago',
    label: 'Central Standard Time',
    offset: 'UTC-6',
    cities: ['Chicago', 'Dallas', 'Houston']
  },
  {
    value: 'America/New_York',
    label: 'Eastern Standard Time',
    offset: 'UTC-5',
    cities: ['New York', 'Washington DC', 'Miami']
  },
  {
    value: 'America/Halifax',
    label: 'Atlantic Standard Time',
    offset: 'UTC-4',
    cities: ['Halifax', 'Bermuda']
  },
  {
    value: 'America/St_Johns',
    label: 'Newfoundland Standard Time',
    offset: 'UTC-3:30',
    cities: ['St. John\'s']
  },
  {
    value: 'America/Sao_Paulo',
    label: 'Brasilia Time',
    offset: 'UTC-3',
    cities: ['Sao Paulo', 'Rio de Janeiro', 'Brasilia']
  },
  {
    value: 'Atlantic/Cape_Verde',
    label: 'Cape Verde Time',
    offset: 'UTC-1',
    cities: ['Praia']
  },
  {
    value: 'Europe/London',
    label: 'Greenwich Mean Time',
    offset: 'UTC+0',
    cities: ['London', 'Dublin', 'Lisbon']
  },
  {
    value: 'Europe/Paris',
    label: 'Central European Time',
    offset: 'UTC+1',
    cities: ['Paris', 'Berlin', 'Rome']
  },
  {
    value: 'Europe/Athens',
    label: 'Eastern European Time',
    offset: 'UTC+2',
    cities: ['Athens', 'Cairo', 'Helsinki']
  },
  {
    value: 'Europe/Moscow',
    label: 'Moscow Standard Time',
    offset: 'UTC+3',
    cities: ['Moscow', 'Istanbul', 'Nairobi']
  },
  {
    value: 'Asia/Dubai',
    label: 'Gulf Standard Time',
    offset: 'UTC+4',
    cities: ['Dubai', 'Abu Dhabi', 'Muscat']
  },
  {
    value: 'Asia/Karachi',
    label: 'Pakistan Standard Time',
    offset: 'UTC+5',
    cities: ['Karachi', 'Islamabad', 'Tashkent']
  },
  {
    value: 'Asia/Kolkata',
    label: 'India Standard Time',
    offset: 'UTC+5:30',
    cities: ['New Delhi', 'Mumbai', 'Kolkata']
  },
  {
    value: 'Asia/Kathmandu',
    label: 'Nepal Time',
    offset: 'UTC+5:45',
    cities: ['Kathmandu']
  },
  {
    value: 'Asia/Dhaka',
    label: 'Bangladesh Standard Time',
    offset: 'UTC+6',
    cities: ['Dhaka', 'Almaty']
  },
  {
    value: 'Asia/Yangon',
    label: 'Myanmar Time',
    offset: 'UTC+6:30',
    cities: ['Yangon', 'Naypyidaw']
  },
  {
    value: 'Asia/Bangkok',
    label: 'Indochina Time',
    offset: 'UTC+7',
    cities: ['Bangkok', 'Hanoi', 'Jakarta']
  },
  {
    value: 'Asia/Shanghai',
    label: 'China Standard Time',
    offset: 'UTC+8',
    cities: ['Beijing', 'Shanghai', 'Hong Kong']
  },
  {
    value: 'Asia/Tokyo',
    label: 'Japan Standard Time',
    offset: 'UTC+9',
    cities: ['Tokyo', 'Seoul', 'Osaka']
  },
  {
    value: 'Australia/Sydney',
    label: 'Australian Eastern Time',
    offset: 'UTC+10',
    cities: ['Sydney', 'Melbourne', 'Brisbane']
  },
  {
    value: 'Pacific/Auckland',
    label: 'New Zealand Standard Time',
    offset: 'UTC+12',
    cities: ['Auckland', 'Wellington']
  }
]

// Get timezone info by value
export function getTimezoneInfo(value: string): TimezoneInfo | undefined {
  return STANDARD_TIMEZONES.find(tz => tz.value === value)
}

// Get current browser timezone info
export function getCurrentTimezoneInfo(): TimezoneInfo {
  const browserTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const found = STANDARD_TIMEZONES.find(tz => tz.value === browserTimezone)
  
  if (found) {
    return found
  }

  // Fallback to calculating offset
  const now = new Date()
  const offset = -now.getTimezoneOffset() / 60
  const sign = offset >= 0 ? '+' : '-'
  const absOffset = Math.abs(offset)
  const hours = Math.floor(absOffset)
  const minutes = (absOffset - hours) * 60
  const offsetStr = minutes === 0 
    ? `UTC${sign}${hours}`
    : `UTC${sign}${hours}:${minutes.toString().padStart(2, '0')}`

  return {
    value: browserTimezone,
    label: 'Local Time',
    offset: offsetStr,
    cities: []
  }
}

// Format timezone for display
export function formatTimezoneDisplay(timezoneInfo: TimezoneInfo): string {
  const cityList = timezoneInfo.cities.length > 0 
    ? ` - ${timezoneInfo.cities.slice(0, 2).join(', ')}`
    : ''
  return `${timezoneInfo.label} (${timezoneInfo.offset})${cityList}`
}
