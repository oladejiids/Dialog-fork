import { useEffect, useRef, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'

type Notification = {
  id: string
  type: string
  title: string
  message: string
  linkUrl?: string
  read: boolean
  createdAt: string
}

/**
 * Hook to manage browser/system notifications
 * Shows native OS notifications when new notifications arrive
 */
export function useBrowserNotifications(notifications: Notification[]) {
  const navigate = useNavigate()
  const shownNotificationIds = useRef<Set<string>>(new Set())
  const permissionRequested = useRef(false)
  const initialLoadComplete = useRef(false)
  const previousNotificationIds = useRef<Set<string>>(new Set())

  // Request notification permission on mount
  useEffect(() => {
    if (permissionRequested.current) return
    permissionRequested.current = true

    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().then((permission) => {
        if (permission === 'granted') {
          console.log('Browser notification permission granted')
        } else {
          console.log('Browser notification permission denied')
        }
      })
    }
  }, [])

  // Mark initial load as complete after first render
  useEffect(() => {
    if (!initialLoadComplete.current) {
      // Mark all initial notifications as "seen" so we don't show system notifications for them
      notifications.forEach((notification) => {
        previousNotificationIds.current.add(notification.id)
        // Only mark unread ones as shown to prevent system notifications
        if (!notification.read) {
          shownNotificationIds.current.add(notification.id)
        }
      })
      // Mark as complete even if notifications array is empty (initial state)
      initialLoadComplete.current = true
    }
  }, [notifications])

  // Show system notifications for new unread notifications
  useEffect(() => {
    // Don't show notifications until initial load is complete
    if (!initialLoadComplete.current) {
      return
    }

    // Check if notifications are supported
    if (!('Notification' in window) || Notification.permission !== 'granted') {
      return
    }

    // Get current notification IDs
    const currentNotificationIds = new Set(notifications.map(n => n.id))

    // Find new notifications (ones that weren't in the previous set)
    const newNotifications = notifications.filter(
      (notification) => !previousNotificationIds.current.has(notification.id)
    )

    // Filter for new unread notifications that haven't been shown yet
    const newUnreadNotifications = newNotifications.filter(
      (notification) => !notification.read && !shownNotificationIds.current.has(notification.id)
    )

    // Update previous notification IDs
    previousNotificationIds.current = currentNotificationIds

    // Show system notification for each new unread notification
    newUnreadNotifications.forEach((notification) => {
      // Mark as shown
      shownNotificationIds.current.add(notification.id)

      // Create and show the system notification
      const systemNotification = new Notification(notification.title, {
        body: notification.message,
        icon: '/assets/favicon.png',
        badge: '/assets/favicon.png',
        tag: notification.id, // Prevent duplicate notifications
        requireInteraction: false, // Auto-dismiss after a few seconds
        silent: false, // Play notification sound
      })

      // Handle click on notification
      systemNotification.onclick = () => {
        window.focus() // Focus the window
        systemNotification.close()

        // Navigate to the link if provided
        if (notification.linkUrl) {
          navigate(notification.linkUrl)
        }
      }

      // Auto-close after 5 seconds
      setTimeout(() => {
        systemNotification.close()
      }, 5000)
    })
  }, [notifications, navigate])

  // Function to manually request permission (can be called from UI)
  const requestPermission = useCallback(async (): Promise<boolean> => {
    if (!('Notification' in window)) {
      console.warn('This browser does not support notifications')
      return false
    }

    if (Notification.permission === 'granted') {
      return true
    }

    if (Notification.permission === 'denied') {
      console.warn('Notification permission was previously denied')
      return false
    }

    const permission = await Notification.requestPermission()
    return permission === 'granted'
  }, [])

  // Function to check current permission status
  const getPermissionStatus = useCallback((): NotificationPermission | null => {
    if (!('Notification' in window)) {
      return null
    }
    return Notification.permission
  }, [])

  return {
    requestPermission,
    getPermissionStatus,
    isSupported: 'Notification' in window,
  }
}

