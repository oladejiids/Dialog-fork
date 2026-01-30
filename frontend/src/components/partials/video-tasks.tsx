import { useState } from 'react'
import { 
  Plus, 
  MoreHorizontal, 
  ExternalLink, 
  Trash2, 
  Edit3, 
  BarChart2, 
  X
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { 
  DropdownMenu, 
  DropdownMenuContent, 
  DropdownMenuItem, 
  DropdownMenuTrigger 
} from '@/components/ui/dropdown-menu'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { TaskHoverPreview } from '@/components/tasks/task-hover-preview'
import { TaskSelector } from '@/components/partials/task-selector'
import type { SessionTask } from '@/hooks/use-video-detail'
import type { ApiTask } from '@/types/tasks'
import { toast } from 'sonner'
import { useNavigate } from 'react-router-dom'

interface VideoTasksProps {
  tasks: SessionTask[]
  isOwner: boolean
  onAddTask: (taskId: number, projectSlug: string, taskNumber: number) => Promise<boolean>
  onUpdateTask: (sessionTaskId: number, progress: number, state: string) => Promise<boolean>
  onUnlinkTask: (sessionTaskId: number) => Promise<boolean>
}

export function VideoTasks({
  tasks,
  isOwner,
  onAddTask,
  onUpdateTask,
  onUnlinkTask
}: VideoTasksProps) {
  const navigate = useNavigate()
  const [isAddingTask, setIsAddingTask] = useState(false)

  const handleAddTask = async (task: ApiTask) => {
    const success = await onAddTask(task.id, task.projectSlug, task.number)
    if (success) {
      setIsAddingTask(false)
      toast.success('Task added to reflection')
    } else {
      toast.error('Failed to add task')
    }
  }

  const handleUnlink = async (taskId: number) => {
    if (confirm('Are you sure you want to remove this task from this reflection? The task itself will not be deleted.')) {
      const success = await onUnlinkTask(taskId)
      if (success) {
        toast.success('Task unlinked')
      } else {
        toast.error('Failed to unlink task')
      }
    }
  }

  const handleProgressUpdate = async (taskId: number, currentProgress: number) => {
    const newProgress = prompt('Enter new progress (0-100):', currentProgress.toString())
    if (newProgress === null) return
    
    const progressInt = parseInt(newProgress)
    if (isNaN(progressInt) || progressInt < 0 || progressInt > 100) {
      toast.error('Please enter a valid number between 0 and 100')
      return
    }

    const success = await onUpdateTask(taskId, progressInt, '')
    if (success) {
      toast.success('Progress updated')
    } else {
      toast.error('Failed to update progress')
    }
  }

  return (
    <div className="flex flex-col gap-4 py-4">
      {tasks.length === 0 && !isAddingTask && (
        <div className="text-center py-12 bg-white/5 rounded-xl border border-dashed border-white/10">
          <p className="text-sm text-white/40 italic">No tasks linked to this reflection.</p>
        </div>
      )}

      <div className="grid gap-3">
        {tasks.map((task) => (
          <div 
            key={task.id}
            className="group relative bg-[#1A1A1A] border border-white/5 rounded-xl p-4 hover:border-white/10 transition-all"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex-1 min-w-0">
                <TaskHoverPreview projectSlug={task.projectSlug} taskNumber={task.taskNumber}>
                  <div className="flex items-center gap-2 mb-1 cursor-pointer">
                    <span className="text-[10px] font-bold text-white/30 uppercase tracking-wider">
                      {task.projectSlug}-{task.taskNumber}
                    </span>
                    <h4 className="text-sm font-medium text-white/90 truncate">
                      {task.taskTitle}
                    </h4>
                  </div>
                </TaskHoverPreview>
                
                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-2 text-[11px] text-white/40 font-medium whitespace-nowrap">
                    <span>{new Date(task.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}</span>
                    <Avatar className="size-4">
                      <AvatarFallback className="text-[8px] bg-white/10">
                        {task.userName?.charAt(0) || 'U'}
                      </AvatarFallback>
                    </Avatar>
                  </div>
                  
                  <div className="flex items-center gap-2 flex-1 max-w-[120px]">
                    <div className="h-1 flex-1 bg-white/5 rounded-full overflow-hidden">
                      <div 
                        className="h-full bg-white/40 rounded-full transition-all" 
                        style={{ width: `${task.progress}%` }}
                      />
                    </div>
                    <span className="text-[10px] font-bold text-white/60 w-8">
                      {task.progress}%
                    </span>
                  </div>

                  <Button
                    variant="link"
                    size="sm"
                    className="h-auto p-0 text-[#0ea5e9] text-[11px] hover:text-[#0ea5e9]/80 font-medium"
                    onClick={() => navigate(`/tasks/${task.projectSlug}/${task.taskNumber}`)}
                  >
                    View task <ExternalLink className="size-3 ml-1" />
                  </Button>
                </div>
              </div>

              {isOwner && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="size-8 text-white/40 hover:text-white hover:bg-white/5"
                    >
                      <MoreHorizontal className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-48 bg-[#1A1A1A] border-white/10">
                    <DropdownMenuItem 
                      className="text-xs py-2.5 focus:bg-white/10 focus:text-white cursor-pointer"
                      onClick={() => handleProgressUpdate(task.id, task.progress)}
                    >
                      <BarChart2 className="size-3.5 mr-2" />
                      Change Progress
                    </DropdownMenuItem>
                    <DropdownMenuItem 
                      className="text-xs py-2.5 focus:bg-white/10 focus:text-white cursor-pointer"
                      onClick={() => toast.info('Edit Note coming soon')}
                    >
                      <Edit3 className="size-3.5 mr-2" />
                      Edit Note (Coming soon)
                    </DropdownMenuItem>
                    <DropdownMenuItem 
                      className="text-xs py-2.5 text-red-400 focus:bg-red-400/10 focus:text-red-400 cursor-pointer"
                      onClick={() => handleUnlink(task.id)}
                    >
                      <Trash2 className="size-3.5 mr-2" />
                      Unlink Task
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </div>
        ))}

        {isOwner && (
          <div className="mt-2">
            {isAddingTask ? (
              <div className="bg-[#121212] border border-white/5 rounded-xl p-4 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-white/40">
                    Select a task to add
                  </h3>
                  <Button 
                    variant="ghost" 
                    size="icon" 
                    className="size-6 text-white/40 hover:text-white"
                    onClick={() => setIsAddingTask(false)}
                  >
                    <X className="size-4" />
                  </Button>
                </div>
                <TaskSelector onSelect={handleAddTask} />
              </div>
            ) : (
              <Button
                variant="ghost"
                className="w-full h-11 border border-dashed border-white/10 bg-white/5 hover:bg-white/10 text-white/60 hover:text-white font-medium gap-2 rounded-xl"
                onClick={() => setIsAddingTask(true)}
              >
                <Plus className="size-4" />
                Add Another Task
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
