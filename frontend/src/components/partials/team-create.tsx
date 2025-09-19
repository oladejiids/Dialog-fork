"use client"
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import {
  Check,
  Folder,
  Briefcase,
  Users as UsersRound,
  Building2,
  Rocket,
  Star,
  Target,
  Compass,
  CalendarDays,
  Coins,
  BarChart3,
  Clock,
  Bug,
  Flame,
  GitBranch,
  Globe,
  Key,
  Lightbulb,
  Map,
  Megaphone,
  MessageSquare as MsgIcon,
  Monitor,
  Music,
  Package,
  PenTool,
  PieChart,
  Server,
  Shield,
  ShoppingCart,
  Sun,
  Terminal,
  ThumbsUp,
  Wrench,
  Trophy,
  Truck,
  User,
  Wand2,
  Cpu,
  Database,
  Camera,
  Code2,
  Cloud,
  Coffee,
  Brain,
  Bell,
  Beaker,
  Book,
  Video,
  Calculator,
} from 'lucide-react'

type TeamCreateProps = {
  apiBase: string
  onCreated?: (team: { id: string; name: string; icon?: string; type?: string }) => void | Promise<void>
}

const categoryOptions = [
  { key: 'company', label: 'Company' },
  { key: 'startup', label: 'Startup' },
  { key: 'community', label: 'Community' },
  { key: 'education', label: 'Education' },
  { key: 'club', label: 'Club' },
  { key: 'personal', label: 'Personal' },
] as const

export function TeamCreateForm({ apiBase, onCreated }: TeamCreateProps) {
  const iconOptions = useMemo(() => ([
    { key: 'folder', label: 'Folder', icon: Folder },
    { key: 'compass', label: 'Compass', icon: Compass },
    { key: 'calendar', label: 'Calendar', icon: CalendarDays },
    { key: 'coins', label: 'Coins', icon: Coins },
    { key: 'target', label: 'Target', icon: Target },
    { key: 'briefcase', label: 'Briefcase', icon: Briefcase },
  { key: 'video', label: 'Video', icon: Video },
    { key: 'book', label: 'Book', icon: Book },
    { key: 'bar-chart', label: 'Bar Chart', icon: BarChart3 },
    { key: 'clock', label: 'Clock', icon: Clock },
    { key: 'bug', label: 'Bug', icon: Bug },
    { key: 'flame', label: 'Flame', icon: Flame },
    { key: 'git-branch', label: 'Git Branch', icon: GitBranch },
    { key: 'globe', label: 'Globe', icon: Globe },
    { key: 'key', label: 'Key', icon: Key },
    { key: 'lightbulb', label: 'Lightbulb', icon: Lightbulb },
    { key: 'map', label: 'Map', icon: Map },
    { key: 'megaphone', label: 'Megaphone', icon: Megaphone },
    { key: 'message', label: 'Message', icon: MsgIcon },
    { key: 'monitor', label: 'Monitor', icon: Monitor },
    { key: 'music', label: 'Music', icon: Music },
    { key: 'package', label: 'Package', icon: Package },
    { key: 'pen-tool', label: 'Pen Tool', icon: PenTool },
    { key: 'pie-chart', label: 'Pie Chart', icon: PieChart },
    { key: 'rocket', label: 'Rocket', icon: Rocket },
    { key: 'server', label: 'Server', icon: Server },
    { key: 'shield', label: 'Shield', icon: Shield },
    { key: 'cart', label: 'Cart', icon: ShoppingCart },
    { key: 'star', label: 'Star', icon: Star },
    { key: 'sun', label: 'Sun', icon: Sun },
    { key: 'terminal', label: 'Terminal', icon: Terminal },
    { key: 'thumbs-up', label: 'Thumbs Up', icon: ThumbsUp },
    { key: 'wrench', label: 'Wrench', icon: Wrench },
    { key: 'trophy', label: 'Trophy', icon: Trophy },
    { key: 'truck', label: 'Truck', icon: Truck },
    { key: 'user', label: 'User', icon: User },
    { key: 'users', label: 'Users', icon: UsersRound },
    { key: 'wand', label: 'Wand', icon: Wand2 },
    { key: 'cpu', label: 'CPU', icon: Cpu },
    { key: 'database', label: 'Database', icon: Database },
    { key: 'camera', label: 'Camera', icon: Camera },
    { key: 'code', label: 'Code', icon: Code2 },
    { key: 'cloud', label: 'Cloud', icon: Cloud },
    { key: 'coffee', label: 'Coffee', icon: Coffee },
    { key: 'brain', label: 'Brain', icon: Brain },
    { key: 'bell', label: 'Bell', icon: Bell },
    { key: 'beaker', label: 'Beaker', icon: Beaker },
    { key: 'building', label: 'Building', icon: Building2 },
    { key: 'calculator', label: 'Calculator', icon: Calculator },
  ] as const), [])

  const [name, setName] = useState('')
  const [iconKey, setIconKey] = useState<typeof iconOptions[number]['key']>('briefcase')
  const [iconQuery, setIconQuery] = useState('')
  const [category, setCategory] = useState<typeof categoryOptions[number]['key']>('company')
  const [busy, setBusy] = useState(false)

  const SelectedIcon = useMemo(() => iconOptions.find(i => i.key === iconKey)?.icon || Folder, [iconKey, iconOptions])
  const canSubmit = name.trim().length > 1 && !busy

  const submit = async () => {
    if (!canSubmit) return
    setBusy(true)
    try {
      const resp = await fetch(new URL('teams', apiBase).toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ name: name.trim(), icon: iconKey, type: category }),
      })
      if (resp.ok) {
        const team = await resp.json()
        await onCreated?.(team)
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="teamName">Team name</Label>
        <Input id="teamName" value={name} onChange={e => setName(e.target.value)} placeholder="e.g., Marketing" />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-2">
          <Label>Icon</Label>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" className="w-full justify-start gap-2">
                <SelectedIcon className="size-4" />
                <span className="text-sm">{iconOptions.find(i => i.key === iconKey)?.label}</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-[280px]">
              <div className="p-2 border-b">
                <input
                  className="h-8 w-full rounded-md border bg-background px-2 text-sm"
                  placeholder="Search icons..."
                  value={iconQuery}
                  onChange={(e) => setIconQuery(e.target.value)}
                />
              </div>
              <div className="max-h-64 overflow-auto">
                <div className="grid grid-cols-2 gap-1 p-1">
                  {iconOptions
                    .filter(opt => opt.label.toLowerCase().includes(iconQuery.toLowerCase()) || opt.key.includes(iconQuery.toLowerCase()))
                    .map(opt => (
                      <DropdownMenuItem key={opt.key} className="gap-2" onClick={() => setIconKey(opt.key)}>
                        <opt.icon className="size-4" />
                        <span className="text-sm">{opt.label}</span>
                        {iconKey === opt.key ? <Check className="ml-auto size-4" /> : null}
                      </DropdownMenuItem>
                    ))}
                </div>
              </div>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div className="space-y-2">
          <Label>Category</Label>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" className="w-full justify-start gap-2">
                <span className="text-sm">{categoryOptions.find(c => c.key === category)?.label}</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-[240px]">
              {categoryOptions.map(c => (
                <DropdownMenuItem key={c.key} className="gap-2" onClick={() => setCategory(c.key)}>
                  <span className="text-sm">{c.label}</span>
                  {category === c.key ? <Check className="ml-auto size-4" /> : null}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <Button onClick={submit} disabled={!canSubmit} className="w-full">Create team</Button>
    </div>
  )
}
