import { useState, useEffect } from 'react'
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
import { Video, Calendar, CheckSquare, X, Repeat, Check } from 'lucide-react'
import { getCurrentTimezoneInfo } from '@/lib/timezones'
import type { TimezoneInfo } from '@/lib/timezones'
import { cn } from '@/lib/utils'

interface EventCreationDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onEventCreated: () => void
}

interface Participant {
  id: string
  email: string
  name: string
  role: 'organizer' | 'attendee'
  avatarUrl?: string
}

export default function EventCreationDialog({
  open,
  onOpenChange,
  onEventCreated,
}: EventCreationDialogProps) {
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
  const [selectedTimezone, setSelectedTimezone] = useState<TimezoneInfo>(getCurrentTimezoneInfo())
  const [previousTimezone, setPreviousTimezone] = useState<TimezoneInfo>(getCurrentTimezoneInfo())
  const [searchResults, setSearchResults] = useState<Participant[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [showParticipantDropdown, setShowParticipantDropdown] = useState(false)

  // Convert date between timezones when timezone changes
  const convertDateBetweenTimezones = (date: Date | undefined, fromOffset: string, toOffset: string): Date | undefined => {
    if (!date) return undefined
    
    const parseOffset = (offset: string): number => {
      const match = offset.match(/UTC([+-])(\\d+)(?::(\\d+))?/)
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

  const handleTimezoneChange = (newTimezone: TimezoneInfo) => {
    const oldOffset = previousTimezone.offset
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
    
    setPreviousTimezone(newTimezone)
    setSelectedTimezone(newTimezone)
  }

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
    }
  }, [open])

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
        const users = await response.json()
        setSearchResults(users.map((user: any) => ({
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

    setLoading(true)
    try {
      if (eventType === 'meeting' && includeDialogMeet) {
        const invitedUserIds = participants
          .filter(p => p.role !== 'organizer')
          .map(p => p.id)

        const response = await fetch('/api/v1/calls', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: title.trim(),
            description: description.trim() || undefined,
            projectSlug: undefined,
            scheduledStartTime: startDate.toISOString(),
            scheduledEndTime: endDate?.toISOString(),
            timezone: selectedTimezone.value,
            recurrenceRule: getRecurrenceRule() || undefined,
            recurrenceEndDate: recurrenceEndDate?.toISOString(),
            invitedUserIds: invitedUserIds.length > 0 ? invitedUserIds : undefined,
            inviteWholeTeam: false,
            location: location.trim() || undefined,
          }),
        })

        if (!response.ok) {
          const error = await response.json()
          throw new Error(error.message || 'Failed to create call')
        }
      } else if (eventType === 'task') {
        // TODO: Implement task creation API endpoint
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

      onEventCreated()
      onOpenChange(false)
    } catch (error) {
      console.error('Failed to create event:', error)
      alert(error instanceof Error ? error.message : 'Failed to create event')
    } finally {
      setLoading(false)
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
      setEventType('meeting')
    }
    onOpenChange(newOpen)
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Create New Event</DialogTitle>
          <DialogDescription>
            Schedule a meeting, task, or all-day event
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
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

            <TabsContent value="meeting" className="space-y-3 mt-4">
              {/* Time Range Section */}
              <div className="flex items-center gap-2">
                <div className="flex-1">
                  <DateTimePicker
                    date={startDate}
                    onDateChange={setStartDate}
                    showTime={!allDay}
                  />
                </div>
                <span className="text-sm text-muted-foreground">-</span>
                <div className="flex-1">
                  <DateTimePicker
                    date={endDate}
                    onDateChange={setEndDate}
                    showTime={!allDay}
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
                    <div className="text-xs font-medium text-muted-foreground">Dialog meet will be added to this call</div>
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
              <div className="space-y-2">
                <label className="text-sm font-medium">Location (optional)</label>
                <Popover open={locationPopoverOpen} onOpenChange={setLocationPopoverOpen}>
                  <PopoverAnchor asChild>
                    <Input
                      placeholder="Add meeting location"
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                      onFocus={() => {
                        setLocationPopoverOpen(true)
                        fetchLocationOptions()
                      }}
                      autoComplete="off"
                    />
                  </PopoverAnchor>
                  {locationPopoverOpen && (
                    <PopoverContent className="w-full p-0" align="start">
                      <Command>
                        <CommandList>
                          {isLoadingLocations ? (
                            <div className="p-3 text-sm text-muted-foreground">Loading locations...</div>
                          ) : locationOptions.filter(loc => loc.toLowerCase().includes(location.toLowerCase())).length === 0 ? (
                            <CommandEmpty className="px-3 py-2">No saved locations</CommandEmpty>
                          ) : (
                            <CommandGroup>
                              {locationOptions
                                .filter(loc => loc.toLowerCase().includes(location.toLowerCase()))
                                .map((loc) => (
                                  <CommandItem
                                    key={loc}
                                    value={loc}
                                    onSelect={() => {
                                      setLocation(loc)
                                      setLocationPopoverOpen(false)
                                    }}
                                    className="cursor-pointer"
                                  >
                                    {loc}
                                  </CommandItem>
                                ))}
                            </CommandGroup>
                          )}
                        </CommandList>
                      </Command>
                    </PopoverContent>
                  )}
                </Popover>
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

          {/* Action Buttons */}
          <div className="flex gap-2 justify-end pt-4">
            <Button
              variant="outline"
              onClick={() => handleOpenChange(false)}
              disabled={loading}
            >
              Cancel
            </Button>
            <Button
              onClick={handleCreate}
              disabled={!title.trim() || !startDate || loading}
            >
              {loading ? 'Creating...' : 'Create Event'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
