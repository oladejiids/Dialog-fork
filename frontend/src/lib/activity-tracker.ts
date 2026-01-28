import { apiRequest } from './api';

interface QueuedActivity {
  id: string;
  idempotencyKey: string; // Unique key to prevent duplicates
  callId: string;
  payload: ActivityPayload;
  attempts: number;
  lastAttempt: number;
  createdAt: number;
}

export interface ActivityPayload {
  activityType: 'device_switch' | 'speaker_toggle' | 'mic_toggle' | 'camera_toggle' | 'caption_toggle';
  action?: string;
  deviceType?: string;
  deviceId?: string;
  deviceName?: string;
  fromDevice?: { id: string; name: string };
  toDevice?: { id: string; name: string };
  idempotencyKey?: string; // Added to payload for backend deduplication
}

class ActivityTracker {
  private queue: QueuedActivity[] = [];
  private retryInterval: number | null = null;
  private readonly MAX_RETRIES = 5;
  private readonly RETRY_DELAY = 10000; // 10 seconds
  private readonly MAX_QUEUE_SIZE = 50;
  private readonly MAX_AGE = 3600000; // 1 hour
  private recentActivities: Set<string> = new Set(); // Track recent activity keys to prevent duplicates
  private readonly RECENT_WINDOW = 5000; // 5 seconds deduplication window
  private throttleTimers: Map<string, number> = new Map(); // Throttle rapid events

  constructor() {
    this.startRetryLoop();
    this.loadQueueFromStorage();
    this.startDeduplicationCleanup();
  }

