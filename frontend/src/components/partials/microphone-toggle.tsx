import { Mic, MicOff } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'

interface MicrophoneToggleProps {
  enabled: boolean
  onChange: (enabled: boolean) => void
  deviceName?: string
  disabled?: boolean
}

export function MicrophoneToggle({
  enabled,
  onChange,
  deviceName,
  disabled = false,
}: MicrophoneToggleProps) {
  return (
    <div className="flex items-center gap-2">
      <Label htmlFor="microphone-toggle" className="text-sm">
        {deviceName ? `Microphone (${deviceName})` : 'Microphone'}
      </Label>
      <Button
        id="microphone-toggle"
        size="icon"
        variant={enabled ? 'default' : 'outline'}
        onClick={() => onChange(!enabled)}
        disabled={disabled}
        aria-label={enabled ? 'Microphone enabled' : 'Microphone disabled'}
        title={enabled ? 'Disable microphone' : 'Enable microphone'}
      >
        {enabled ? (
          <Mic className="size-4" />
        ) : (
          <MicOff className="size-4" />
        )}
      </Button>
    </div>
  )
}

