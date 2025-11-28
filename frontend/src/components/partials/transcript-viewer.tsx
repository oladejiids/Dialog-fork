import { useEffect, useRef, useState, useCallback, KeyboardEvent, MouseEvent } from 'react'

export interface TranscriptSegment {
  start: string
  end: string
  text: string
}

interface TranscriptViewerProps {
  segments: TranscriptSegment[]
  currentTime: number
  videoElement: HTMLVideoElement | null
  onSeek?: (time: number) => void
  className?: string
  enableDenseMode?: boolean
}

const parseVTTTimestamp = (timestamp: string): number => {
  const parts = timestamp.split(':')
  if (parts.length === 3) {
    const hours = parseFloat(parts[0])
    const minutes = parseFloat(parts[1])
    const seconds = parseFloat(parts[2])
    return hours * 3600 + minutes * 60 + seconds
  }
  return 0
}

export function TranscriptViewer({
  segments,
  currentTime,
  videoElement,
  onSeek,
  className = '',
  enableDenseMode = true,
}: TranscriptViewerProps) {
  const [activeSegmentIndex, setActiveSegmentIndex] = useState<number | null>(null)
  const [transcriptDenseMode, setTranscriptDenseMode] = useState(false)
  const activeSegmentRef = useRef<HTMLDivElement | null>(null)
  const transcriptContainerRef = useRef<HTMLDivElement | null>(null)
  const wasPlayingBeforeDenseModeRef = useRef(false)
  const denseModePendingRef = useRef(false)

  // Update active segment based on current time
  useEffect(() => {
    if (segments.length > 0) {
      const activeIndex = segments.findIndex((segment, index) => {
        const start = parseVTTTimestamp(segment.start)
        const nextStart = index < segments.length - 1 
          ? parseVTTTimestamp(segments[index + 1].start) 
          : Infinity
        
        return currentTime >= start && currentTime < nextStart
      })
      
      setActiveSegmentIndex(activeIndex >= 0 ? activeIndex : null)
    }
  }, [currentTime, segments])

  // Initialize first segment as active when transcript loads
  useEffect(() => {
    if (segments.length > 0 && activeSegmentIndex === null) {
      setActiveSegmentIndex(0)
    }
  }, [segments, activeSegmentIndex])

  // Auto-scroll to active segment within the transcript container
  useEffect(() => {
    if (activeSegmentIndex !== null && activeSegmentRef.current && transcriptContainerRef.current) {
      const container = transcriptContainerRef.current
      const element = activeSegmentRef.current
      
      const containerRect = container.getBoundingClientRect()
      const elementRect = element.getBoundingClientRect()
      
      // Calculate the scroll position to center the element in the container
      const scrollOffset = (elementRect.top - containerRect.top) + container.scrollTop - (container.clientHeight / 2) + (element.clientHeight / 2)
      
      container.scrollTo({
        top: scrollOffset,
        behavior: 'smooth'
      })
    }
  }, [activeSegmentIndex])

  // Exit dense mode when video starts playing
  useEffect(() => {
    if (!enableDenseMode || !videoElement) return

    const handlePlay = () => {
      setTranscriptDenseMode(prevMode => {
        if (prevMode) {
          console.log('[Dense Mode] Exiting due to video play')
          wasPlayingBeforeDenseModeRef.current = false
          denseModePendingRef.current = false
        }
        return false
      })
    }

    videoElement.addEventListener('play', handlePlay)
    return () => {
      videoElement.removeEventListener('play', handlePlay)
    }
  }, [videoElement, enableDenseMode])

  // Detect when user scrolls past the active segment to enable dense mode
  useEffect(() => {
    if (!enableDenseMode) return
    
    const container = transcriptContainerRef.current
    if (!container) return

    const handleScroll = () => {
      if (activeSegmentIndex === null || !activeSegmentRef.current) {
        setTranscriptDenseMode(false)
        return
      }

      // Check if scrolled to the top (with small threshold)
      const isAtTop = container.scrollTop <= 10
      
      // If at top, switch back to normal mode
      if (isAtTop) {
        setTranscriptDenseMode(prevMode => {
          if (prevMode) {
            console.log('[Dense Mode Exit] wasPlayingBeforeDenseMode:', wasPlayingBeforeDenseModeRef.current)
            console.log('[Dense Mode Exit] video paused?:', videoElement?.paused)
            
            // Resume video if we paused it
            if (wasPlayingBeforeDenseModeRef.current && videoElement?.paused) {
              console.log('[Dense Mode Exit] Attempting to resume playback')
              videoElement.play().catch((error) => {
                console.error('[Dense Mode Exit] Failed to resume playback:', error)
              })
            }
            wasPlayingBeforeDenseModeRef.current = false
            denseModePendingRef.current = false
            
            // Trigger a re-scroll to active segment
            setTimeout(() => {
              if (activeSegmentRef.current && transcriptContainerRef.current) {
                const container = transcriptContainerRef.current
                const element = activeSegmentRef.current
                
                const containerRect = container.getBoundingClientRect()
                const elementRect = element.getBoundingClientRect()
                
                const scrollOffset = (elementRect.top - containerRect.top) + container.scrollTop - (container.clientHeight / 2) + (element.clientHeight / 2) + (2.5*element.clientHeight)
                
                container.scrollTo({
                  top: scrollOffset,
                  behavior: 'smooth'
                })
              }
            }, 100)
          }
          return false
        })
        return
      }
      
      // Only check if we should enter dense mode if not already in it
      setTranscriptDenseMode(prevMode => {
        if (prevMode) {
          denseModePendingRef.current = false
          return true
        }
        
        if (denseModePendingRef.current) {
          return true
        }
        
        const containerRect = container.getBoundingClientRect()
        const activeRect = activeSegmentRef.current!.getBoundingClientRect()
        
        // Check if active segment is above the visible area
        const isActiveAboveView = activeRect.bottom < containerRect.top + 50
        
        if (isActiveAboveView) {
          const wasPlaying = videoElement && !videoElement.paused
          console.log('[Dense Mode Enter] Video was playing:', wasPlaying)
          
          wasPlayingBeforeDenseModeRef.current = !!wasPlaying
          denseModePendingRef.current = true
          
          if (wasPlaying) {
            console.log('[Dense Mode Enter] Pausing video')
            videoElement!.pause()
          }
          
          return true
        }
        
        return false
      })
    }

    container.addEventListener('scroll', handleScroll)
    handleScroll()

    return () => {
      container.removeEventListener('scroll', handleScroll)
    }
  }, [activeSegmentIndex, videoElement, enableDenseMode])

  const handleSegmentClick = useCallback((segment: TranscriptSegment) => {
    if (onSeek) {
      const time = parseVTTTimestamp(segment.start)
      onSeek(time)
    }
  }, [onSeek])

  const handleSegmentKeyDown = useCallback((segment: TranscriptSegment, event: KeyboardEvent<HTMLDivElement>) => {
    if ((event.key === 'Enter' || event.key === ' ') && onSeek) {
      event.preventDefault()
      const time = parseVTTTimestamp(segment.start)
      onSeek(time)
    }
  }, [onSeek])

  const handleContainerKeyDown = useCallback((e: KeyboardEvent<HTMLDivElement>) => {
    // Handle Ctrl+A / Cmd+A to select all transcript text (not timestamps)
    if ((e.ctrlKey || e.metaKey) && e.key === 'a') {
      e.preventDefault()
      e.stopPropagation()
      
      const container = transcriptContainerRef.current
      if (container) {
        const textElements = container.querySelectorAll('.select-text')
        if (textElements.length > 0) {
          const selection = window.getSelection()
          if (selection) {
            selection.removeAllRanges()
            const range = document.createRange()
            range.setStartBefore(textElements[0])
            range.setEndAfter(textElements[textElements.length - 1])
            selection.addRange(range)
          }
        }
      }
    }
  }, [])

  if (segments.length === 0) {
    return (
      <div className={`rounded-lg border p-3 text-sm text-muted-foreground ${className}`}>
        No transcript available for this video.
      </div>
    )
  }

  return (
    <div 
      ref={transcriptContainerRef} 
      className={`rounded-lg border p-3 text-sm text-muted-foreground overflow-auto transition-all duration-300 ease-in-out ${
        transcriptDenseMode ? 'max-h-96' : 'max-h-40'
      } ${className}`}
      tabIndex={0}
      onKeyDown={handleContainerKeyDown}
    >
      <div className={`transition-all duration-200 ${transcriptDenseMode ? 'space-y-0' : 'space-y-3'}`}>
        {segments.map((segment, index) => {
          const isActive = activeSegmentIndex === index
          
          if (transcriptDenseMode) {
            // Dense mode: compact reading view without timestamps
            return (
              <div
                key={`${segment.start}-${index}`}
                ref={isActive ? activeSegmentRef : null}
                className={`py-1 transition-colors select-text ${
                  isActive
                    ? 'text-foreground font-medium bg-primary/10'
                    : 'text-foreground/70'
                }`}
              >
                {segment.text}
              </div>
            )
          }
          
          // Normal mode: spacious layout with timestamps
          return (
            <div
              key={`${segment.start}-${index}`}
              ref={isActive ? activeSegmentRef : null}
              className={`flex gap-3 p-2 rounded transition-colors ${
                isActive
                  ? 'bg-primary/20 border border-primary/40'
                  : 'hover:bg-muted/50'
              } ${onSeek ? 'cursor-pointer' : ''}`}
              onClick={onSeek ? () => handleSegmentClick(segment) : undefined}
              onKeyDown={onSeek ? (e) => handleSegmentKeyDown(segment, e) : undefined}
              tabIndex={onSeek ? 0 : undefined}
              role={onSeek ? 'button' : undefined}
            >
              <div
                className={`flex-shrink-0 font-mono text-xs min-w-[5rem] select-none ${
                  isActive
                    ? 'text-primary font-semibold'
                    : 'text-muted-foreground/70'
                }`}
              >
                {segment.start.substring(0, 8)}
              </div>
              <div
                className={`flex-1 select-text ${
                  isActive
                    ? 'text-foreground font-medium'
                    : 'text-foreground/90'
                }`}
              >
                {segment.text}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
