import { useState, useEffect } from 'react'
import { DEFAULT_PADDING } from '@/constants/recording'

export function useControlPosition(open: boolean) {
  const [controlsPosition, setControlsPosition] = useState<{ x: number; y: number } | null>(null)

  useEffect(() => {
    if (!open) {
      setControlsPosition(null)
      return
    }

    if (open && controlsPosition === null) {
      const saved = localStorage.getItem('recording-controls-position')
      if (saved) {
        try {
          const parsed = JSON.parse(saved)
          const maxX = window.innerWidth - 240 - DEFAULT_PADDING
          const maxY = window.innerHeight - 40 - DEFAULT_PADDING
          
          if (parsed.x >= 0 && parsed.x <= maxX && parsed.y >= 0 && parsed.y <= maxY) {
            setControlsPosition({ x: parsed.x, y: parsed.y })
          } else {
            setControlsPosition({ 
              x: maxX, 
              y: maxY 
            })
          }
        } catch {
          const screenCenterX = window.innerWidth / 2
          const rightEdgeX = window.innerWidth - 280 - DEFAULT_PADDING
          const optimalX = Math.min(screenCenterX + 100, rightEdgeX)
          
          setControlsPosition({ 
            x: Math.max(DEFAULT_PADDING, optimalX), 
            y: window.innerHeight - 50 - DEFAULT_PADDING 
          })
        }
      } else {
        const screenCenterX = window.innerWidth / 2
        const rightEdgeX = window.innerWidth - 280 - DEFAULT_PADDING
        const optimalX = Math.min(screenCenterX + 100, rightEdgeX)
        
        setControlsPosition({ 
          x: Math.max(DEFAULT_PADDING, optimalX), 
          y: window.innerHeight - 50 - DEFAULT_PADDING 
        })
      }
    }
  }, [open, controlsPosition])

  return { controlsPosition, setControlsPosition }
}

