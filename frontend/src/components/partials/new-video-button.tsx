import { useState } from 'react'
import { Video, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ScreenRecorder } from '@/components/partials/screen-recorder'

interface NewVideoButtonProps {
  onUploadClick: () => void
  projectSlug?: string
  className?: string
  variant?: 'default' | 'outline' | 'ghost' | 'link' | 'destructive' | 'secondary'
  size?: 'default' | 'sm' | 'lg' | 'icon'
  disabled?: boolean
}

export function NewVideoButton({ 
  onUploadClick, 
  projectSlug,
  className,
  variant = 'default',
  size = 'default',
  disabled = false
}: NewVideoButtonProps) {
  const [recorderOpen, setRecorderOpen] = useState(false)
  const [recorderKey, setRecorderKey] = useState(0)

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button className={className} variant={variant} size={size} disabled={disabled}>
            <Video className="mr-2 size-4" />
            New video
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => setRecorderOpen(true)}>
            <Video className="mr-2 size-4" />
            Record a video
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onUploadClick}>
            <Upload className="mr-2 size-4" />
            Upload a video
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ScreenRecorder
        key={recorderKey}
        open={recorderOpen}
        projectSlug={projectSlug}
        onClose={() => {
          setRecorderOpen(false)
          setRecorderKey(prev => prev + 1)
        }}
      />
    </>
  )
}

