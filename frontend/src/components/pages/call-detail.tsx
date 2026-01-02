import { useParams } from 'react-router-dom';
import { useState, useEffect, useCallback } from 'react';
import { apiRequest } from '@/lib/api';
import { RecordingsList } from '@/components/partials/recordings-list';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Calendar, Clock } from 'lucide-react';
import { Loader2 } from 'lucide-react';

interface Call {
  id: string;
  title: string;
  status: string;
  createdAt: string;
  startedAt?: string;
  endedAt?: string;
}

export default function CallDetail() {
  const { meetingCode } = useParams<{ meetingCode: string }>();
  const [call, setCall] = useState<Call | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchCall = useCallback(async () => {
    try {
      const data = await apiRequest<Call>(`/calls/${meetingCode}`);
      setCall(data);
    } catch (err) {
      console.error('Failed to fetch call:', err);
    } finally {
      setLoading(false);
    }
  }, [meetingCode]);

  useEffect(() => {
    if (meetingCode) {
      fetchCall();
    }
  }, [meetingCode, fetchCall]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="size-6 animate-spin" />
      </div>
    );
  }

  if (!call) {
    return <div>Call not found</div>;
  }

  return (
    <div className="container mx-auto py-8">
      <Card>
        <CardHeader>
          <CardTitle className="text-2xl">{call.title}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Call Info */}
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-sm">
              <Calendar className="size-4" />
              Created: {new Date(call.createdAt).toLocaleString()}
            </div>
            {call.startedAt && (
              <div className="flex items-center gap-2 text-sm">
                <Clock className="size-4" />
                Started: {new Date(call.startedAt).toLocaleString()}
              </div>
            )}
            {call.endedAt && (
              <div className="flex items-center gap-2 text-sm">
                <Clock className="size-4" />
                Ended: {new Date(call.endedAt).toLocaleString()}
              </div>
            )}
          </div>

          <div>
            <h3 className="text-lg font-semibold mb-4">Recordings</h3>
            <RecordingsList meetingCode={meetingCode!} />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

