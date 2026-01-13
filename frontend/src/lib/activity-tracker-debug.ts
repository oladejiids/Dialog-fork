import { activityTracker } from './activity-tracker';

/**
 * Debug utilities for activity tracker
 * Use in browser console: window.activityTrackerDebug
 */
export const activityTrackerDebug = {
  /**
   * Get current queue status
   */
  getStatus() {
    const status = activityTracker.getQueueStatus();
    console.log('Activity Tracker Status:', {
      queueSize: status.size,
      oldestActivityAge: `${Math.round(status.oldestAge / 1000)}s ago`,
      failedActivities: status.failedCount,
    });
    return status;
  },

  /**
   * Clear the retry queue
   */
  clearQueue() {
    activityTracker.clearQueue();
    console.log('Activity queue cleared');
  },

  /**
   * Enable verbose logging
   */
  enableVerboseLogging() {
    console.log('Verbose activity tracking enabled');
    // You can add more detailed logging here if needed
  },

  /**
   * Show help
   */
  help() {
    console.log(`
Activity Tracker Debug Commands:
--------------------------------
activityTrackerDebug.getStatus()          - Show current queue status
activityTrackerDebug.clearQueue()         - Clear all queued activities
activityTrackerDebug.enableVerboseLogging() - Enable verbose logging
activityTrackerDebug.help()               - Show this help message

All activity tracking logs are prefixed with [ActivityTracker]
    `);
  },
};

// Expose to window for debugging
if (typeof window !== 'undefined') {
  (window as any).activityTrackerDebug = activityTrackerDebug;
  console.log('Activity Tracker Debug available at: window.activityTrackerDebug');
  console.log('Type: activityTrackerDebug.help() for available commands');
}
