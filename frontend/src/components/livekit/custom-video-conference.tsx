import { useEffect, useRef, useState } from 'react';
import {
    Participant,
    Track,
    LocalParticipant,
    ParticipantEvent
} from 'livekit-client';
import { Video } from 'lucide-react';

interface CustomVideoConferenceProps {
    participants: Participant[];
}

export function CustomVideoConference({ participants }: CustomVideoConferenceProps) {
    // Calculate grid columns based on number of participants
    const getGridCols = () => {
        if (participants.length === 0) return 1;
        if (participants.length === 1) return 1;
        if (participants.length === 2) return 2;
        if (participants.length <= 4) return 2;
        if (participants.length <= 9) return 3;
        if (participants.length <= 16) return 4;
        return 5;
    };

    const gridCols = getGridCols();

    if (participants.length === 0) {
        return (
            <div className="flex h-full w-full items-center justify-center">
                <div className="text-center text-muted-foreground">
                    <Video className="mx-auto size-12 mb-4 opacity-50" />
                    <p>Waiting for participants...</p>
                </div>
            </div>
        );
    }

    return (
        <div
            className="h-full w-full p-4 overflow-y-auto overflow-x-hidden flex items-center justify-center"
        >
            <div
                className="w-full max-w-7xl grid gap-4 transition-all duration-300 ease-in-out"
                style={{
                    gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))`,
                    aspectRatio: participants.length === 1 ? '16/9' : 'auto',
                }}
            >
                {participants.map((participant) => (
                    <ParticipantVideo
                        key={participant.identity}
                        participant={participant}
                    />
                ))}
            </div>
        </div>
    );
}

function ParticipantVideo({ participant }: { participant: Participant }) {
    const videoRef = useRef<HTMLVideoElement>(null);
    const audioRef = useRef<HTMLAudioElement>(null);
    const [hasVideo, setHasVideo] = useState(false);
    const [hasAudio, setHasAudio] = useState(false);
    const isLocal = participant instanceof LocalParticipant;

    useEffect(() => {
        const updateTracks = () => {
            // Get current track publications
            const videoPublication = participant.getTrackPublication(Track.Source.Camera);
            const audioPublication = participant.getTrackPublication(Track.Source.Microphone);

            // Check if tracks are subscribed and not muted
            setHasVideo(
                !!videoPublication?.track &&
                videoPublication.isSubscribed &&
                !videoPublication.isMuted
            );
            setHasAudio(
                !!audioPublication?.track &&
                audioPublication.isSubscribed &&
                !audioPublication.isMuted
            );
        };

        // Update immediately
        updateTracks();

        // Listen to all relevant events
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
    }, [participant]);

    // Attach video track
    useEffect(() => {
        const videoElement = videoRef.current;
        if (!videoElement) return;

        const videoPublication = participant.getTrackPublication(Track.Source.Camera);
        const videoTrack = videoPublication?.track;

        if (videoTrack && videoPublication?.isSubscribed) {
            videoTrack.attach(videoElement);
            return () => {
                videoTrack.detach(videoElement);
            };
        }
    }, [participant, hasVideo]);

    // Attach audio track (only for remote participants)
    useEffect(() => {
        if (isLocal) return; // Don't play local audio (causes echo)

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
    }, [participant, hasAudio, isLocal]);

    // Get participant initials for avatar
    const getInitials = (name: string) => {
        return name
            .split(' ')
            .map(n => n[0])
            .join('')
            .toUpperCase()
            .slice(0, 2);
    };

    const displayName = participant.name || participant.identity;

    return (
        <div className="relative bg-gray-900 rounded-lg overflow-hidden aspect-video">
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
                    <div className="text-center">
                        <div className="mx-auto size-20 rounded-full bg-primary/20 flex items-center justify-center mb-3">
                            <span className="text-2xl font-semibold text-primary">
                                {getInitials(displayName)}
                            </span>
                        </div>
                        <p className="text-sm font-medium text-gray-300">{displayName}</p>
                    </div>
                </div>
            )}

            {/* Audio element for remote participants */}
            {!isLocal && <audio ref={audioRef} autoPlay playsInline />}

            {/* Participant name overlay */}
            <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/70 to-transparent text-white text-sm p-3">
                <div className="flex items-center gap-2">
                    <span className="font-medium">{displayName}</span>
                    {isLocal && <span className="text-xs opacity-75">(You)</span>}
                    {!hasAudio && !isLocal && (
                        <span className="text-xs opacity-75">(Muted)</span>
                    )}
                </div>
            </div>
        </div>
    );
}
