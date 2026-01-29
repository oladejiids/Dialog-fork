import { useState, useEffect, useCallback } from 'react'

export interface GuestOnboardingData {
  meetingCode: string
  teamInviteCode: string
  projectSlug: string
  projectName?: string
  isGuest: boolean
  timestamp: number
}

const STORAGE_KEY = 'guest_onboarding_data'
const EXPIRATION_MS = 24 * 60 * 60 * 1000 // 24 hours

export function useGuestOnboarding() {
  const [data, setData] = useState<GuestOnboardingData | null>(() => {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (!stored) return null
    
    try {
      const parsed = JSON.parse(stored) as GuestOnboardingData
      
      // Check expiration
      const age = Date.now() - parsed.timestamp
      if (age > EXPIRATION_MS) {
        localStorage.removeItem(STORAGE_KEY)
        return null
      }
      
      return parsed
    } catch {
      localStorage.removeItem(STORAGE_KEY)
      return null
    }
  })

  const save = useCallback((newData: Partial<GuestOnboardingData>) => {
    const existingData = data || (() => {
      try {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (stored) {
          const parsed = JSON.parse(stored) as GuestOnboardingData;
          const age = Date.now() - parsed.timestamp;
          if (age <= EXPIRATION_MS) {
            return parsed;
          }
        }
      } catch (e) {
        console.error('Failed to parse localStorage:', e);
      }
      return null;
    })();
    
    const updated = {
      ...existingData,
      ...newData,
      timestamp: Date.now(),
    } as GuestOnboardingData;
    
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    setData(updated);
  }, [data])

  const clear = useCallback(() => {
    localStorage.removeItem(STORAGE_KEY)
    setData(null)
  }, [])

  const clearAll = useCallback(() => {
    clear()
    localStorage.removeItem('guest_team_invite_code')
    localStorage.removeItem('guest_meeting_code')
    localStorage.removeItem('onboarding_meeting_code')
    localStorage.removeItem('guest_session')
  }, [clear])

  const isGuest = data?.isGuest ?? false

  useEffect(() => {
    if (!data) {
      const stored = localStorage.getItem(STORAGE_KEY)
      if (stored) {
        try {
          const parsed = JSON.parse(stored) as GuestOnboardingData
          const age = Date.now() - parsed.timestamp
          if (age <= EXPIRATION_MS) {
            setData(parsed)
          } else {
            clear()
          }
        } catch (e) {
          console.error('Failed to parse stored data:', e)
          clear()
        }
      }
    }
  }, [data, clear])

  useEffect(() => {
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) {
        if (e.newValue) {
          try {
            const parsed = JSON.parse(e.newValue) as GuestOnboardingData
            const age = Date.now() - parsed.timestamp
            if (age <= EXPIRATION_MS) {
              setData(parsed)
            } else {
              clear()
            }
          } catch {
            clear()
          }
        } else {
          setData(null)
        }
      }
    }

    window.addEventListener('storage', handleStorageChange)
    return () => window.removeEventListener('storage', handleStorageChange)
  }, [clear])

  return { data, save, clear, clearAll, isGuest }
}

