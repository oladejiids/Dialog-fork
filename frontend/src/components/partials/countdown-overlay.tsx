import { useState, useCallback, useEffect, useRef, type MouseEvent } from 'react'
import Countdown from 'react-countdown'
import { Button } from '@/components/ui/button'
import { Play, Pause, SkipForward } from 'lucide-react'

interface CountdownOverlayProps {
  show: boolean
  countdownStartTime: number | null
  onComplete: () => void
}

type CountdownApi = {
  start?: () => void
  stop?: () => void
  pause?: () => void
}

export function CountdownOverlay({ show, countdownStartTime, onComplete }: CountdownOverlayProps) {
  const [isCountdownPaused, setIsCountdownPaused] = useState(false)
  const countdownRef = useRef<CountdownApi | null>(null)

  const handleCountdownComplete = useCallback(() => {
    setIsCountdownPaused(false)
    onComplete()
  }, [onComplete])

  const handleSkipCountdown = useCallback(() => {
    countdownRef.current?.stop?.()
    setIsCountdownPaused(false)
    onComplete() // This will hide overlay and resume recording
  }, [onComplete])

  const handlePauseCountdown = useCallback(() => {
    if (countdownRef.current && !isCountdownPaused) {
      try {
        if (typeof countdownRef.current.pause === 'function') {
          countdownRef.current.pause()
          setIsCountdownPaused(true)
        }
      } catch (error) {
        console.error('[Countdown] Error pausing countdown:', error)
      }
    }
  }, [isCountdownPaused])

  const handleResumeCountdown = useCallback(() => {
    if (countdownRef.current && isCountdownPaused) {
      try {
        if (typeof countdownRef.current.start === 'function') {
          countdownRef.current.start()
          setIsCountdownPaused(false)
        }
      } catch (error) {
        console.error('[Countdown] Error resuming countdown:', error)
      }
    }
  }, [isCountdownPaused])

  const handleCountdownOverlayClick = useCallback((e: MouseEvent) => {
    if (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains('countdown-overlay-backdrop')) {
      if (isCountdownPaused) {
        handleResumeCountdown()
      }
    }
  }, [isCountdownPaused, handleResumeCountdown])

  useEffect(() => {
    if (!show) {
      setIsCountdownPaused(false)
      return
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        handleSkipCountdown()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [show, handleSkipCountdown])

  const countdownRenderer = ({ seconds, completed }: { seconds: number; completed: boolean }) => {
    if (completed) {
      return null
    }
    
    return (
      <div 
        key={seconds}
        className="countdown-number text-9xl font-bold text-white drop-shadow-2xl"
      >
        {seconds}
      </div>
    )
  }

  if (!show || !countdownStartTime) return null

  return (
    <div 
      className="fixed inset-0 z-[75] flex items-center justify-center"
      onClick={handleCountdownOverlayClick}
    >
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm countdown-overlay-backdrop" />
      <div className="relative z-10 flex flex-col items-center justify-center gap-6">
        <Countdown
          ref={countdownRef as React.RefObject<Countdown>}
          date={countdownStartTime}
          renderer={countdownRenderer}
          onComplete={handleCountdownComplete}
          precision={0}
          autoStart={true}
          controlled={false}
        />
        
        <div 
          className="flex items-center gap-3 mt-4"
          onClick={(e) => e.stopPropagation()}
        >
          <Button
            variant="outline"
            size="sm"
            onClick={(e) => {
              e.stopPropagation()
              handleSkipCountdown()
            }}
            className="bg-white/10 hover:bg-white/20 text-white border-white/20 backdrop-blur-sm"
          >
            <SkipForward className="mr-2 h-4 w-4" />
            Skip
          </Button>
          
          {isCountdownPaused ? (
            <Button
              variant="outline"
              size="sm"
              onClick={(e) => {
                e.stopPropagation()
                handleResumeCountdown()
              }}
              className="bg-white/10 hover:bg-white/20 text-white border-white/20 backdrop-blur-sm"
            >
              <Play className="mr-2 h-4 w-4" />
              Resume
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              onClick={(e) => {
                e.stopPropagation()
                handlePauseCountdown()
              }}
              className="bg-white/10 hover:bg-white/20 text-white border-white/20 backdrop-blur-sm"
            >
              <Pause className="mr-2 h-4 w-4" />
              Pause
            </Button>
          )}
        </div>
        
        {isCountdownPaused && (
          <p className="text-sm text-white/70 mt-2">
            Click anywhere to unpause countdown
          </p>
        )}
      </div>
    </div>
  )
}

