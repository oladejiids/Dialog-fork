/**
 * Local cache utilities for storing frequently accessed data
 * with TTL (time-to-live) support
 */

export interface CacheEntry<T> {
  data: T
  timestamp: number
  ttl: number // milliseconds
}

export interface CacheOptions {
  ttl?: number // milliseconds
  storage?: 'localStorage' | 'sessionStorage'
}

const DEFAULT_TTL = 5 * 60 * 1000 // 5 minutes
const DEFAULT_STORAGE = 'localStorage'

class CacheManager {
  private storage: Storage
  
  constructor(storageType: 'localStorage' | 'sessionStorage' = DEFAULT_STORAGE) {
    this.storage = storageType === 'localStorage' ? localStorage : sessionStorage
  }
  
  /**
   * Get item from cache
   */
  get<T>(key: string): T | null {
    try {
      const item = this.storage.getItem(key)
      if (!item) return null
      
      const entry: CacheEntry<T> = JSON.parse(item)
      const now = Date.now()
      
      // Check if expired
      if (now - entry.timestamp > entry.ttl) {
        this.remove(key)
        return null
      }
      
      return entry.data
    } catch (error) {
      console.error('Cache get error:', error)
      return null
    }
  }
  
  /**
   * Set item in cache with TTL
   */
  set<T>(key: string, data: T, options: CacheOptions = {}): void {
    const { ttl = DEFAULT_TTL } = options
    
    try {
      const entry: CacheEntry<T> = {
        data,
        timestamp: Date.now(),
        ttl,
      }
      
      this.storage.setItem(key, JSON.stringify(entry))
    } catch (error) {
      console.error('Cache set error:', error)
    }
  }
  
  /**
   * Remove item from cache
   */
  remove(key: string): void {
    try {
      this.storage.removeItem(key)
    } catch (error) {
      console.error('Cache remove error:', error)
    }
  }
  
  /**
   * Clear all cache items matching a prefix
   */
  clearPrefix(prefix: string): void {
    try {
      const keys = Object.keys(this.storage)
      keys.forEach(key => {
        if (key.startsWith(prefix)) {
          this.storage.removeItem(key)
        }
      })
    } catch (error) {
      console.error('Cache clear prefix error:', error)
    }
  }
  
  /**
   * Clear all cache items
   */
  clear(): void {
    try {
      this.storage.clear()
    } catch (error) {
      console.error('Cache clear error:', error)
    }
  }
  
  /**
   * Get or fetch: return cached data or fetch new data
   */
  async getOrFetch<T>(
    key: string,
    fetcher: () => Promise<T>,
    options: CacheOptions = {}
  ): Promise<T> {
    // Try cache first
    const cached = this.get<T>(key)
    if (cached !== null) {
      return cached
    }
    
    // Fetch new data
    const data = await fetcher()
    this.set(key, data, options)
    return data
  }
}

// Singleton instances
export const localCache = new CacheManager('localStorage')
export const sessionCache = new CacheManager('sessionStorage')

// Predefined cache keys and TTLs
export const CACHE_KEYS = {
  TEAMS: 'teams',
  TEAM_PREFIX: 'team:',
  PROJECT_PREFIX: 'project:',
  VIDEO_PREFIX: 'video:',
  USER_PROFILE: 'user:profile',
} as const

export const CACHE_TTL = {
  SHORT: 1 * 60 * 1000,      // 1 minute
  MEDIUM: 5 * 60 * 1000,     // 5 minutes
  LONG: 15 * 60 * 1000,      // 15 minutes
  HOUR: 60 * 60 * 1000,      // 1 hour
} as const

/**
 * Helper to generate cache keys
 */
export function getCacheKey(prefix: string, id: string | number): string {
  return `${prefix}${id}`
}

/**
 * Clear all app caches
 */
export function clearAllCaches(): void {
  localCache.clear()
  sessionCache.clear()
}

/**
 * Clear team-related caches
 */
export function clearTeamCaches(): void {
  localCache.remove(CACHE_KEYS.TEAMS)
  localCache.clearPrefix(CACHE_KEYS.TEAM_PREFIX)
}

/**
 * Clear project-related caches
 */
export function clearProjectCaches(): void {
  localCache.clearPrefix(CACHE_KEYS.PROJECT_PREFIX)
}

/**
 * Clear video-related caches
 */
export function clearVideoCaches(): void {
  localCache.clearPrefix(CACHE_KEYS.VIDEO_PREFIX)
}
