import { useCallback, useEffect, useState } from 'react'
import { useDialog } from '@/context/DialogContext'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { Separator } from '@/components/ui/separator'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { DateTimePicker } from '@/components/ui/date-time-picker'
import { TimezoneSelector } from '@/components/ui/timezone-selector'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from '@/components/ui/popover'
import { Video, Calendar, CheckSquare, X, Repeat, Check, Copy } from 'lucide-react'
import { getCurrentTimezoneInfo, STANDARD_TIMEZONES } from '@/lib/timezones'
import type { TimezoneInfo } from '@/lib/timezones'
import { cn } from '@/lib/utils'
import { ProjectSelector } from '@/components/partials/project-selector'
import type { CalendarEvent } from '@/types/calendar-event'

interface EventCreationDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onEventCreated: () => void
  eventToEdit?: CalendarEvent | null
  mode?: 'create' | 'edit'
  onEventUpdated?: () => void
}

interface Participant {
  id: string
  email: string
  name: string
  role: 'organizer' | 'attendee'
  avatarUrl?: string
}

interface SearchUser {
  id: string
  email: string
  name: string
  avatarUrl?: string
}

export default function EventCreationDialog({
  open,
  onOpenChange,
  onEventCreated,
  eventToEdit,
  mode = 'create',
  onEventUpdated,
}: EventCreationDialogProps) {
  const { alert } = useDialog()
  const isEditingMeeting = mode === 'edit' && eventToEdit?.type === 'meeting'
  const [eventType, setEventType] = useState<'meeting' | 'task'>('meeting')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [startDate, setStartDate] = useState<Date | undefined>(new Date())
  const [endDate, setEndDate] = useState<Date | undefined>(() => {
    const date = new Date()
    date.setHours(date.getHours() + 1)
    return date
  })
  const [allDay, setAllDay] = useState(false)
  const [includeDialogMeet, setIncludeDialogMeet] = useState(true)
  const [meetingCode, setMeetingCode] = useState('')
  const [meetingCodeLoading, setMeetingCodeLoading] = useState(false)
  const [copiedMeetingLink, setCopiedMeetingLink] = useState(false)
  const [projectSlug, setProjectSlug] = useState('')
  const [location, setLocation] = useState('')
  const [locationOptions, setLocationOptions] = useState<string[]>([])
  const [locationPopoverOpen, setLocationPopoverOpen] = useState(false)
  const [isLoadingLocations, setIsLoadingLocations] = useState(false)
  const [meetingType, setMeetingType] = useState('general')
  const [recurrence, setRecurrence] = useState('never')
  const [recurrenceEndDate, setRecurrenceEndDate] = useState<Date | undefined>()
  const [loading, setLoading] = useState(false)
  const [participants, setParticipants] = useState<Participant[]>([])
  const [participantInput, setParticipantInput] = useState('')
  const [selectedTimezone, setSelectedTimezone] = useState<TimezoneInfo>(() => {
    // Try to load saved calendar timezone from localStorage first
    try {
      const savedTz = localStorage.getItem('calendar:timezone')
      if (savedTz) {
        const found = STANDARD_TIMEZONES.find(tz => tz.value === savedTz)
        if (found) {
          return found
        }
      }
    } catch (e) {
      console.error('Failed to load calendar timezone from localStorage:', e)
    }
    // Fallback to browser timezone
    return getCurrentTimezoneInfo()
  })
  const [searchResults, setSearchResults] = useState<Participant[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [showParticipantDropdown, setShowParticipantDropdown] = useState(false)

  const convertFromUtc = (date: Date, offset: string): Date => {
    // Convert UTC timestamp to the wall-clock time for the selected timezone
    // and return a Date whose displayed time matches that wall-clock time.
    const match = offset.match(/UTC([+-])(\d+)(?::(\d+))?/)
    if (!match) return new Date(date)

    const sign = match[1] === '+' ? 1 : -1
    const offsetHours = parseInt(match[2], 10)
    const offsetMinutes = match[3] ? parseInt(match[3], 10) : 0
    const totalOffsetMinutes = sign * (offsetHours * 60 + offsetMinutes)

    // Shift the UTC timestamp into the target timezone to get its wall-clock components.
    const localMs = date.getTime() + totalOffsetMinutes * 60_000
    const localDate = new Date(localMs)

    // Build a new Date interpreted in the browser's timezone but carrying the
    // desired wall-clock fields so DateTimePicker shows the correct values.
    return new Date(
      localDate.getUTCFullYear(),
      localDate.getUTCMonth(),
      localDate.getUTCDate(),
      localDate.getUTCHours(),
      localDate.getUTCMinutes(),
      localDate.getUTCSeconds(),
      localDate.getUTCMilliseconds(),
    )
  }

  const convertToUtc = (date: Date, offset: string): Date => {
    // The Date picker gives us a Date object with wall-clock time in browser timezone
    // We need to interpret those wall-clock values as being in the selected timezone
    // Then convert to UTC
    // 
    // offset format: UTC+05:30 or UTC-08:00
    // Example: User sees "2:00 PM" in UI and selected timezone is UTC+08:00
    // We want to interpret "2:00 PM" as "2:00 PM in UTC+08:00" = 6:00 AM UTC
    
    const match = offset.match(/UTC([+-])(\d+)(?::(\d+))?/)
    if (!match) return date
    
    // Extract the wall-clock time components (these are in browser's local timezone)
    const year = date.getFullYear()
    const month = date.getMonth()
    const day = date.getDate()
    const hours = date.getHours()
    const minutes = date.getMinutes()
    const seconds = date.getSeconds()
    const ms = date.getMilliseconds()
    
    // Create a UTC date with these wall-clock values (treating them as UTC)
    const naiveUtc = Date.UTC(year, month, day, hours, minutes, seconds, ms)
    
    // Now apply the timezone offset to get the actual UTC time
    // If timezone is UTC+08:00, we subtract 8 hours to get UTC
    // If timezone is UTC-05:00, we add 5 hours to get UTC
    const sign = match[1] === '+' ? -1 : 1
    const offsetHours = parseInt(match[2], 10)
    const offsetMinutes = match[3] ? parseInt(match[3], 10) : 0
    const totalOffsetMs = sign * (offsetHours * 60 + offsetMinutes) * 60_000
    
    return new Date(naiveUtc + totalOffsetMs)
  }

  const handleTimezoneChange = (newTimezone: TimezoneInfo) => {
    // When user changes timezone, keep the same wall-clock time
    // but interpret it in the new timezone
    setSelectedTimezone(newTimezone)
    
    // Save to localStorage so it becomes the default for future events
    try {
      localStorage.setItem('calendar:timezone', newTimezone.value)
    } catch (e) {
      console.error('Failed to save timezone to localStorage:', e)
    }
  }

  const fetchMeetingCode = useCallback(async () => {
    if (meetingCode || meetingCodeLoading) return
    setMeetingCodeLoading(true)
    try {
      const response = await fetch('/api/v1/calls/meeting-code', {
        credentials: 'include',
      })
      if (response.ok) {
        const data = await response.json()
        setMeetingCode(data.meetingCode || '')
      }
    } catch (error) {
      console.error('Failed to fetch meeting code:', error)
    } finally {
      setMeetingCodeLoading(false)
    }
  }, [meetingCode, meetingCodeLoading])

  // Fetch current user as participant
  useEffect(() => {
    const fetchCurrentUser = async () => {
      try {
        const response = await fetch('/api/v1/users/me', {
          credentials: 'include',
        })
        if (response.ok) {
          const user = await response.json()
          setParticipants([{
            id: user.id,
            email: user.email,
            name: user.name || user.email,
            role: 'organizer',
            avatarUrl: user.avatarUrl,
          }])
        }
      } catch (error) {
        console.error('Failed to fetch current user:', error)
      }
    }

    if (open) {
      fetchCurrentUser()
      if (includeDialogMeet && !isEditingMeeting) {
        fetchMeetingCode()
      }
    }
  }, [fetchMeetingCode, includeDialogMeet, open, isEditingMeeting])

  // Load event data when editing
  useEffect(() => {
    if (!eventToEdit || mode !== 'edit') return
    setEventType(eventToEdit.type === 'task' ? 'task' : 'meeting')
    setIncludeDialogMeet(eventToEdit.type === 'meeting')
    setTitle(eventToEdit.title || '')
    setDescription(eventToEdit.description || '')
    setProjectSlug(eventToEdit.projectSlug || '')
    setAllDay(!!eventToEdit.allDay)
    setMeetingCode(eventToEdit.meetingCode || '')

    // Load the timezone first
    let displayTimezone = selectedTimezone
    if (eventToEdit.timezone) {
      const tz = STANDARD_TIMEZONES.find((t) => t.value === eventToEdit.timezone)
      if (tz) {
        displayTimezone = tz
        setSelectedTimezone(tz)
      }
    }

    // Convert UTC times from server to the display timezone
    if (eventToEdit.startTime) {
      const utcDate = new Date(eventToEdit.startTime)
      const localDate = convertFromUtc(utcDate, displayTimezone.offset)
      setStartDate(localDate)
    } else {
      setStartDate(undefined)
    }
    
    if (eventToEdit.endTime) {
      const utcDate = new Date(eventToEdit.endTime)
      const localDate = convertFromUtc(utcDate, displayTimezone.offset)
      setEndDate(localDate)
    } else {
      setEndDate(undefined)
    }
  }, [eventToEdit, mode, selectedTimezone])

  const searchParticipants = async (query: string) => {
    setIsSearching(true)
    try {
      const response = await fetch('/api/v1/users/search', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: query.trim() }),
      })

      if (response.ok) {
        const users: SearchUser[] = await response.json()
        setSearchResults(users.map((user) => ({
          id: user.id,
          email: user.email,
          name: user.name,
          role: 'attendee' as const,
          avatarUrl: user.avatarUrl,
        })))
      } else {
        setSearchResults([])
      }
    } catch (error) {
      console.error('Failed to search users:', error)
      setSearchResults([])
    } finally {
      setIsSearching(false)
    }
  }

  const fetchLocationOptions = async () => {
    if (isLoadingLocations || locationOptions.length > 0) return
    setIsLoadingLocations(true)
    try {
      const response = await fetch('/api/v1/me/locations', {
        method: 'GET',
        credentials: 'include',
      })
      if (response.ok) {
        const values = await response.json()
        setLocationOptions(Array.isArray(values) ? values : [])
      }
    } catch (error) {
      console.error('Failed to load locations:', error)
    } finally {
      setIsLoadingLocations(false)
    }
  }

  const addParticipantFromSearch = (participant: Participant) => {
    if (!participants.find(p => p.id === participant.id)) {
      setParticipants([...participants, participant])
    }
    setParticipantInput('')
    setSearchResults([])
    setShowParticipantDropdown(false)
  }

  const removeParticipant = (userId: string) => {
    setParticipants(participants.filter(p => p.id !== userId))
  }

  const getRecurrenceRule = (): string => {
    if (recurrence === 'never') return ''
    
    const freq = recurrence.toUpperCase()
    if (recurrenceEndDate) {
      return `FREQ=${freq};UNTIL=${recurrenceEndDate.toISOString().split('T')[0].replace(/-/g, '')}`
    }
    return `FREQ=${freq}`
  }

  const handleCreate = async () => {
    if (!title.trim() || !startDate) return

    if (eventType === 'meeting' && includeDialogMeet && !projectSlug) return

    setLoading(true)
    try {
      const invitedUserIds = participants
        .filter(p => p.role !== 'organizer')
        .map(p => p.id)

      const startUtc = convertToUtc(startDate, selectedTimezone.offset)
      const endUtc = endDate ? convertToUtc(endDate, selectedTimezone.offset) : undefined
      const recurrenceEndUtc = recurrenceEndDate ? convertToUtc(recurrenceEndDate, selectedTimezone.offset) : undefined

      if (eventType === 'meeting' && includeDialogMeet) {
        const url = isEditingMeeting && eventToEdit?.callId
          ? `/api/v1/calls/${eventToEdit.callId}`
          : '/api/v1/calls'
        
        const response = await fetch(url, {
          method: isEditingMeeting ? 'PUT' : 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: title.trim(),
            description: description.trim() || undefined,
            projectSlug,
            scheduledStartTime: startUtc.toISOString(),
            scheduledEndTime: endUtc?.toISOString(),
            timezone: selectedTimezone.value,
            recurrenceRule: getRecurrenceRule() || undefined,
            recurrenceEndDate: recurrenceEndUtc?.toISOString(),
            invitedUserIds: invitedUserIds.length > 0 ? invitedUserIds : undefined,
            inviteWholeTeam: false,
            location: location.trim() || undefined,
            meetingCode: includeDialogMeet && meetingCode ? meetingCode : undefined,
          }),
        })

        if (!response.ok) {
          const error = await response.json()
          throw new Error(error.message || 'Failed to save call')
        }
      } else if (eventType === 'task') {
        const response = await fetch('/api/v1/tasks', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: title.trim(),
            description: description.trim() || undefined,
            dueDate: startDate.toISOString(),
          }),
        })

        if (!response.ok) {
          const error = await response.json()
          throw new Error(error.message || 'Failed to create task')
        }
      }

      if (isEditingMeeting) {
        onEventUpdated?.()
      } else {
        onEventCreated()
      }
      window.dispatchEvent(new CustomEvent('calendar:events-changed'))
      if (includeDialogMeet && !isEditingMeeting) {
        setMeetingCode('')
        setMeetingCodeLoading(false)
        fetchMeetingCode()
      }
      onOpenChange(false)
    } catch (error) {
      console.error('Failed to save event:', error)
      alert(error instanceof Error ? error.message : 'Failed to save event')
    } finally {
      setLoading(false)
    }
  }

  const meetingLink = meetingCode ? `${window.location.origin}/live-call/${encodeURIComponent(meetingCode)}` : ''

  const handleCopyMeetingLink = async () => {
    if (!meetingLink) return
    try {
      await navigator.clipboard.writeText(meetingLink)
      setCopiedMeetingLink(true)
      setTimeout(() => setCopiedMeetingLink(false), 1500)
    } catch (error) {
      console.error('Failed to copy meeting link:', error)
    }
  }

  const handleOpenChange = (newOpen: boolean) => {
    if (!newOpen) {
      // Reset form when closing
      setTitle('')
      setDescription('')
      setStartDate(new Date())
      setEndDate(() => {
        const date = new Date()
        date.setHours(date.getHours() + 1)
        return date
      })
      setAllDay(false)
      setIncludeDialogMeet(true)
      setMeetingCode('')
      setMeetingCodeLoading(false)
      setEventType('meeting')
      setProjectSlug('')
    }
    onOpenChange(newOpen)
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md max-h-[calc(100vh-4rem)] flex flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle>{isEditingMeeting ? 'Edit Meeting' : 'Create New Event'}</DialogTitle>
          <DialogDescription>
            {isEditingMeeting ? 'Update meeting details' : 'Schedule a meeting, task, or all-day event'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 overflow-y-auto flex-1 pr-2 -mr-2">{/* Scrollable content area */}
          {/* Event Type Tabs */}
          <Tabs
            value={eventType}
            onValueChange={(value) =>
              setEventType(value as 'meeting' | 'task')
            }
          >
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="meeting" className="gap-2">
                <Calendar className="h-4 w-4" />
                <span className="hidden sm:inline">Meeting</span>
              </TabsTrigger>
              <TabsTrigger value="task" className="gap-2" disabled>
                <CheckSquare className="h-4 w-4" />
                <span className="hidden sm:inline">Task</span>
              </TabsTrigger>
            </TabsList>

            {/* Title Input */}
            <div className="mt-4 space-y-2">
              <label className="text-sm font-medium">Event Title</label>
              <Input
                placeholder="Enter event title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>

            {/* Description Input */}
            <div className="space-y-2">
              <label className="text-sm font-medium">Description</label>
              <Input
                placeholder="Add description (optional)"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            {/* Project Selector */}
            <div className="space-y-2">
              <label className="text-sm font-medium">Project</label>
              <ProjectSelector
                value={projectSlug}
                onValueChange={setProjectSlug}
                placeholder="Select a project"
              />
            </div>

            <TabsContent value="meeting" className="space-y-3 mt-4">
              {/* Time Range Section */}
              <div className="flex items-center gap-2">
                <div className="flex-1">
                  <DateTimePicker
                    date={startDate}
                    onDateChange={setStartDate}
                    showTime={!allDay}
                    presetType="start"
                  />
                </div>
                <span className="text-sm text-muted-foreground">-</span>
                <div className="flex-1">
                  <DateTimePicker
                    date={endDate}
                    onDateChange={setEndDate}
                    showTime={!allDay}
                    presetType="end"
                    startDate={startDate}
                  />
                </div>
              </div>

              {/* All Day Checkbox */}
              <div className="flex items-center gap-2">
                <Checkbox 
                  id="all-day" 
                  checked={allDay}
                  onCheckedChange={(checked) => setAllDay(checked as boolean)}
                />
                <label htmlFor="all-day" className="text-sm font-medium cursor-pointer">
                  All day
                </label>
              </div>

              <Separator />

              {/* Timezone Selector */}
              <TimezoneSelector
                value={selectedTimezone}
                onChange={handleTimezoneChange}
              />

              {/* Recurrence Selector */}
              <Select value={recurrence} onValueChange={setRecurrence}>
                <SelectTrigger className="w-full">
                  <Repeat className="h-4 w-4 mr-2 text-muted-foreground" />
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="never">Does not repeat</SelectItem>
                  <SelectItem value="daily">Daily</SelectItem>
                  <SelectItem value="weekly">Weekly</SelectItem>
                  <SelectItem value="biweekly">Bi-weekly</SelectItem>
                  <SelectItem value="monthly">Monthly</SelectItem>
                  <SelectItem value="yearly">Yearly</SelectItem>
                </SelectContent>
              </Select>

              {recurrence !== 'never' && (
                <div className="space-y-2">
                  <label className="text-sm font-medium">End date (optional)</label>
                  <DateTimePicker
                    date={recurrenceEndDate}
                    onDateChange={setRecurrenceEndDate}
                    showTime={false}
                  />
                </div>
              )}

              <Separator />

              {/* Add Participants */}
              <div className="space-y-3">
                <Popover open={showParticipantDropdown} onOpenChange={setShowParticipantDropdown}>
                  <PopoverAnchor asChild>
                    <Input
                      placeholder="Search participant by username..."
                      value={participantInput}
                      onChange={(e) => {
                        const next = e.target.value
                        setParticipantInput(next)
                        searchParticipants(next)
                        setShowParticipantDropdown(true)
                      }}
                      onFocus={() => {
                        setShowParticipantDropdown(true)
                        searchParticipants(participantInput)
                      }}
                      autoComplete="off"
                    />
                  </PopoverAnchor>
                  {showParticipantDropdown && (
                    <PopoverContent className="w-full p-0" align="start" onOpenAutoFocus={(e) => e.preventDefault()}>
                      <Command shouldFilter={false}>
                        <CommandList>
                          {isSearching ? (
                            <div className="p-4 text-center text-sm text-muted-foreground">
                              Searching...
                            </div>
                          ) : searchResults.length === 0 ? (
                            <CommandEmpty className="px-3 py-2">No users found</CommandEmpty>
                          ) : (
                            <CommandGroup>
                              {searchResults.map((user) => (
                                <CommandItem
                                  key={user.id}
                                  value={user.id}
                                  onSelect={() => addParticipantFromSearch(user)}
                                  className="cursor-pointer"
                                >
                                  <Check
                                    className={cn(
                                      'mr-2 h-4 w-4',
                                      participants.some(p => p.id === user.id)
                                        ? 'opacity-100'
                                        : 'opacity-0'
                                    )}
                                  />
                                  <Avatar className="h-8 w-8 mr-2">
                                    {user.avatarUrl && (
                                      <AvatarImage src={user.avatarUrl} alt={user.name} />
                                    )}
                                    <AvatarFallback>
                                      {user.name?.charAt(0).toUpperCase() || '?'}
                                    </AvatarFallback>
                                  </Avatar>
                                  <div className="flex flex-col">
                                    <span className="font-medium">{user.name}</span>
                                    <span className="text-xs text-muted-foreground">{user.email}</span>
                                  </div>
                                </CommandItem>
                              ))}
                            </CommandGroup>
                          )}
                        </CommandList>
                      </Command>
                    </PopoverContent>
                  )}
                </Popover>

                {/* Participants List */}
                <div className="space-y-2">
                  {participants.map((participant) => (
                    <div
                      key={participant.id}
                      className="flex items-center gap-2 rounded-md border p-2"
                    >
                      <Avatar className="h-8 w-8">
                        {participant.avatarUrl && (
                          <AvatarImage src={participant.avatarUrl} alt={participant.name} />
                        )}
                        <AvatarFallback>
                          {participant.name.charAt(0).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium truncate">
                          {participant.name}
                        </div>
                        <div className="text-xs text-muted-foreground truncate">
                          {participant.role}
                        </div>
                      </div>
                      {participant.role !== 'organizer' && (
                        <button
                          onClick={() => removeParticipant(participant.id)}
                          className="p-1 hover:bg-destructive/10 rounded"
                        >
                          <X className="h-4 w-4 text-destructive" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <Separator />

              {/* Dialog Meet Section */}
              {includeDialogMeet && (
                <>
                  <div className="bg-muted/50 rounded-md p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-medium text-muted-foreground">Meeting code</div>
                      <Button
                        variant="ghost"
                        size="icon"
                          className="h-8 w-8 p-0"
                        onClick={handleCopyMeetingLink}
                        disabled={!meetingCode}
                        title={meetingLink || 'Meeting link unavailable'}
                      >
                        {copiedMeetingLink ? (
                          <Check className="h-4 w-4" />
                        ) : (
                          <Copy className="h-4 w-4" />
                        )}
                      </Button>
                    </div>
                    <div className="text-sm font-semibold">
                      {meetingCodeLoading ? 'Generating…' : meetingCode || '—'}
                    </div>
                  </div>

                  <Button 
                    variant="ghost" 
                    className="w-full justify-start text-sm font-normal h-auto py-2 text-red-600 hover:text-red-700 hover:bg-red-50"
                    onClick={() => setIncludeDialogMeet(false)}
                  >
                    Remove dialog meet
                  </Button>
                </>
              )}

              {!includeDialogMeet && (
                <Button 
                  variant="ghost" 
                  className="w-full justify-start text-sm font-normal h-auto py-2"
                  onClick={() => setIncludeDialogMeet(true)}
                >
                  <Video className="h-4 w-4 mr-2 text-muted-foreground" />
                  <span>Add Dialog meet</span>
                </Button>
              )}

              <Separator />

              {/* Add Location */}
              <div className="space-y-2 relative">
                <label className="text-sm font-medium">Location (optional)</label>
                <div className="relative">
                  <Input
                    placeholder="Add meeting location"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && location.trim()) {
                        setLocation(location.trim())
                        setLocationPopoverOpen(false)
                      }
                      if (e.key === 'Escape') {
                        setLocationPopoverOpen(false)
                      }
                    }}
                    onFocus={() => {
                      setLocationPopoverOpen(true)
                      fetchLocationOptions()
                    }}
                    onBlur={() => {
                      setTimeout(() => setLocationPopoverOpen(false), 200)
                    }}
                    autoComplete="off"
                  />
                  {locationPopoverOpen && (location.trim() || locationOptions.length > 0) && (
                    <div className="absolute z-50 w-full mt-1 rounded-md border bg-popover text-popover-foreground shadow-md outline-none animate-in">
                      <div className="max-h-[300px] overflow-y-auto p-1">
                        {isLoadingLocations ? (
                          <div className="px-2 py-3 text-sm text-muted-foreground">Loading locations...</div>
                        ) : (
                          <>
                            {location.trim() && (
                              <div
                                className="relative flex cursor-pointer select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-accent hover:text-accent-foreground"
                                onMouseDown={(e) => {
                                  e.preventDefault()
                                  setLocation(location.trim())
                                  setLocationPopoverOpen(false)
                                }}
                              >
                                Use "{location.trim()}"
                                <span className="ml-auto text-xs text-muted-foreground">Custom</span>
                              </div>
                            )}
                            {locationOptions
                              .filter(loc => loc.toLowerCase().includes(location.toLowerCase()))
                              .map((loc) => (
                                <div
                                  key={loc}
                                  className="relative flex cursor-pointer select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-accent hover:text-accent-foreground"
                                  onMouseDown={(e) => {
                                    e.preventDefault()
                                    setLocation(loc)
                                    setLocationPopoverOpen(false)
                                  }}
                                >
                                  {loc}
                                </div>
                              ))}
                            {locationOptions.filter(loc => loc.toLowerCase().includes(location.toLowerCase())).length === 0 && !location.trim() && (
                              <div className="px-2 py-3 text-sm text-muted-foreground">No saved locations</div>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Type of Meeting */}
              <div className="space-y-2">
                <label className="text-sm font-medium">Meeting Type</label>
                <Select value={meetingType} onValueChange={setMeetingType}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="general">General</SelectItem>
                    <SelectItem value="one-on-one">One-on-One</SelectItem>
                    <SelectItem value="team">Team</SelectItem>
                    <SelectItem value="brainstorm">Brainstorm</SelectItem>
                    <SelectItem value="standup">Standup</SelectItem>
                    <SelectItem value="retrospective">Retrospective</SelectItem>
                    <SelectItem value="planning">Planning</SelectItem>
                    <SelectItem value="review">Review</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </TabsContent>

            <TabsContent value="task" className="space-y-4">
              <div className="space-y-2">
                <label className="text-sm font-medium">Due Date</label>
                <DateTimePicker
                  date={startDate}
                  onDateChange={setStartDate}
                  showTime={false}
                />
              </div>
            </TabsContent>
          </Tabs>
        </div>

        {/* Action Buttons - Fixed at bottom */}
        <div className="flex gap-2 justify-end pt-4 border-t mt-2 flex-shrink-0">
          <Button
            variant="outline"
            onClick={() => handleOpenChange(false)}
            disabled={loading}
          >
            Cancel
          </Button>
          <Button
            onClick={handleCreate}
            disabled={
              !title.trim() ||
              !startDate ||
              loading ||
              (eventType === 'meeting' && includeDialogMeet && !projectSlug)
            }
          >
            {loading 
              ? (isEditingMeeting ? 'Updating...' : 'Creating...') 
              : (isEditingMeeting ? 'Update Event' : 'Create Event')
            }
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
