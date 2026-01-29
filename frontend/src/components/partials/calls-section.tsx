import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Video, Calendar, Clock, Share2, Check } from 'lucide-react';
import { toast } from 'sonner';
import { apiUrl } from '@/lib/api';

interface Call {
  id: string;
  meetingCode?: string; // Primary identifier (prefer over id)
  title: string;
  status: string;
  createdAt: string;
  startedAt?: string;
  endedAt?: string;
}

interface CallsSectionProps {
  calls: Call[];
  maxItems?: number;
}

const formatDate = (dateString: string): string => {
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return 'just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString();
};

const getStatusBadge = (status: string) => {
  const statusConfig = {
    scheduled: { label: 'Scheduled', className: 'bg-blue-500/10 text-blue-500' },
    active: { label: 'Active', className: 'bg-green-500/10 text-green-500' },
    ended: { label: 'Ended', className: 'bg-gray-500/10 text-gray-500' },
  };

  const config = statusConfig[status as keyof typeof statusConfig] || statusConfig.scheduled;
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${config.className}`}>
      {config.label}
    </span>
  );
};

export function CallsSection({ calls, maxItems = 5 }: CallsSectionProps) {
  const navigate = useNavigate();
  const displayedCalls = calls.slice(0, maxItems);
  const [sharingMeetingCode, setSharingMeetingCode] = useState<string | null>(null);
  const [copiedMeetingCode, setCopiedMeetingCode] = useState<string | null>(null);

  const handleShare = async (meetingCode: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSharingMeetingCode(meetingCode);

    try {
      const response = await fetch(apiUrl(`calls/${meetingCode}/sharelinks`), {
        method: 'POST',
        credentials: 'include',
      });

      if (!response.ok) {
        throw new Error('Failed to create share link');
      }

      const shareLink = await response.json();
      const shareUrl = `${window.location.origin}/share/${shareLink.id}`;
      
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        setCopiedMeetingCode(meetingCode);
        toast.success('Share link copied to clipboard!');
        setTimeout(() => setCopiedMeetingCode(null), 2000);
      } else {
        toast.error('Clipboard not available');
      }
    } catch (err) {
      console.error('Failed to share call:', err);
      toast.error('Failed to share call');
    } finally {
      setSharingMeetingCode(null);
    }
  };

  if (calls.length === 0) {
    return null;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-semibold tracking-tight">Recent Calls</h2>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate('/calls')}
        >
          View All
        </Button>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {displayedCalls.map((call) => (
          <Card
            key={call.id}
            className="cursor-pointer transition-colors hover:bg-accent"
            onClick={() => navigate(`/live-call/${call.meetingCode || call.id}`)}
          >
            <CardContent className="p-4">
              <div className="flex items-start justify-between gap-2 mb-2">
                <div className="flex items-center gap-2 flex-1 min-w-0">
                  <Video className="size-4 text-primary shrink-0" />
                  <h3 className="font-medium text-sm truncate">{call.title}</h3>
                </div>
                <div className="flex items-center gap-2">
                  {getStatusBadge(call.status)}
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-6"
                    onClick={(e) => handleShare(call.meetingCode || call.id, e)}
                    disabled={sharingMeetingCode === (call.meetingCode || call.id)}
                  >
                    {copiedMeetingCode === (call.meetingCode || call.id) ? (
                      <Check className="size-3 text-green-500" />
                    ) : (
                      <Share2 className="size-3" />
                    )}
                  </Button>
                </div>
              </div>
              <div className="flex items-center gap-4 text-xs text-muted-foreground mt-3">
                <div className="flex items-center gap-1">
                  <Calendar className="size-3" />
                  {formatDate(call.createdAt)}
                </div>
                {call.status === 'active' && call.startedAt && (
                  <div className="flex items-center gap-1">
                    <Clock className="size-3" />
                    Started {formatDate(call.startedAt)}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

