import { useState, useEffect, useCallback } from 'react';
import { apiRequest } from '@/lib/api';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';

interface Project {
  slug: string;
  name: string;
}

interface UploadRecordingModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  meetingCode: string;
  recordingId: string;
  onSuccess?: () => void;
}

export function UploadRecordingModal({
  open,
  onOpenChange,
  meetingCode,
  recordingId,
  onSuccess
}: UploadRecordingModalProps) {
  const [title, setTitle] = useState('');
  const [projectSlug, setProjectSlug] = useState('');
  const [description, setDescription] = useState('');
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingProjects, setLoadingProjects] = useState(false);

  useEffect(() => {
    if (open) {
      fetchProjects();
      // Set default title from call
      fetchCallInfo();
    }
  }, [open, meetingCode]);

  const fetchProjects = async () => {
  const fetchProjects = useCallback(async () => {
    setLoadingProjects(true);
    try {
      const data = await apiRequest<Project[]>('/projects');
      setProjects(data);
      if (data.length > 0 && !projectSlug) {
        setProjectSlug(data[0].slug);
      }
    } catch (err) {
      console.error('Failed to fetch projects:', err);
    } finally {
      setLoadingProjects(false);
    }
  }, [projectSlug]);

  const fetchCallInfo = useCallback(async () => {
    try {
      const call = await apiRequest<{ title: string }>(`/calls/${meetingCode}`);
      setTitle(`${call.title} - Recording`);
    } catch (err) {
      console.error('Failed to fetch call info:', err);
    }
  }, [callId]);

  useEffect(() => {
    if (open) {
      fetchProjects();
      // Set default title from call
      fetchCallInfo();
    }
  }, [open, fetchProjects, fetchCallInfo]);

  const handleUpload = async () => {
    if (!title.trim() || !projectSlug) {
      toast.error('Please fill in all required fields');
      return;
    }

    setLoading(true);
    try {
      await apiRequest<{ videoId: string; state: string }>(
        `/calls/${meetingCode}/recordings/${recordingId}/upload`,
        {
          method: 'POST',
          body: JSON.stringify({
            projectSlug,
            title: title.trim(),
            description: description.trim() || undefined,
          }),
        }
      );

      toast.success('Recording uploaded to project!');
      onSuccess?.();
      onOpenChange(false);

      // Navigate to video or project
      // navigate(`/projects/${projectSlug}/${video.videoId}`);
    } catch (err) {
      console.error('Failed to upload recording:', err);
      toast.error(err instanceof Error ? err.message : 'Failed to upload recording');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Upload Recording to Project</DialogTitle>
          <DialogDescription>
            Convert this call recording into a video in your project
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="title">Video Title *</Label>
            <Input
              id="title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Enter video title"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="project">Project *</Label>
            <Select value={projectSlug} onValueChange={setProjectSlug} disabled={loadingProjects}>
              <SelectTrigger>
                <SelectValue placeholder="Select a project" />
              </SelectTrigger>
              <SelectContent>
                {projects.map((project) => (
                  <SelectItem key={project.slug} value={project.slug}>
                    {project.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="description">Description (optional)</Label>
            <Input
              id="description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Enter description"
            />
          </div>

          <div className="flex gap-2 justify-end">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button onClick={handleUpload} disabled={loading || !title.trim() || !projectSlug}>
              {loading ? (
                <>
                  <Loader2 className="size-4 mr-2 animate-spin" />
                  Uploading...
                </>
              ) : (
                'Upload to Project'
              )}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

