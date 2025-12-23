import React from 'react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

interface DurationPickerProps {
  startTime: Date
  onEndTimeChange: (endTime: Date) => void
  defaultDurationMinutes?: number
}

export function DurationPicker({
  startTime,
  onEndTimeChange,
  defaultDurationMinutes = 60,
}: DurationPickerProps) {
  const [hours, setHours] = React.useState<number>(
    Math.floor(defaultDurationMinutes / 60)
  )
  const [minutes, setMinutes] = React.useState<number>(
    defaultDurationMinutes % 60
  )

  const handleChange = (newHours: number, newMinutes: number) => {
    setHours(newHours)
    setMinutes(newMinutes)

    const endTime = new Date(startTime)
    endTime.setHours(endTime.getHours() + newHours)
    endTime.setMinutes(endTime.getMinutes() + newMinutes)
    onEndTimeChange(endTime)
  }

  const hoursOptions = Array.from({ length: 24 }, (_, i) => i)
  const minutesOptions = Array.from({ length: 12 }, (_, i) => i * 5)

  return (
    <div className="flex gap-2 items-center">
      <span className="text-sm font-medium">Duration:</span>
      <Select
        value={hours.toString()}
        onValueChange={(value) => handleChange(parseInt(value), minutes)}
      >
        <SelectTrigger className="w-20">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {hoursOptions.map((h) => (
            <SelectItem key={h} value={h.toString()}>
              {h}h
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select
        value={minutes.toString()}
        onValueChange={(value) => handleChange(hours, parseInt(value))}
      >
        <SelectTrigger className="w-20">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {minutesOptions.map((m) => (
            <SelectItem key={m} value={m.toString()}>
              {m}m
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
