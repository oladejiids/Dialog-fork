import * as React from 'react'
import { format } from 'date-fns'
import { CalendarIcon, Clock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { Input } from '@/components/ui/input'

interface DateTimePickerProps {
  date?: Date
  onDateChange: (date: Date) => void
  placeholder?: string
  showTime?: boolean
  disabled?: boolean
  presetType?: 'start' | 'end' // 'start' shows future times, 'end' shows durations
  startDate?: Date // Required when presetType is 'end' to calculate duration
}

export function DateTimePicker({
  date,
  onDateChange,
  placeholder = 'Pick a date',
  showTime = true,
  disabled = false,
  presetType,
  startDate,
}: DateTimePickerProps) {
  const [time, setTime] = React.useState<string>(
    date ? format(date, 'HH:mm') : '09:00'
  )

  React.useEffect(() => {
    if (date) {
      setTime(format(date, 'HH:mm'))
    }
  }, [date])

  const handleDateSelect = (newDate: Date | undefined) => {
    if (!newDate) return

    if (showTime && time) {
      const [hours, minutes] = time.split(':').map(Number)
      newDate.setHours(hours, minutes, 0, 0)
    }

    onDateChange(newDate)
  }

  const handleTimeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newTime = e.target.value
    setTime(newTime)

    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(newTime)
    if (date && match) {
      const [hours, minutes] = match.slice(1).map(Number)
      const newDate = new Date(date)
      newDate.setHours(hours, minutes, 0, 0)
      onDateChange(newDate)
    }
  }

  const displayValue = date
    ? showTime
      ? format(date, 'MMM dd, yyyy HH:mm')
      : format(date, 'MMM dd, yyyy')
    : placeholder

  const handlePreset = (preset: string) => {
    const now = new Date()
    let newDate: Date

    if (presetType === 'start') {
      // Preset for start time: set absolute future times
      newDate = new Date(now)
      switch (preset) {
        case 'in-15min':
          newDate.setMinutes(now.getMinutes() + 15)
          break
        case 'in-30min':
          newDate.setMinutes(now.getMinutes() + 30)
          break
        case 'in-1hr':
          newDate.setHours(now.getHours() + 1)
          break
        case 'in-2hrs':
          newDate.setHours(now.getHours() + 2)
          break
        case 'in-4hrs':
          newDate.setHours(now.getHours() + 4)
          break
        case 'tomorrow':
          newDate.setDate(now.getDate() + 1)
          newDate.setHours(9, 0, 0, 0)
          break
        default:
          return
      }
    } else if (presetType === 'end' && startDate) {
      // Preset for end time: add duration to start date
      newDate = new Date(startDate)
      switch (preset) {
        case '15min':
          newDate.setMinutes(startDate.getMinutes() + 15)
          break
        case '30min':
          newDate.setMinutes(startDate.getMinutes() + 30)
          break
        case '1hr':
          newDate.setHours(startDate.getHours() + 1)
          break
        case '2hrs':
          newDate.setHours(startDate.getHours() + 2)
          break
        case '4hrs':
          newDate.setHours(startDate.getHours() + 4)
          break
        default:
          return
      }
    } else {
      return
    }

    setTime(format(newDate, 'HH:mm'))
    onDateChange(newDate)
  }

  const startPresets = [
    { label: 'In 15min', value: 'in-15min' },
    { label: 'In 30min', value: 'in-30min' },
    { label: 'In 1hr', value: 'in-1hr' },
    { label: 'In 2hrs', value: 'in-2hrs' },
    { label: 'In 4hrs', value: 'in-4hrs' },
    { label: 'Tomorrow 9am', value: 'tomorrow' },
  ]

  const endPresets = [
    { label: '15min', value: '15min' },
    { label: '30min', value: '30min' },
    { label: '1hr', value: '1hr' },
    { label: '2hrs', value: '2hrs' },
    { label: '4hrs', value: '4hrs' },
  ]

  const presets = presetType === 'start' ? startPresets : presetType === 'end' ? endPresets : []

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          className="w-full justify-start text-left font-normal"
          disabled={disabled}
        >
          <CalendarIcon className="mr-2 h-4 w-4" />
          <span className="flex-1 truncate">{displayValue}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto max-w-[320px] p-0" align="start">
        <div className="flex flex-col p-4 space-y-4">
          <Calendar
            mode="single"
            selected={date}
            onSelect={handleDateSelect}
            disabled={(date) => date < new Date(new Date().setHours(0, 0, 0, 0))}
            initialFocus
          />
          {showTime && (
            <div className="flex items-center gap-2 border-t pt-4">
              <Clock className="h-4 w-4 text-muted-foreground" />
              <Input
                type="text"
                inputMode="numeric"
                pattern="([01]\\d|2[0-3]):[0-5]\\d"
                placeholder="HH:MM"
                value={time}
                onChange={handleTimeChange}
                lang="en-GB"
                maxLength={5}
                className="flex-1"
              />
            </div>
          )}
          {showTime && presets.length > 0 && (
            <div className="flex flex-col gap-2 border-t pt-3">
              <div className="text-xs font-medium text-muted-foreground px-1">
                {presetType === 'start' ? 'Quick start times' : 'Quick durations'}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {presets.map((preset) => (
                  <Button
                    key={preset.value}
                    variant="outline"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    onClick={() => handlePreset(preset.value)}
                  >
                    {preset.label}
                  </Button>
                ))}
              </div>
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
