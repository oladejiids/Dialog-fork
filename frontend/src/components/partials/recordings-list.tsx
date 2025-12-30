import { useState, useEffect, useCallback } from 'react';
import { apiRequest } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Video, Download, Upload, Loader2, Calendar } from 'lucide-react';
import { toast } from 'sonner';
import { UploadRecordingModal } from './upload-recording-modal';

interface Recording {
  id: string;
  egressId: string;
  status: string;
  createdAt: string;
  completedAt?: string;
  storagePath?: string;
}

interface RecordingsListProps {
  meetingCode: string;
}

export function RecordingsList({ meetingCode }: RecordingsListProps) {
  const { profile } = useAuth();
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploadingId] = useState<string | null>(null);
  const [, setCall] = useState<{ createdBy: string } | null>(null);
  const [isOrganizer, setIsOrganizer] = useState(false);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [selectedRecording, setSelectedRecording] = useState<Recording | null>(null);

  useEffect(() => {
    fetchRecordings();
    fetchCallInfo();
  }, [meetingCode]);

  const fetchCallInfo = useCallback(async () => {
    try {
      const data = await apiRequest<{ createdBy: string }>(`/calls/${meetingCode}`);
      setCall(data);
      setIsOrganizer(data.createdBy === profile?.id);
    } catch (err) {
      console.error('Failed to fetch call info:', err);
    }
  }, [meetingCode, profile?.id]);

  const fetchRecordings = useCallback(async () => {
    try {
      const data = await apiRequest<Recording[]>(`/calls/${meetingCode}/recordings`);
      setRecordings(data);
    } catch (err) {
      console.error('Failed to fetch recordings:', err);
      toast.error('Failed to load recordings');
    } finally {
      setLoading(false);
    }
  }, [meetingCode]);

  useEffect(() => {
    fetchRecordings();
    fetchCallInfo();
  }, [fetchRecordings, fetchCallInfo]);

  const handleDownload = (recording: Recording) => {
    window.open(`/api/v1/calls/${meetingCode}/recordings/${recording.id}/stream`, '_blank');
  };

  const handleUpload = (recording: Recording) => {
    setSelectedRecording(recording);
    setUploadModalOpen(true);
  };

  const handleUploadSuccess = () => {
    setUploadModalOpen(false);
    setSelectedRecording(null);
    toast.success('Recording uploaded to project!');
  };

  if (loading) {
    return <div className="text-center py-8"><Loader2 className="size-6 animate-spin mx-auto" /></div>;
  }

  if (recordings.length === 0) {
    return (
      <div className="text-center py-8 text-muted-foreground">
        <Video className="size-12 mx-auto mb-4 opacity-50" />
        <p>No recordings available for this call</p>
      </div>
    );
  }

  return (
    <>
      <div className="space-y-4">
        {recordings.map((recording) => (
          <Card key={recording.id}>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-lg">Recording</CardTitle>
                  <CardDescription>
                    <div className="flex items-center gap-2 mt-1">
                      <Calendar className="size-3" />
                      {new Date(recording.createdAt).toLocaleString()}
                    </div>
                  </CardDescription>
                </div>
                <span className={`px-2 py-1 rounded text-xs ${recording.status === 'completed'
                    ? 'bg-green-500/10 text-green-500'
                    : 'bg-yellow-500/10 text-yellow-500'
                  }`}>
                  {recording.status}
                </span>
              </div>
            </CardHeader>
            <CardContent>
              <div className="flex gap-2">
                {recording.status === 'completed' && (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleDownload(recording)}
                    >
                      <Download className="size-4 mr-2" />
                      Download
                    </Button>
                    {/* Upload button - Only visible to organizer */}
                    {isOrganizer && (
                      <Button
                        variant="default"
                        size="sm"
                        onClick={() => handleUpload(recording)}
                        disabled={uploadingId === recording.id}
                      >
                        {uploadingId === recording.id ? (
                          <>
                            <Loader2 className="size-4 mr-2 animate-spin" />
                            Uploading...
                          </>
                        ) : (
                          <>
                            <Upload className="size-4 mr-2" />
                            Upload to Project
                          </>
                        )}
                      </Button>
                    )}
                  </>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {selectedRecording && (
        <UploadRecordingModal
          open={uploadModalOpen}
          onOpenChange={setUploadModalOpen}
          meetingCode={meetingCode}
          recordingId={selectedRecording.id}
          onSuccess={handleUploadSuccess}
        />
      )}
    </>
  );
}

