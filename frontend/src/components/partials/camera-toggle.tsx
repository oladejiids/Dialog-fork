import { Camera, CameraOff } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'

interface CameraToggleProps {
  enabled: boolean
  onChange: (enabled: boolean) => void
  disabled?: boolean
}

export function CameraToggle({
  enabled,
  onChange,
  disabled = false,
}: CameraToggleProps) {
  return (
    <div className="flex items-center gap-2">
      <Label htmlFor="camera-toggle" className="text-sm">
        Camera
      </Label>
      <Button
        id="camera-toggle"
        size="icon"
        variant={enabled ? 'default' : 'outline'}
        onClick={() => onChange(!enabled)}
        disabled={disabled}
        aria-label={enabled ? 'Camera enabled' : 'Camera disabled'}
        title={enabled ? 'Disable camera' : 'Enable camera'}
      >
        {enabled ? (
          <Camera className="size-4" />
        ) : (
          <CameraOff className="size-4" />
        )}
      </Button>
    </div>
  )
}

