import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { Separator } from '@/components/ui/separator'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { DateTimePicker } from '@/components/ui/date-time-picker'
import { Video, Calendar, CheckSquare, ChevronRight, MapPin, Users, Repeat, X, VideoOff } from 'lucide-react'
import { TimezoneSelector } from '@/components/ui/timezone-selector'
import type { TimezoneInfo } from '@/lib/timezones'
import { getCurrentTimezoneInfo } from '@/lib/timezones'

interface EventCreationSidebarProps {
  onEventCreated: () => void
  onCancel: () => void
}

export default function EventCreationSidebar({
  onEventCreated,
  onCancel,
}: EventCreationSidebarProps) {
  const [eventType, setEventType] = useState<'meeting' | 'task' | 'video'>('meeting')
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
  const [meetingCode] = useState(() => {
    // Generate a random meeting code
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
    const nums = '0123456789'
    const part1 = Array(3).fill(0).map(() => chars[Math.floor(Math.random() * chars.length)]).join('')
    const part2 = Array(3).fill(0).map(() => chars[Math.floor(Math.random() * chars.length)]).join('')
    const part3 = Array(3).fill(0).map(() => nums[Math.floor(Math.random() * nums.length)] + chars[Math.floor(Math.random() * chars.length)] + nums[Math.floor(Math.random() * nums.length)]).join('')
    return `${part1}-${part2}-${part3}`
  })
  const [loading, setLoading] = useState(false)
  const [selectedTimezone, setSelectedTimezone] = useState<TimezoneInfo>(getCurrentTimezoneInfo())

  // Function to convert a date from one timezone to another
  const convertDateBetweenTimezones = (date: Date | undefined, fromOffset: string, toOffset: string): Date | undefined => {
    if (!date) return undefined
    
    // Parse offset strings like "UTC+5:30" or "UTC-8"
    const parseOffset = (offset: string): number => {
      const match = offset.match(/UTC([+-])(\d+)(?::(\d+))?/)
      if (!match) return 0
      
      const sign = match[1] === '+' ? 1 : -1
      const hours = parseInt(match[2])
      const minutes = match[3] ? parseInt(match[3]) : 0
      
      return sign * (hours * 60 + minutes) // Return total minutes
    }
    
    const fromMinutes = parseOffset(fromOffset)
    const toMinutes = parseOffset(toOffset)
    const diffMinutes = toMinutes - fromMinutes
    
    // Create a new date adjusted by the timezone difference
    const newDate = new Date(date)
    newDate.setMinutes(newDate.getMinutes() + diffMinutes)
    
    return newDate
  }

  // Handle timezone change and adjust existing dates
  const handleTimezoneChange = (newTimezone: TimezoneInfo) => {
    const oldOffset = selectedTimezone.offset
    const newOffset = newTimezone.offset
    
    // Convert existing dates to the new timezone
    if (startDate) {
      const adjustedStart = convertDateBetweenTimezones(startDate, oldOffset, newOffset)
      setStartDate(adjustedStart)
    }
    
    if (endDate) {
      const adjustedEnd = convertDateBetweenTimezones(endDate, oldOffset, newOffset)
      setEndDate(adjustedEnd)
    }
    
    setSelectedTimezone(newTimezone)
  }

  const handleCreate = async () => {
    if (!title.trim() || !startDate) return

    setLoading(true)
    try {
      if (eventType === 'meeting' && includeDialogMeet) {
        // Create a scheduled call via API
        const response = await fetch('/api/calls', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            title: title.trim(),
            description: description.trim() || undefined,
            projectSlug: undefined, // TODO: Add project selection
            scheduledStartTime: startDate.toISOString(),
            scheduledEndTime: endDate?.toISOString(),
            timezone: selectedTimezone.value,
          }),
        })

        if (!response.ok) {
          const error = await response.json()
          throw new Error(error.message || 'Failed to create call')
        }

        const call = await response.json()
        console.log('Created call:', call)
      } else {
        // For non-Dialog meet events, just log for now
        // TODO: Implement task/video event creation
        console.log('Creating event:', {
          type: eventType,
          title,
          description,
          startDate,
          endDate,
          allDay,
          timezone: selectedTimezone.value,
        })
      }
      
      onEventCreated()
    } catch (error) {
      console.error('Failed to create event:', error)
      alert(error instanceof Error ? error.message : 'Failed to create event')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="w-full h-full flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b">
        <h2 className="font-semibold text-lg">Create New Event</h2>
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
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Event Type Tabs */}
        <Tabs
          value={eventType}
          onValueChange={(value) =>
            setEventType(value as 'meeting' | 'task' | 'video')
          }
        >
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="meeting" className="gap-2">
              <Calendar className="h-4 w-4" />
              <span className="hidden sm:inline">Meeting</span>
            </TabsTrigger>
            <TabsTrigger value="task" className="gap-2">
              <CheckSquare className="h-4 w-4" />
              <span className="hidden sm:inline">Task</span>
            </TabsTrigger>
            <TabsTrigger value="video" className="gap-2" disabled>
              <Video className="h-4 w-4" />
              <span className="hidden sm:inline">Video</span>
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
                  showTime={true}
                />
              </div>
              <span className="text-sm text-muted-foreground">-</span>
              <div className="flex-1">
                <DateTimePicker
                  date={endDate}
                  onDateChange={setEndDate}
                  showTime={true}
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
            <Button variant="ghost" className="w-full justify-between text-sm font-normal h-auto py-2">
              <div className="flex items-center">
                <Repeat className="h-4 w-4 mr-2 text-muted-foreground" />
                <span>Does not repeat</span>
              </div>
              <ChevronRight className="h-4 w-4 text-muted-foreground" />
            </Button>

            <Separator />

            {/* Add Participants Button */}
            <Button variant="ghost" className="w-full justify-start text-sm font-normal h-auto py-2">
              <Users className="h-4 w-4 mr-2 text-muted-foreground" />
              <span>Add participants</span>
            </Button>

            {/* Participants List - Example */}
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <Avatar className="h-8 w-8">
                  <AvatarImage src="/avatars/gaurav.png" />
                  <AvatarFallback>G</AvatarFallback>
                </Avatar>
                <div className="flex-1">
                  <div className="text-sm">gaurav</div>
                  <div className="text-xs text-muted-foreground">Organizer</div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Avatar className="h-8 w-8">
                  <AvatarImage src="/avatars/josh.png" />
                  <AvatarFallback>J</AvatarFallback>
                </Avatar>
                <div className="flex-1">
                  <div className="text-sm">josh@ids.company</div>
                </div>
              </div>
            </div>

            <Separator />

            {/* Dialog Meet Section */}
            {includeDialogMeet && (
              <>
                <div className="space-y-2 rounded-md border p-3 shadow-[0px_1px_3px_0px_rgba(0,0,0,0.1)]">
                  <div className="text-xs font-medium text-muted-foreground">Dialog meet details</div>
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">Meet link:</span>
                      <a 
                        href="https://dialog.meet" 
                        target="_blank" 
                        rel="noopener noreferrer"
                        className="text-xs text-blue-600 hover:underline"
                      >
                        https://dialog.meet
                      </a>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">Code:</span>
                      <span className="text-xs font-mono">{meetingCode}</span>
                    </div>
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

            {/* Add Location Button */}
            <Button variant="ghost" className="w-full justify-start text-sm font-normal h-auto py-2">
              <MapPin className="h-4 w-4 mr-2 text-muted-foreground" />
              <span>Add location</span>
            </Button>

            {/* Type of Meeting Button */}
            <Button variant="ghost" className="w-full justify-start text-sm font-normal h-auto py-2">
              <Calendar className="h-4 w-4 mr-2 text-muted-foreground" />
              <span>Type of meeting</span>
            </Button>

            <Separator />

            {/* Add Description */}
            <Button variant="ghost" className="w-full justify-start text-sm font-normal h-auto py-2 opacity-70">
              <span>Add Description</span>
            </Button>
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

          <TabsContent value="video" className="space-y-4">
            <div className="rounded-md border border-dashed p-6 text-center">
              <Video className="h-8 w-8 mx-auto mb-2 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">
                Video events are automatically created when you upload videos.
              </p>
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
          onClick={handleCreate}
          disabled={!title.trim() || !startDate || loading}
          className="flex-1"
        >
          {loading ? 'Creating...' : 'Create Event'}
        </Button>
      </div>
    </div>
  )
}
