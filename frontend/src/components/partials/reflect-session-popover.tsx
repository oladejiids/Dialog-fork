import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Video, Mic, Users, Link as LinkIcon } from "lucide-react";
import { timeTrackingApi, type Session } from "@/lib/api/time-tracking";

interface ReflectSessionPopoverProps {
  session: Session;
  onComplete: () => void;
}

export function ReflectSessionPopover({
  session,
  onComplete,
}: ReflectSessionPopoverProps) {
  const [reflection, setReflection] = useState({
    textSummary: "",
    blocker: "none",
    blockerDescription: "",
    meetingLink: "",
  });
  const [saving, setSaving] = useState(false);

  // Load draft from localStorage on mount
  useEffect(() => {
    const saved = localStorage.getItem(`reflection_draft_${session.id}`);
    if (saved) {
      try {
        setReflection(JSON.parse(saved));
      } catch (e) {
        console.error("Failed to parse reflection draft", e);
      }
    }
  }, [session.id]);

  // Save draft to localStorage on change
  useEffect(() => {
    localStorage.setItem(
      `reflection_draft_${session.id}`,
      JSON.stringify(reflection),
    );
  }, [reflection, session.id]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await timeTrackingApi.reflectSession(session.id, reflection);
      localStorage.removeItem(`reflection_draft_${session.id}`);
      onComplete();
    } catch (error) {
      console.error("Failed to save reflection:", error);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4 p-4">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-lg">Session Reflection</h3>
        <span className="text-xs text-muted-foreground">
          Session {session.sessionNumber}
        </span>
      </div>

      <div className="space-y-3">
        <div className="flex gap-2">
          <Button variant="outline" className="flex-1 h-20 flex flex-col gap-2">
            <Video className="size-5" />
            <span className="text-xs">Record Video</span>
          </Button>
          <Button variant="outline" className="flex-1 h-20 flex flex-col gap-2">
            <Mic className="size-5" />
            <span className="text-xs">Record Audio</span>
          </Button>
        </div>

        <div className="space-y-2">
          <label className="text-sm font-medium">
            What did you accomplish?
          </label>
          <textarea
            className="w-full bg-muted/50 rounded-md p-3 text-sm min-h-[100px] resize-none focus:ring-1 focus:ring-primary"
            placeholder="Summary of your work..."
            value={reflection.textSummary}
            onChange={(e) =>
              setReflection({ ...reflection, textSummary: e.target.value })
            }
          />
        </div>

        <div className="space-y-2">
          <label className="text-sm font-medium">Collaborators</label>
          <div className="flex items-center gap-2 bg-muted/50 rounded-md p-2">
            <Users className="size-4 text-muted-foreground" />
            <input
              className="bg-transparent border-none text-sm w-full focus:outline-none"
              placeholder="Add team members..."
            />
          </div>
        </div>

        <div className="space-y-2">
          <label className="text-sm font-medium">Any blockers?</label>
          <div className="flex gap-2">
            {["none", "minor", "major"].map((level) => (
              <Button
                key={level}
                variant={reflection.blocker === level ? "default" : "outline"}
                size="sm"
                className="flex-1 capitalize"
                onClick={() => setReflection({ ...reflection, blocker: level })}
              >
                {level}
              </Button>
            ))}
          </div>
          {reflection.blocker !== "none" && (
            <textarea
              className="w-full bg-muted/30 rounded-md p-2 text-sm mt-2"
              placeholder="Describe the blocker..."
              value={reflection.blockerDescription}
              onChange={(e) =>
                setReflection({
                  ...reflection,
                  blockerDescription: e.target.value,
                })
              }
            />
          )}
        </div>

        <div className="space-y-2">
          <label className="text-sm font-medium">Related Meeting</label>
          <div className="flex items-center gap-2 bg-muted/50 rounded-md p-2">
            <LinkIcon className="size-4 text-muted-foreground" />
            <input
              className="bg-transparent border-none text-sm w-full focus:outline-none"
              placeholder="Paste link if applicable..."
              value={reflection.meetingLink}
              onChange={(e) =>
                setReflection({ ...reflection, meetingLink: e.target.value })
              }
            />
          </div>
        </div>
      </div>

      <Button className="w-full mt-4" onClick={handleSave} disabled={saving}>
        {saving ? "Saving..." : "Finish Reflection"}
      </Button>
    </div>
  );
}
