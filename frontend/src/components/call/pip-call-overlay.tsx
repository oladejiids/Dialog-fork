import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Participant, Track, LocalParticipant, ParticipantEvent } from 'livekit-client';
import { Mic, MicOff, Video, VideoOff, Maximize2, PhoneOff, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useCall } from '@/context/CallContext';

export function PiPCallOverlay() {
  const {
    room,
    participants,
    isMinimized,
    isRecording,
    isMuted,
    isVideoOff,
    toggleMute,
    toggleVideo,
    expandCall,
    leaveCall,
  } = useCall();

  // Only render when minimized and in a call
  if (!isMinimized || !room) {
    return null;
  }

  // Get the participant to display (prefer remote, fallback to local)
  const localParticipant = participants.find(p => p instanceof LocalParticipant);
  const remoteParticipants = participants.filter(p => !(p instanceof LocalParticipant));
  const displayParticipant = remoteParticipants[0] || localParticipant;

  return createPortal(
    <div className="fixed bottom-4 right-4 z-[45] w-[280px] rounded-lg shadow-2xl border border-border bg-background overflow-hidden">
      {/* Video Area */}
      <div className="relative aspect-video bg-gray-900">
        {displayParticipant ? (
          <PiPParticipantVideo participant={displayParticipant} />
        ) : (
          <div className="flex items-center justify-center h-full text-muted-foreground">
            <Video className="size-8 opacity-50" />
          </div>
        )}

        {/* Participant count badge */}
        <div className="absolute top-2 left-2 bg-black/60 px-2 py-1 rounded text-xs text-white flex items-center gap-1">
          <Users className="size-3" />
          <span>{participants.length}</span>
        </div>

        {/* Recording indicator */}
        {isRecording && (
          <div className="absolute top-2 right-2 bg-red-500 px-2 py-1 rounded text-xs text-white font-medium flex items-center gap-1">
            <span className="size-2 bg-white rounded-full animate-pulse" />
            REC
          </div>
        )}
      </div>

      {/* Controls Bar */}
      <div className="flex items-center justify-between p-2 bg-muted/50">
        <div className="flex gap-1">
          <Button
            size="icon"
            variant={isMuted ? 'destructive' : 'ghost'}
            className="size-8"
            onClick={toggleMute}
            title={isMuted ? 'Unmute' : 'Mute'}
          >
            {isMuted ? <MicOff className="size-4" /> : <Mic className="size-4" />}
          </Button>
          <Button
            size="icon"
            variant={isVideoOff ? 'destructive' : 'ghost'}
            className="size-8"
            onClick={toggleVideo}
            title={isVideoOff ? 'Turn on camera' : 'Turn off camera'}
          >
            {isVideoOff ? <VideoOff className="size-4" /> : <Video className="size-4" />}
          </Button>
        </div>

        <div className="flex gap-1">
          <Button
            size="icon"
            variant="ghost"
            className="size-8"
            onClick={expandCall}
            title="Return to call"
          >
            <Maximize2 className="size-4" />
          </Button>
          <Button
            size="icon"
            variant="destructive"
            className="size-8"
            onClick={leaveCall}
            title="Leave call"
          >
            <PhoneOff className="size-4" />
          </Button>
        </div>
      </div>
    </div>,
    document.body
  );
}

// Simplified participant video for PiP
function PiPParticipantVideo({ participant }: { participant: Participant }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [hasVideo, setHasVideo] = useState(false);
  const isLocal = participant instanceof LocalParticipant;

  // Track updates
  useEffect(() => {
    const updateTracks = () => {
      const videoPublication = participant.getTrackPublication(Track.Source.Camera);
      setHasVideo(
        !!videoPublication?.track &&
        (videoPublication.isSubscribed || isLocal) &&
        !videoPublication.isMuted
      );
    };

    updateTracks();

    participant.on(ParticipantEvent.TrackPublished, updateTracks);
    participant.on(ParticipantEvent.TrackUnpublished, updateTracks);
    participant.on(ParticipantEvent.TrackSubscribed, updateTracks);
    participant.on(ParticipantEvent.TrackUnsubscribed, updateTracks);
    participant.on(ParticipantEvent.TrackMuted, updateTracks);
    participant.on(ParticipantEvent.TrackUnmuted, updateTracks);

    return () => {
      participant.off(ParticipantEvent.TrackPublished, updateTracks);
      participant.off(ParticipantEvent.TrackUnpublished, updateTracks);
      participant.off(ParticipantEvent.TrackSubscribed, updateTracks);
      participant.off(ParticipantEvent.TrackUnsubscribed, updateTracks);
      participant.off(ParticipantEvent.TrackMuted, updateTracks);
      participant.off(ParticipantEvent.TrackUnmuted, updateTracks);
    };
  }, [participant, isLocal]);

  // Attach video track
  useEffect(() => {
    const videoElement = videoRef.current;
    if (!videoElement) return;

    const videoPublication = participant.getTrackPublication(Track.Source.Camera);
    const videoTrack = videoPublication?.track;

    if (videoTrack && (videoPublication?.isSubscribed || isLocal)) {
      videoTrack.attach(videoElement);
      return () => {
        videoTrack.detach(videoElement);
      };
    }
  }, [participant, hasVideo, isLocal]);

  // Attach audio track (only for remote participants)
  useEffect(() => {
    if (isLocal) return;

    const audioElement = audioRef.current;
    if (!audioElement) return;

    const audioPublication = participant.getTrackPublication(Track.Source.Microphone);
    const audioTrack = audioPublication?.track;

    if (audioTrack && audioPublication?.isSubscribed) {
      audioTrack.attach(audioElement);
      return () => {
        audioTrack.detach(audioElement);
      };
    }
  }, [participant, isLocal]);

  const displayName = participant.name || participant.identity;
  const getInitials = (name: string) => {
    return name
      .split(' ')
      .map(n => n[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);
  };

  return (
    <div className="relative w-full h-full">
      {hasVideo ? (
        <video
          ref={videoRef}
          className="w-full h-full object-cover"
          autoPlay
          playsInline
          muted={isLocal}
        />
      ) : (
        <div className="flex items-center justify-center h-full w-full bg-gradient-to-br from-gray-800 to-gray-900">
          <div className="size-16 rounded-full bg-primary/20 flex items-center justify-center">
            <span className="text-xl font-semibold text-primary">
              {getInitials(displayName)}
            </span>
          </div>
        </div>
      )}

      {/* Hidden audio element for remote participants */}
      {!isLocal && <audio ref={audioRef} autoPlay playsInline />}

      {/* Name label */}
      <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/70 to-transparent p-2">
        <span className="text-xs text-white font-medium truncate block">
          {displayName} {isLocal && '(You)'}
        </span>
      </div>
    </div>
  );
}
