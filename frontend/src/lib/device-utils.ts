import { UAParser } from 'ua-parser-js'

export interface ScreenRecordingSupportInfo {
  supported: boolean
  reason?: 'mobile-device' | 'api-not-supported' | 'browser-not-supported' | 'unknown'
  message?: string
}

let parserInstance: UAParser | null = null

function getParser(): UAParser {
  if (!parserInstance && typeof window !== 'undefined') {
    parserInstance = new UAParser()
  }
  return parserInstance!
}

export function isMobileDevice(): boolean {
  if (typeof window === 'undefined') {
    return false
  }

  const envForceMobile = import.meta.env.VITE_FORCE_MOBILE === 'true' || import.meta.env.VITE_FORCE_MOBILE === '1'
  
  if (envForceMobile) {
    return true
  }

  try {
    const parser = getParser()
    const device = parser.getDevice()
    const deviceType = device.type?.toLowerCase()
    
    if (deviceType === 'mobile' || deviceType === 'tablet') {
      return true
    }
    
    const hasTouchScreen = 'ontouchstart' in window || navigator.maxTouchPoints > 0
    const isSmallScreen = window.innerWidth <= 768
    
    if (hasTouchScreen && isSmallScreen) {
      return true
    }
    
    return false
  } catch (error) {
    console.warn('[DeviceUtils] Error detecting device with ua-parser-js, falling back to regex:', error)
    
    type WindowWithOpera = Window & typeof globalThis & { opera?: string }
    const { opera } = window as WindowWithOpera
    const userAgent = navigator.userAgent || navigator.vendor || opera || ''
    const mobileRegex = /android|webos|iphone|ipad|ipod|blackberry|iemobile|opera mini/i
    const isMobileUserAgent = mobileRegex.test(userAgent)
    const hasTouchScreen = 'ontouchstart' in window || navigator.maxTouchPoints > 0
    const isSmallScreen = window.innerWidth <= 768
    
    return isMobileUserAgent || (hasTouchScreen && isSmallScreen)
  }
}

export function supportsScreenRecording(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false
  }

  if (isMobileDevice()) {
    return false
  }

  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
    return false
  }

  if (typeof MediaRecorder === 'undefined') {
    return false
  }

  return true
}

export function getScreenRecordingSupportInfo(): ScreenRecordingSupportInfo {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      supported: false,
      reason: 'unknown',
      message: 'Screen recording is not available in this environment.',
    }
  }

  if (isMobileDevice()) {
    return {
      supported: false,
      reason: 'mobile-device',
      message: 'Screen recording is not available on mobile devices. Please use a desktop browser.',
    }
  }

  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
    return {
      supported: false,
      reason: 'api-not-supported',
      message: 'Screen recording is not supported in this browser. Please use Chrome, Edge, or Firefox.',
    }
  }

  if (typeof MediaRecorder === 'undefined') {
    return {
      supported: false,
      reason: 'api-not-supported',
      message: 'Media recording is not supported in this browser.',
    }
  }

  return {
    supported: true,
  }
}

