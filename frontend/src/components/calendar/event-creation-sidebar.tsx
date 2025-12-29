import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { Separator } from '@/components/ui/separator'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { DateTimePicker } from '@/components/ui/date-time-picker'
import { Video, Calendar, CheckSquare, X, VideoOff, Repeat, Check, Copy } from 'lucide-react'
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
import type { TimezoneInfo } from '@/lib/timezones'
import { getCurrentTimezoneInfo, STANDARD_TIMEZONES } from '@/lib/timezones'
import { cn } from '@/lib/utils'
import { ProjectSelector } from '@/components/partials/project-selector'
import type { CalendarEvent } from '@/types/calendar-event'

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

interface EventCreationSidebarProps {
  onEventCreated: () => void
  onCancel: () => void
  eventToEdit?: CalendarEvent | null
  mode?: 'create' | 'edit'
  onEventUpdated?: () => void
}

export default function EventCreationSidebar({
  onEventCreated,
  onCancel,
  eventToEdit,
  mode = 'create',
  onEventUpdated,
}: EventCreationSidebarProps) {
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
  const [loading, setLoading] = useState(false)
  const [projectSlug, setProjectSlug] = useState('')
  const [selectedTimezone, setSelectedTimezone] = useState<TimezoneInfo>(getCurrentTimezoneInfo())
  const [location, setLocation] = useState('')
  const [locationOptions, setLocationOptions] = useState<string[]>([])
  const [locationPopoverOpen, setLocationPopoverOpen] = useState(false)
  const [isLoadingLocations, setIsLoadingLocations] = useState(false)
  const [meetingType, setMeetingType] = useState('general')
  const [recurrence, setRecurrence] = useState('never')
  const [recurrenceEndDate, setRecurrenceEndDate] = useState<Date | undefined>()
  const [participants, setParticipants] = useState<Participant[]>([])
  const [participantInput, setParticipantInput] = useState('')
  const [searchResults, setSearchResults] = useState<Participant[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [showParticipantDropdown, setShowParticipantDropdown] = useState(false)

  // Function to convert a date from one timezone to another
  const convertDateBetweenTimezones = (date: Date | undefined, fromOffset: string, toOffset: string): Date | undefined => {
    if (!date) return undefined
    
    const parseOffset = (offset: string): number => {
      const match = offset.match(/UTC([+-])(\d+)(?::(\d+))?/)
      if (!match) return 0
      
      const sign = match[1] === '+' ? 1 : -1
      const hours = parseInt(match[2])
      const minutes = match[3] ? parseInt(match[3]) : 0
      
      return sign * (hours * 60 + minutes)
    }
    
    const fromMinutes = parseOffset(fromOffset)
    const toMinutes = parseOffset(toOffset)
    const diffMinutes = toMinutes - fromMinutes
    
    const newDate = new Date(date)
    newDate.setMinutes(newDate.getMinutes() + diffMinutes)
    
    return newDate
  }

  const convertToUtc = (date: Date, offset: string): Date => {
    const match = offset.match(/UTC([+-])(\d+)(?::(\d+))?/)
    const sign = match?.[1] === '-' ? -1 : 1
    const hours = match?.[2] ? parseInt(match[2], 10) : 0
    const minutes = match?.[3] ? parseInt(match[3], 10) : 0
    const totalMinutes = sign * (hours * 60 + minutes)
    return new Date(date.getTime() - totalMinutes * 60_000)
  }

  // Handle timezone change and adjust existing dates
  const handleTimezoneChange = (newTimezone: TimezoneInfo) => {
    const oldOffset = selectedTimezone.offset
    const newOffset = newTimezone.offset
    
    if (startDate) {
      const adjustedStart = convertDateBetweenTimezones(startDate, oldOffset, newOffset)
      setStartDate(adjustedStart)
    }
    
    if (endDate) {
      const adjustedEnd = convertDateBetweenTimezones(endDate, oldOffset, newOffset)
      setEndDate(adjustedEnd)
    }
    
    if (recurrenceEndDate) {
      const adjustedRecEnd = convertDateBetweenTimezones(recurrenceEndDate, oldOffset, newOffset)
      setRecurrenceEndDate(adjustedRecEnd)
    }
    
    setSelectedTimezone(newTimezone)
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

    fetchCurrentUser()
    if (includeDialogMeet && !isEditingMeeting) {
      fetchMeetingCode()
    }
  }, [fetchMeetingCode, includeDialogMeet, isEditingMeeting])

  useEffect(() => {
    if (!eventToEdit || mode !== 'edit') return
    setEventType(eventToEdit.type === 'task' ? 'task' : 'meeting')
    setIncludeDialogMeet(eventToEdit.type === 'meeting')
    setTitle(eventToEdit.title || '')
    setDescription(eventToEdit.description || '')
    setProjectSlug(eventToEdit.projectSlug || '')
    setStartDate(eventToEdit.startTime ? new Date(eventToEdit.startTime) : undefined)
    setEndDate(eventToEdit.endTime ? new Date(eventToEdit.endTime) : undefined)
    setAllDay(!!eventToEdit.allDay)
    setMeetingCode(eventToEdit.meetingCode || '')

    if (eventToEdit.timezone) {
      const tz = STANDARD_TIMEZONES.find((t) => t.value === eventToEdit.timezone)
      if (tz) {
        setSelectedTimezone(tz)
      }
    }
  }, [eventToEdit, mode])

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

  const handleCreateOrUpdate = async () => {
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
        const endpoint = isEditingMeeting && (eventToEdit?.callId || eventToEdit?.meetingCode)
          ? `/api/v1/calls/${eventToEdit.callId ?? eventToEdit.meetingCode}`
          : '/api/v1/calls'

        const method = isEditingMeeting ? 'PATCH' : 'POST'

        const response = await fetch(endpoint, {
          method,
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
    } catch (error) {
      console.error('Failed to save event:', error)
      alert(error instanceof Error ? error.message : 'Failed to save event')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="w-full h-full flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b">
        <h2 className="font-semibold text-lg">{isEditingMeeting ? 'Edit Meeting' : 'Create New Event'}</h2>
        <Button
          variant="ghost"
          size="icon"
          onClick={onCancel}
          className="h-8 w-8"
        >
          <X className="h-4 w-4" />
        </Button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden p-4 space-y-4">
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
            <TabsTrigger value="task" className="gap-2">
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
            <div className="flex items-center gap-1">
              <div className="flex-1 min-w-0">
                <DateTimePicker
                  date={startDate}
                  onDateChange={setStartDate}
                  showTime={!allDay}
                  presetType="start"
                />
              </div>
              <span className="text-sm text-muted-foreground flex-shrink-0">-</span>
              <div className="flex-1 min-w-0">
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
                    <PopoverContent className="w-full p-0" align="start">
                      <Command>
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
                  <VideoOff className="h-4 w-4 mr-2" />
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

      {/* Footer Action Buttons */}
      <div className="flex gap-2 p-4 border-t">
        <Button
          variant="outline"
          onClick={onCancel}
          disabled={loading}
          className="flex-1"
        >
          Cancel
        </Button>
        <Button
          onClick={handleCreateOrUpdate}
          disabled={
            !title.trim() ||
            !startDate ||
            loading ||
            (eventType === 'meeting' && includeDialogMeet && !projectSlug)
          }
          className="flex-1"
        >
          {loading ? (isEditingMeeting ? 'Saving...' : 'Creating...') : isEditingMeeting ? 'Save Changes' : 'Create Event'}
        </Button>
      </div>
    </div>
  )
}
