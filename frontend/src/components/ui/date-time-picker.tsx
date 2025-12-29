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
}

export function DateTimePicker({
  date,
  onDateChange,
  placeholder = 'Pick a date',
  showTime = true,
  disabled = false,
}: DateTimePickerProps) {
  const [time, setTime] = React.useState<string>(
    date ? format(date, 'HH:mm') : '09:00'
  )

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
        </div>
      </PopoverContent>
    </Popover>
  )
}
