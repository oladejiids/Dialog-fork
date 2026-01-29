import { useEffect, useState, useCallback } from 'react'
import { Bell, Check, Flag, BellOff } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { apiUrl } from '@/lib/api'
import { useNavigate } from 'react-router-dom'
import { useBrowserNotifications } from '@/hooks/use-browser-notifications'
import { toast } from 'sonner'

type Notification = {
  id: string
  type: string
  title: string
  message: string
  linkUrl?: string
  read: boolean
  createdAt: string
  readAt?: string
  videoId?: string
  commentId?: string
  actorId?: string
  actor?: {
    id: string
    name: string
    avatarUrl?: string
  }
}

export function NotificationTray() {
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()

  // Use browser notifications hook to show system notifications
  const { requestPermission, getPermissionStatus, isSupported } = useBrowserNotifications(notifications)
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | null>(null)

  // Check permission status on mount and when it might change
  useEffect(() => {
    if (isSupported) {
      setNotificationPermission(getPermissionStatus())
      
      // Listen for permission changes (e.g., user changes in browser settings)
      const checkPermission = () => {
        setNotificationPermission(getPermissionStatus())
      }
      
      // Check periodically in case user changes permission in browser settings
      const interval = setInterval(checkPermission, 2000)
      
      return () => clearInterval(interval)
    }
  }, [isSupported, getPermissionStatus])

  const handleEnableNotifications = async () => {
    const granted = await requestPermission()
    setNotificationPermission(getPermissionStatus())
    if (granted) {
      toast.success('Browser notifications enabled', {
        description: 'You\'ll now receive system notifications for new messages.',
      })
    } else {
      toast.error('Notification permission denied', {
        description: 'Please enable notifications in your browser settings to receive alerts.',
      })
    }
  }

  const fetchNotifications = useCallback(async () => {
    try {
      const response = await fetch(apiUrl('/notifications?limit=20'), {
        credentials: 'include',
      })
      if (response.ok) {
        const data = await response.json()
        setNotifications(data)
        // Update unread count based on fetched notifications
        const unread = data.filter((n: Notification) => !n.read).length
        setUnreadCount(unread)
      }
    } catch (error) {
      console.error('Failed to fetch notifications:', error)
    }
  }, [])

  const fetchUnreadCount = useCallback(async () => {
    try {
      const response = await fetch(apiUrl('/notifications/unread-count'), {
        credentials: 'include',
      })
      if (response.ok) {
        const data = await response.json()
        setUnreadCount(data.count)
      }
    } catch (error) {
      console.error('Failed to fetch unread count:', error)
    }
  }, [])

  useEffect(() => {
    fetchUnreadCount()
    // Also fetch notifications in the background to detect new ones for system notifications
    fetchNotifications()
    // Poll for new notifications every 2 minutes (120 seconds)
    const interval = setInterval(() => {
      fetchUnreadCount()
      fetchNotifications() // Also fetch full notifications to detect new ones
    }, 120000)
    return () => clearInterval(interval)
  }, [fetchUnreadCount, fetchNotifications])

  useEffect(() => {
    if (open) {
      fetchNotifications()
    }
  }, [open, fetchNotifications])

  const markAsRead = async (notificationId: string) => {
    try {
      const response = await fetch(apiUrl(`/notifications/${notificationId}/read`), {
        method: 'PATCH',
        credentials: 'include',
      })
      if (response.ok) {
        setNotifications(prev =>
          prev.map(n => (n.id === notificationId ? { ...n, read: true } : n))
        )
        fetchUnreadCount()
      }
    } catch (error) {
      console.error('Failed to mark notification as read:', error)
    }
  }

  const markAsUnread = async (notificationId: string) => {
    try {
      const response = await fetch(apiUrl(`/notifications/${notificationId}/unread`), {
        method: 'PATCH',
        credentials: 'include',
      })
      if (response.ok) {
        setNotifications(prev =>
          prev.map(n => (n.id === notificationId ? { ...n, read: false } : n))
        )
        fetchUnreadCount()
      }
    } catch (error) {
      console.error('Failed to mark notification as unread:', error)
    }
  }

  const markAllAsRead = async () => {
    setLoading(true)
    try {
      const response = await fetch(apiUrl('/notifications/read-all'), {
        method: 'POST',
        credentials: 'include',
      })
      if (response.ok) {
        setNotifications(prev => prev.map(n => ({ ...n, read: true })))
        setUnreadCount(0)
      }
    } catch (error) {
      console.error('Failed to mark all as read:', error)
    } finally {
      setLoading(false)
    }
  }

  const handleNotificationClick = (notification: Notification) => {
    if (!notification.read) {
      markAsRead(notification.id)
    }
    if (notification.linkUrl) {
      setOpen(false)
      navigate(notification.linkUrl)
    }
  }

  const formatTime = (dateString: string) => {
    const date = new Date(dateString)
    const now = new Date()
    const diff = now.getTime() - date.getTime()
    const minutes = Math.floor(diff / 60000)
    const hours = Math.floor(diff / 3600000)
    const days = Math.floor(diff / 86400000)

    if (minutes < 1) return 'Just now'
    if (minutes < 60) return `${minutes}m ago`
    if (hours < 24) return `${hours}h ago`
    if (days < 7) return `${days}d ago`
    return date.toLocaleDateString()
  }

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative">
          <Bell className="h-5 w-5" />
          {unreadCount > 0 && (
            <span className="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-destructive text-[10px] font-bold text-destructive-foreground">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 max-h-[500px] overflow-y-auto">
        <div className="flex items-center justify-between p-2">
          <span className="font-semibold">Notifications</span>
          {unreadCount > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={markAllAsRead}
              disabled={loading}
              className="h-8 text-xs"
            >
              Mark all read
            </Button>
          )}
        </div>
        {/* Show notification permission prompt if not granted */}
        {isSupported && notificationPermission !== 'granted' && (
          <>
            <div className="px-3 py-2 border-b">
              <div className="flex items-center gap-2 text-xs text-muted-foreground mb-2">
                {notificationPermission === 'denied' ? (
                  <>
                    <BellOff className="h-3 w-3" />
                    <span>Notifications blocked</span>
                  </>
                ) : (
                  <>
                    <Bell className="h-3 w-3" />
                    <span>Enable browser notifications</span>
                  </>
                )}
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={handleEnableNotifications}
                className="w-full h-7 text-xs"
                disabled={notificationPermission === 'denied'}
              >
                {notificationPermission === 'denied' ? 'Enable in browser settings' : 'Enable notifications'}
              </Button>
              {notificationPermission === 'denied' && (
                <p className="text-xs text-muted-foreground mt-1">
                  Notifications were blocked. Please enable them in your browser settings.
                </p>
              )}
            </div>
            <DropdownMenuSeparator />
          </>
        )}
        {notifications.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted-foreground">
            No notifications yet
          </div>
        ) : (
          notifications.map((notification) => (
            <div key={notification.id} className="group relative">
              <DropdownMenuItem
                className={`flex-col items-start gap-1 p-3 cursor-pointer ${
                  !notification.read ? 'bg-accent/50' : ''
                }`}
                onClick={() => handleNotificationClick(notification)}
              >
                <div className="flex w-full items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      {!notification.read && (
                        <div className="h-2 w-2 rounded-full bg-blue-500 flex-shrink-0" />
                      )}
                      <span className="font-medium text-sm truncate">
                        {notification.title}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
                      {notification.message}
                    </p>
                    <span className="text-xs text-muted-foreground mt-1">
                      {formatTime(notification.createdAt)}
                    </span>
                  </div>
                </div>
              </DropdownMenuItem>
              <div className="absolute top-2 right-2 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                {notification.read ? (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6"
                    onClick={(e) => {
                      e.stopPropagation()
                      markAsUnread(notification.id)
                    }}
                    title="Mark as unread"
                  >
                    <Flag className="h-3 w-3" />
                  </Button>
                ) : (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6"
                    onClick={(e) => {
                      e.stopPropagation()
                      markAsRead(notification.id)
                    }}
                    title="Mark as read"
                  >
                    <Check className="h-3 w-3" />
                  </Button>
                )}
              </div>
            </div>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
