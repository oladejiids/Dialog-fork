import { Monitor, Layout, Square, Camera } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'
import type { RecordingSource } from '@/types/screen-recording'

interface RecordingSourceSelectorProps {
  value: RecordingSource
  onChange: (source: RecordingSource) => void
  disabled?: boolean
}

const sourceOptions: Array<{
  value: RecordingSource
  label: string
  icon: typeof Monitor
}> = [
  { value: 'screen', label: 'Full Screen', icon: Monitor },
  { value: 'tab', label: 'Tab', icon: Layout },
  { value: 'window', label: 'Window', icon: Square },
  { value: 'camera', label: 'Camera', icon: Camera },
]

export function RecordingSourceSelector({
  value,
  onChange,
  disabled = false,
}: RecordingSourceSelectorProps) {
  const selectedOption = sourceOptions.find((opt) => opt.value === value)
  const SelectedIcon = selectedOption?.icon || Monitor

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          className="w-full justify-start gap-2"
          disabled={disabled}
        >
          <SelectedIcon className="size-4" />
          <span className="text-sm">{selectedOption?.label || 'Select Source'}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-[200px]">
        {sourceOptions.map((option) => {
          const Icon = option.icon
          return (
            <DropdownMenuItem
              key={option.value}
              className="gap-2"
              onClick={() => onChange(option.value)}
            >
              <Icon className="size-4" />
              <span className="text-sm">{option.label}</span>
              {value === option.value && (
                <span className="ml-auto text-xs">✓</span>
              )}
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

