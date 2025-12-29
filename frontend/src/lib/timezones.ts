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
    cities: ['Honolulu', 'Hilo', 'Kahului']
  },
  {
    value: 'America/Anchorage',
    label: 'Alaska Standard Time',
    offset: 'UTC-9',
    cities: ['Anchorage', 'Juneau', 'Fairbanks', 'Sitka']
  },
  {
    value: 'America/Los_Angeles',
    label: 'Pacific Standard Time',
    offset: 'UTC-8',
    cities: ['Los Angeles', 'San Francisco', 'Seattle', 'Portland', 'Las Vegas', 'San Diego']
  },
  {
    value: 'America/Denver',
    label: 'Mountain Standard Time',
    offset: 'UTC-7',
    cities: ['Denver', 'Phoenix', 'Salt Lake City', 'Albuquerque', 'Colorado Springs']
  },
  {
    value: 'America/Mexico_City',
    label: 'Central Standard Time',
    offset: 'UTC-6',
    cities: ['Mexico City', 'Guadalajara', 'Monterrey', 'Cancun']
  },
  {
    value: 'America/Chicago',
    label: 'Central Standard Time',
    offset: 'UTC-6',
    cities: ['Chicago', 'Dallas', 'Houston', 'Austin', 'Minneapolis', 'New Orleans']
  },
  {
    value: 'America/New_York',
    label: 'Eastern Standard Time',
    offset: 'UTC-5',
    cities: ['New York', 'Washington DC', 'Miami', 'Atlanta', 'Boston', 'Philadelphia']
  },
  {
    value: 'America/Toronto',
    label: 'Eastern Standard Time',
    offset: 'UTC-5',
    cities: ['Toronto', 'Montreal', 'Ottawa', 'Vancouver']
  },
  {
    value: 'America/Halifax',
    label: 'Atlantic Standard Time',
    offset: 'UTC-4',
    cities: ['Halifax', 'Bermuda', 'Puerto Rico', 'Santiago']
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
    cities: ['Sao Paulo', 'Rio de Janeiro', 'Brasilia', 'Buenos Aires', 'Santiago', 'Lima']
  },
  {
    value: 'America/Bogota',
    label: 'Colombia Time',
    offset: 'UTC-5',
    cities: ['Bogota', 'Medellin', 'Cali', 'Barranquilla']
  },
  {
    value: 'America/Caracas',
    label: 'Venezuela Time',
    offset: 'UTC-4',
    cities: ['Caracas', 'Maracaibo', 'Valencia', 'Barquisimeto']
  },
  {
    value: 'America/Guayaquil',
    label: 'Ecuador Time',
    offset: 'UTC-5',
    cities: ['Quito', 'Guayaquil', 'Cuenca']
  },
  {
    value: 'America/La_Paz',
    label: 'Bolivia Time',
    offset: 'UTC-4',
    cities: ['La Paz', 'Santa Cruz', 'Cochabamba', 'Sucre']
  },
  {
    value: 'America/Montevideo',
    label: 'Uruguay Time',
    offset: 'UTC-3',
    cities: ['Montevideo', 'Salto', 'Paysandu']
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
    cities: ['London (UK)', 'Dublin (Ireland)', 'Lisbon (Portugal)', 'Edinburgh (Scotland)', 'Manchester (UK)', 'Birmingham (UK)', 'Glasgow (Scotland)', 'Cardiff (Wales)', 'United Kingdom', 'Ireland', 'Portugal']
  },
  {
    value: 'Europe/Paris',
    label: 'Central European Time',
    offset: 'UTC+1',
    cities: ['Paris (France)', 'Berlin (Germany)', 'Rome (Italy)', 'Madrid (Spain)', 'Amsterdam (Netherlands)', 'Vienna (Austria)', 'Zurich (Switzerland)', 'Barcelona (Spain)', 'Milan (Italy)', 'Munich (Germany)', 'Cologne (Germany)', 'France', 'Germany', 'Italy', 'Spain', 'Netherlands', 'Austria', 'Switzerland']
  },
  {
    value: 'Europe/Brussels',
    label: 'Central European Time',
    offset: 'UTC+1',
    cities: ['Brussels (Belgium)', 'Luxembourg (Luxembourg)', 'Copenhagen (Denmark)', 'Oslo (Norway)', 'Stockholm (Sweden)', 'Hamburg (Germany)', 'Frankfurt (Germany)', 'Stuttgart (Germany)', 'Belgium', 'Luxembourg', 'Denmark', 'Norway', 'Sweden']
  },
  {
    value: 'Europe/Prague',
    label: 'Central European Time',
    offset: 'UTC+1',
    cities: ['Prague (Czech Republic)', 'Bratislava (Slovakia)', 'Ljubljana (Slovenia)', 'Zagreb (Croatia)', 'Sarajevo (Bosnia)', 'Czech Republic', 'Slovakia', 'Slovenia', 'Croatia', 'Bosnia']
  },
  {
    value: 'Europe/Athens',
    label: 'Eastern European Time',
    offset: 'UTC+2',
    cities: ['Athens (Greece)', 'Cairo (Egypt)', 'Helsinki (Finland)', 'Bucharest (Romania)', 'Warsaw (Poland)', 'Budapest (Hungary)', 'Tallinn (Estonia)', 'Riga (Latvia)', 'Vilnius (Lithuania)', 'Sofia (Bulgaria)', 'Belgrade (Serbia)', 'Greece', 'Egypt', 'Finland', 'Romania', 'Poland', 'Hungary', 'Estonia', 'Latvia', 'Lithuania', 'Bulgaria', 'Serbia']
  },
  {
    value: 'Europe/Moscow',
    label: 'Moscow Standard Time',
    offset: 'UTC+3',
    cities: ['Moscow', 'Istanbul', 'Nairobi', 'Johannesburg', 'Cape Town', 'Cairo']
  },
  {
    value: 'Asia/Dubai',
    label: 'Gulf Standard Time',
    offset: 'UTC+4',
    cities: ['Dubai', 'Abu Dhabi', 'Muscat', 'Kuwait City', 'Doha']
  },
  {
    value: 'Asia/Karachi',
    label: 'Pakistan Standard Time',
    offset: 'UTC+5',
    cities: ['Karachi', 'Islamabad', 'Tashkent', 'Lahore', 'Rawalpindi']
  },
  {
    value: 'Asia/Kolkata',
    label: 'India Standard Time',
    offset: 'UTC+5:30',
    cities: ['New Delhi', 'Mumbai', 'Kolkata', 'Chennai', 'Bangalore', 'Hyderabad']
  },
  {
    value: 'Asia/Kathmandu',
    label: 'Nepal Time',
    offset: 'UTC+5:45',
    cities: ['Kathmandu', 'Pokhara']
  },
  {
    value: 'Asia/Dhaka',
    label: 'Bangladesh Standard Time',
    offset: 'UTC+6',
    cities: ['Dhaka', 'Almaty', 'Chittagong', 'Khulna']
  },
  {
    value: 'Asia/Yangon',
    label: 'Myanmar Time',
    offset: 'UTC+6:30',
    cities: ['Yangon', 'Naypyidaw', 'Mandalay']
  },
  {
    value: 'Asia/Bangkok',
    label: 'Indochina Time',
    offset: 'UTC+7',
    cities: ['Bangkok', 'Hanoi', 'Jakarta', 'Ho Chi Minh City', 'Singapore', 'Kuala Lumpur']
  },
  {
    value: 'Asia/Shanghai',
    label: 'China Standard Time',
    offset: 'UTC+8',
    cities: ['Beijing', 'Shanghai', 'Hong Kong', 'Shenzhen', 'Guangzhou', 'Taipei']
  },
  {
    value: 'Asia/Tokyo',
    label: 'Japan Standard Time',
    offset: 'UTC+9',
    cities: ['Tokyo', 'Seoul', 'Osaka', 'Kyoto', 'Busan', 'Fukuoka']
  },
  {
    value: 'Australia/Sydney',
    label: 'Australian Eastern Time',
    offset: 'UTC+10',
    cities: ['Sydney', 'Melbourne', 'Brisbane', 'Perth', 'Adelaide', 'Canberra']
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
  // Get only city names (not countries) for display
  const displayCities = timezoneInfo.cities
    .filter(city => city.includes('(')) // Only cities with countries
    .map(city => city.split(' (')[0]) // Extract city name
    .slice(0, 2) // Take first 2
  
  const cityList = displayCities.length > 0 
    ? ` - ${displayCities.join(', ')}`
    : ''
  return `${timezoneInfo.label} (${timezoneInfo.offset})${cityList}`
}
