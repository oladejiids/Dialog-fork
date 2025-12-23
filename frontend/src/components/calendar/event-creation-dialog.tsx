import { useState } from 'react'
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
import { Badge } from '@/components/ui/badge'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { DateTimePicker } from '@/components/ui/date-time-picker'
import { Video, Calendar, CheckSquare, ChevronRight, MapPin, Users, Repeat, Globe, Circle } from 'lucide-react'
import { getUserTimezone, getTimezoneOffset } from '@/lib/timezone'
import { cn } from '@/lib/utils'

interface EventCreationDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onEventCreated: () => void
}

export default function EventCreationDialog({
  open,
  onOpenChange,
  onEventCreated,
}: EventCreationDialogProps) {
  const [eventType, setEventType] = useState<'meeting' | 'task' | 'video'>(
    'meeting'
  )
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
  const [linkedTasks, setLinkedTasks] = useState<Array<{
    id: string
    displayId: string
    title: string
    state: string
    stateSlug: string
    progress: number
  }>>([{
    id: '886',
    displayId: 'D-886',
    title: 'Value contribution tracking',
    state: 'Todo',
    stateSlug: 'todo',
    progress: 0
  }, {
    id: '884',
    displayId: 'D-884',
    title: 'Role-based permissions',
    state: 'Todo',
    stateSlug: 'todo',
    progress: 0
  }, {
    id: '883',
    displayId: 'D-883',
    title: 'Team creation',
    state: 'Todo',
    stateSlug: 'todo',
    progress: 0
  }, {
    id: '882',
    displayId: 'D-882',
    title: 'User registration',
    state: 'Todo',
    stateSlug: 'todo',
    progress: 0
  }])
  const [loading, setLoading] = useState(false)

  const timezone = getUserTimezone()
  const timezoneOffset = getTimezoneOffset()

  const handleCreate = async () => {
    if (!title.trim() || !startDate) return

    setLoading(true)
    try {
      // TODO: Implement API call to create event
      console.log('Creating event:', {
        type: eventType,
        title,
        description,
        startDate,
        endDate,
        allDay,
        includeDialogMeet,
        meetingCode,
      })
      // For now, just close the dialog
      onOpenChange(false)
      onEventCreated()
    } catch (error) {
      console.error('Failed to create event:', error)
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
      setLinkedTasks([])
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
              <Button variant="ghost" className="w-full justify-start text-sm font-normal h-auto py-2">
                <Globe className="h-4 w-4 mr-2 text-muted-foreground" />
                <span className="text-muted-foreground">{timezoneOffset} {timezone}</span>
              </Button>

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
                  <div className="space-y-2 rounded-md border p-3">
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

              {/* Linked Tasks Section */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-medium">Linked Tasks ({linkedTasks.length})</h4>
                  <Button variant="ghost" size="sm" className="h-7 text-xs">
                    Add task
                  </Button>
                </div>

                {linkedTasks.length > 0 ? (
                  <div className="space-y-2">
                    {linkedTasks.map((task) => {
                      const statusBadgeStyles: Record<string, string> = {
                        backlog: 'bg-slate-500/15 text-slate-700 ring-1 ring-slate-500/30',
                        todo: 'bg-sky-500/15 text-sky-700 ring-1 ring-sky-500/40',
                        'in-progress': 'bg-amber-500/15 text-amber-700 ring-1 ring-amber-500/40',
                        review: 'bg-purple-500/15 text-purple-700 ring-1 ring-purple-500/40',
                        blocked: 'bg-rose-500/15 text-rose-700 ring-1 ring-rose-500/40',
                        done: 'bg-emerald-500/15 text-emerald-700 ring-1 ring-emerald-500/40',
                        canceled: 'bg-slate-500/15 text-slate-600 ring-1 ring-slate-400/30',
                      }
                      const stateTone = statusBadgeStyles[task.stateSlug] ?? 'bg-muted text-muted-foreground'

                      return (
                        <div
                          key={task.id}
                          className="flex items-center gap-2 rounded-md border p-2 hover:bg-muted/50 cursor-pointer"
                        >
                          <Circle className="h-4 w-4 text-sky-500" />
                          <span className="text-xs font-medium text-muted-foreground">{task.displayId}</span>
                          <span className="text-xs flex-1 truncate">{task.title}</span>
                          <Badge variant="secondary" className={cn('text-xs px-1.5 py-0', stateTone)}>
                            {task.state}
                          </Badge>
                          <span className="text-xs text-muted-foreground">{task.progress}%</span>
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground text-center py-4">No linked tasks</p>
                )}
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

            <TabsContent value="video" className="space-y-4">
              <div className="rounded-md border border-dashed p-6 text-center">
                <Video className="h-8 w-8 mx-auto mb-2 text-muted-foreground" />
                <p className="text-sm text-muted-foreground">
                  Video events are automatically created when you upload videos.
                </p>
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
