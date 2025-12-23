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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { DateTimePicker } from '@/components/ui/date-time-picker'
import { DurationPicker } from '@/components/ui/duration-picker'
import { Video, Calendar, CheckSquare } from 'lucide-react'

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
  const [eventType, setEventType] = useState<'meeting' | 'task' | 'all-day'>(
    'meeting'
  )
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [startDate, setStartDate] = useState<Date | undefined>(new Date())
  const [loading, setLoading] = useState(false)

  const handleCreate = async () => {
    if (!title.trim() || !startDate) return

    setLoading(true)
    try {
      // TODO: Implement API call to create event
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
              setEventType(value as 'meeting' | 'task' | 'all-day')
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
              <TabsTrigger value="all-day" className="gap-2">
                <Video className="h-4 w-4" />
                <span className="hidden sm:inline">All Day</span>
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

            <TabsContent value="meeting" className="space-y-4">
              <div className="space-y-2">
                <label className="text-sm font-medium">Start Date & Time</label>
                <DateTimePicker
                  date={startDate}
                  onDateChange={setStartDate}
                  showTime={true}
                />
              </div>

              {startDate && (
                <div className="space-y-2">
                  <label className="text-sm font-medium">Duration</label>
                  <DurationPicker
                    startTime={startDate}
                    onEndTimeChange={() => {}}
                    defaultDurationMinutes={60}
                  />
                </div>
              )}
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

            <TabsContent value="all-day" className="space-y-4">
              <div className="space-y-2">
                <label className="text-sm font-medium">Event Date</label>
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
