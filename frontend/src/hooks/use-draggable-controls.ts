import { useRef, useCallback } from 'react'

interface UseDraggableControlsProps {
  controlsPosition: { x: number; y: number } | null
  setControlsPosition: (position: { x: number; y: number }) => void
  controlsRef: React.RefObject<HTMLDivElement | null>
  setIsControlsExpanded: (expanded: boolean | ((prev: boolean) => boolean)) => void
}

export function useDraggableControls({
  controlsPosition,
  setControlsPosition,
  controlsRef,
  setIsControlsExpanded,
}: UseDraggableControlsProps) {
  const dragStartRef = useRef<{ x: number; y: number } | null>(null)
  const isDraggingRef = useRef(false)

  const handleDragMove = useCallback((e: MouseEvent | TouchEvent) => {
    if (!isDraggingRef.current || !dragStartRef.current || !controlsRef.current) return
    
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY
    
    const newX = clientX - dragStartRef.current.x
    const newY = clientY - dragStartRef.current.y
    
    const componentWidth = controlsRef.current.offsetWidth || 280
    const componentHeight = controlsRef.current.offsetHeight || 50
    const minPadding = 12
    const maxX = window.innerWidth - componentWidth - minPadding
    const maxY = window.innerHeight - componentHeight - minPadding
    
    const boundedX = Math.max(minPadding, Math.min(newX, maxX))
    const boundedY = Math.max(minPadding, Math.min(newY, maxY))
    
    setControlsPosition({ x: boundedX, y: boundedY })
  }, [controlsRef, setControlsPosition])

  const handleDragEnd = useCallback(() => {
    if (isDraggingRef.current && controlsPosition) {
      localStorage.setItem('recording-controls-position', JSON.stringify(controlsPosition))
    }
    isDraggingRef.current = false
    dragStartRef.current = null
  }, [controlsPosition])

  const handleDragStart = useCallback((e: React.MouseEvent | React.TouchEvent) => {
    if (!controlsRef.current || !controlsPosition) return
    
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY
    
    isDraggingRef.current = true
    dragStartRef.current = {
      x: clientX - controlsPosition.x,
      y: clientY - controlsPosition.y,
    }
    
    const handleMouseMove = (e: MouseEvent) => {
      e.preventDefault()
      handleDragMove(e)
    }
    const handleMouseUp = () => {
      handleDragEnd()
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('mouseup', handleMouseUp)
      document.removeEventListener('touchmove', handleTouchMove)
      document.removeEventListener('touchend', handleTouchEnd)
    }
    const handleTouchMove = (e: TouchEvent) => {
      e.preventDefault()
      handleDragMove(e)
    }
    const handleTouchEnd = () => {
      handleDragEnd()
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('mouseup', handleMouseUp)
      document.removeEventListener('touchmove', handleTouchMove)
      document.removeEventListener('touchend', handleTouchEnd)
    }
    
    document.addEventListener('mousemove', handleMouseMove, { passive: false })
    document.addEventListener('mouseup', handleMouseUp)
    document.addEventListener('touchmove', handleTouchMove, { passive: false })
    document.addEventListener('touchend', handleTouchEnd)
    
    e.preventDefault()
  }, [controlsPosition, handleDragMove, handleDragEnd, controlsRef])

  const handleToggleControls = useCallback(() => {
    if (!isDraggingRef.current) {
      setIsControlsExpanded(prev => !prev)
    }
    isDraggingRef.current = false
  }, [setIsControlsExpanded])

  const handleCollapsedMouseDown = useCallback((e: React.MouseEvent | React.TouchEvent) => {
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY
    
    let hasMoved = false
    
    const handleMove = (moveEvent: MouseEvent | TouchEvent) => {
      const moveX = 'touches' in moveEvent ? moveEvent.touches[0].clientX : moveEvent.clientX
      const moveY = 'touches' in moveEvent ? moveEvent.touches[0].clientY : moveEvent.clientY
      const distance = Math.sqrt(
        Math.pow(moveX - clientX, 2) + Math.pow(moveY - clientY, 2)
      )
      
      if (distance > 5 && !hasMoved) {
        hasMoved = true
        isDraggingRef.current = true
        handleDragStart(e)
        cleanup()
      }
    }
    
    const handleUp = () => {
      if (!hasMoved) {
        isDraggingRef.current = false
      }
      cleanup()
    }
    
    const cleanup = () => {
      document.removeEventListener('mousemove', handleMove)
      document.removeEventListener('mouseup', handleUp)
      document.removeEventListener('touchmove', handleMove)
      document.removeEventListener('touchend', handleUp)
    }
    
    document.addEventListener('mousemove', handleMove)
    document.addEventListener('mouseup', handleUp)
    document.addEventListener('touchmove', handleMove)
    document.addEventListener('touchend', handleUp)
  }, [handleDragStart])

  return {
    handleDragStart,
    handleToggleControls,
    handleCollapsedMouseDown,
  }
}

