import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Globe, Check } from 'lucide-react'
import { STANDARD_TIMEZONES, formatTimezoneDisplay } from '@/lib/timezones'
import type { TimezoneInfo } from '@/lib/timezones'
import { cn } from '@/lib/utils'

interface TimezoneSelectorProps {
  value: TimezoneInfo
  onChange: (timezone: TimezoneInfo) => void
}

export function TimezoneSelector({ value, onChange }: TimezoneSelectorProps) {
  const [open, setOpen] = useState(false)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button 
          variant="ghost" 
          className="w-full justify-between text-sm font-normal h-auto py-2"
          role="combobox"
          aria-expanded={open}
        >
          <div className="flex items-center">
            <Globe className="h-4 w-4 mr-2" />
            <span>{formatTimezoneDisplay(value)}</span>
          </div>
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[280px] p-0" align="center">
        <Command>
          <CommandInput placeholder="Search timezone..." />
          <CommandEmpty>No timezone found.</CommandEmpty>
          <CommandList>
            <CommandGroup>
              {STANDARD_TIMEZONES.map((timezone) => (
                <CommandItem
                  key={timezone.value}
                  value={`${timezone.value} ${timezone.label} ${timezone.cities.join(' ')}`}
                  onSelect={() => {
                    onChange(timezone)
                    setOpen(false)
                  }}
                  className="cursor-pointer"
                >
                  <Check
                    className={cn(
                      'mr-2 h-4 w-4',
                      value.value === timezone.value ? 'opacity-100' : 'opacity-0'
                    )}
                  />
                  <span className="flex-1">{formatTimezoneDisplay(timezone)}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