  /**
   * Log an activity with automatic retry on failure
   * Includes deduplication and throttling
   */
  async logActivity(callId: string, payload: ActivityPayload): Promise<void> {
    // Generate idempotency key based on activity content
    const idempotencyKey = this.generateIdempotencyKey(callId, payload);
    
    // Check for duplicate in recent window
    if (this.recentActivities.has(idempotencyKey)) {
      return;
    }

    // Check if already in queue
    if (this.queue.some(q => q.idempotencyKey === idempotencyKey)) {
      return;
    }

    // Throttle rapid events (same activity type within 1 second)
    const throttleKey = `${callId}-${payload.activityType}`;
    const now = Date.now();
    const lastTime = this.throttleTimers.get(throttleKey) || 0;
    
    if (now - lastTime < 1000 && payload.activityType !== 'device_switch') {
      return;
    }
    
    this.throttleTimers.set(throttleKey, now);

    // Add idempotency key to payload
    payload.idempotencyKey = idempotencyKey;

    // Mark as recent to prevent duplicates
    this.recentActivities.add(idempotencyKey);
    setTimeout(() => this.recentActivities.delete(idempotencyKey), this.RECENT_WINDOW);

    try {
      await apiRequest(`calls/${callId}/activities`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    } catch (err) {
      console.error('[ActivityTracker] Failed to log activity, queuing for retry', err);
      this.addToQueue(callId, payload, idempotencyKey);
    }
  }

  /**
   * Generate unique idempotency key for an activity
   */
  private generateIdempotencyKey(callId: string, payload: ActivityPayload): string {
    const timestamp = Math.floor(Date.now() / 1000); // Round to nearest second
    
    // Create a deterministic key based on activity content
    let keyParts = [callId, payload.activityType, timestamp];
    
    if (payload.action) keyParts.push(payload.action);
    if (payload.deviceType) keyParts.push(payload.deviceType);
    if (payload.deviceId) keyParts.push(payload.deviceId);
    if (payload.fromDevice?.id) keyParts.push(payload.fromDevice.id);
    if (payload.toDevice?.id) keyParts.push(payload.toDevice.id);
    
    return keyParts.join('-');
  }

  /**
   * Add failed activity to retry queue
   */
  private addToQueue(callId: string, payload: ActivityPayload, idempotencyKey: string): void {
    // Clean up old activities first
    this.cleanupOldActivities();

    // Double-check for duplicate (shouldn't happen but extra safety)
    if (this.queue.some(q => q.idempotencyKey === idempotencyKey)) {
      return;
    }

    // Check queue size limit
    if (this.queue.length >= this.MAX_QUEUE_SIZE) {
      console.warn('[ActivityTracker] Queue full, removing oldest item');
      this.queue.shift();
    }

    const activity: QueuedActivity = {
      id: `${Date.now()}-${Math.random()}`,
      idempotencyKey,
      callId,
      payload,
      attempts: 0,
      lastAttempt: 0,
      createdAt: Date.now(),
    };

    this.queue.push(activity);
    this.saveQueueToStorage();
  }

  /**
   * Start periodic retry loop
   */
  private startRetryLoop(): void {
    if (this.retryInterval) return;

    this.retryInterval = window.setInterval(() => {
      this.processQueue();
    }, this.RETRY_DELAY);
  }

  /**
   * Start periodic cleanup of deduplication set
   */
  private startDeduplicationCleanup(): void {
    setInterval(() => {
      // Cleanup old throttle timers
      const now = Date.now();
      for (const [key, time] of this.throttleTimers.entries()) {
        if (now - time > 60000) { // Remove entries older than 1 minute
          this.throttleTimers.delete(key);
        }
      }
    }, 60000); // Clean every minute
  }

  /**
   * Stop retry loop
   */
  stop(): void {
    if (this.retryInterval) {
      clearInterval(this.retryInterval);
      this.retryInterval = null;
    }
  }

  /**
   * Process queued activities
   */
  private async processQueue(): Promise<void> {
    if (this.queue.length === 0) return;

    const now = Date.now();
    const toRetry = this.queue.filter(
      (activity) =>
        activity.attempts < this.MAX_RETRIES &&
        now - activity.lastAttempt > this.getBackoffDelay(activity.attempts)
    );

    if (toRetry.length === 0) {
      // Clean up activities that have exceeded max retries
      const failed = this.queue.filter((a) => a.attempts >= this.MAX_RETRIES);
      if (failed.length > 0) {
        console.warn(`[ActivityTracker] Discarded ${failed.length} activities after max retries`);
        this.queue = this.queue.filter((a) => a.attempts < this.MAX_RETRIES);
        this.saveQueueToStorage();
      }
      return;
    }

    for (const activity of toRetry) {
      await this.retryActivity(activity);
    }

    this.saveQueueToStorage();
  }

  /**
   * Retry a single activity
   */
  private async retryActivity(activity: QueuedActivity): Promise<void> {
    activity.attempts++;
    activity.lastAttempt = Date.now();

    try {
      await apiRequest(`calls/${activity.callId}/activities`, {
        method: 'POST',
        body: JSON.stringify(activity.payload),
      });

      this.queue = this.queue.filter((a) => a.id !== activity.id);
    } catch (err) {
      if (activity.attempts >= this.MAX_RETRIES) {
        console.error('[ActivityTracker] Activity failed after max retries', err);
        this.queue = this.queue.filter((a) => a.id !== activity.id);
      }
    }
  }

  /**
   * Calculate exponential backoff delay
   */
  private getBackoffDelay(attempts: number): number {
    // Exponential backoff: 10s, 20s, 40s, 80s, 160s
    return this.RETRY_DELAY * Math.pow(2, attempts);
  }

  /**
   * Remove activities older than MAX_AGE
   */
  private cleanupOldActivities(): void {
    const now = Date.now();
    const before = this.queue.length;
    this.queue = this.queue.filter((activity) => now - activity.createdAt < this.MAX_AGE);

    if (before !== this.queue.length) {
      this.saveQueueToStorage();
    }
  }

  /**
   * Save queue to localStorage for persistence across page reloads
   */
  private saveQueueToStorage(): void {
    try {
      localStorage.setItem('activity_queue', JSON.stringify(this.queue));
    } catch (err) {
      console.error('[ActivityTracker] Failed to save queue to storage', err);
    }
  }

  /**
   * Load queue from localStorage
   */
  private loadQueueFromStorage(): void {
    try {
      const stored = localStorage.getItem('activity_queue');
      if (stored) {
        this.queue = JSON.parse(stored);
        this.cleanupOldActivities();
      }
    } catch (err) {
      console.error('[ActivityTracker] Failed to load queue', err);
      this.queue = [];
    }
  }

  /**
   * Get queue status for debugging
   */
  getQueueStatus(): { size: number; oldestAge: number; failedCount: number } {
    const now = Date.now();
    return {
      size: this.queue.length,
      oldestAge: this.queue.length > 0 ? now - Math.min(...this.queue.map((a) => a.createdAt)) : 0,
      failedCount: this.queue.filter((a) => a.attempts >= this.MAX_RETRIES).length,
    };
  }

  /**
   * Clear the queue (for testing/debugging)
   */
  clearQueue(): void {
    this.queue = [];
    this.saveQueueToStorage();
  }
}

// Singleton instance
export const activityTracker = new ActivityTracker();

// Cleanup on page unload
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    activityTracker.stop();
  });
}
