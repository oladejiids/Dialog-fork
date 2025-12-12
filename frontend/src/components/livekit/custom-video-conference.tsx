import { useEffect, useRef, useState, useMemo } from 'react';
import {
    Participant,
    Track,
    LocalParticipant,
    ParticipantEvent,
    Room
} from 'livekit-client';
import { Video, Hand, Mic, MicOff, MonitorUp } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';

interface CustomVideoConferenceProps {
    participants: Participant[];
    room: Room | null;
}

interface VideoItem {
    id: string;
    participant: Participant;
    source: Track.Source;
}

export function CustomVideoConference({ participants, room }: CustomVideoConferenceProps) {
    // Track screen share changes to trigger re-renders
    const [screenShareUpdates, setScreenShareUpdates] = useState(0);

    useEffect(() => {
        const update = () => setScreenShareUpdates(prev => prev + 1);

        participants.forEach(p => {
            p.on(ParticipantEvent.TrackPublished, update);
            p.on(ParticipantEvent.TrackUnpublished, update);
            p.on(ParticipantEvent.TrackSubscribed, update);
            p.on(ParticipantEvent.TrackUnsubscribed, update);
        });

        return () => {
            participants.forEach(p => {
                p.off(ParticipantEvent.TrackPublished, update);
                p.off(ParticipantEvent.TrackUnpublished, update);
                p.off(ParticipantEvent.TrackSubscribed, update);
                p.off(ParticipantEvent.TrackUnsubscribed, update);
            });
        };
    }, [participants]);

    const videoItems = useMemo(() => {
        const items: VideoItem[] = [];

        participants.forEach(p => {
            // Always show camera tile (even if off, to show avatar)
            items.push({
                id: `${p.identity}-camera`,
                participant: p,
                source: Track.Source.Camera
            });

            const screenSharePub = p.getTrackPublication(Track.Source.ScreenShare);
            if (screenSharePub && (screenSharePub.isSubscribed || p instanceof LocalParticipant)) {
                items.push({
                    id: `${p.identity}-screen`,
                    participant: p,
                    source: Track.Source.ScreenShare
                });
            }
        });

        return items;
    }, [participants, screenShareUpdates]);

    // Calculate grid columns based on total items
    const getGridCols = () => {
        const count = videoItems.length;
        if (count === 0) return 1;
        if (count === 1) return 1;
        if (count === 2) return 2;
        if (count <= 4) return 2;
        if (count <= 9) return 3;
        if (count <= 16) return 4;
        return 5;
    };

    const [focusedId, setFocusedId] = useState<string | null>(null);

    const gridCols = getGridCols();

    // Focus logic: prioritize screen shares, allow manual pinning
    const defaultFocusItem = videoItems.find(item => item.source === Track.Source.ScreenShare);
    const selectedFocusItem = focusedId ? videoItems.find(item => item.id === focusedId) : null;
    const focusItem = selectedFocusItem || defaultFocusItem;

    // Sort remaining items: screen shares first, then cameras
    const otherItems = videoItems
        .filter(item => item !== focusItem)
        .sort((a, b) => {
            if (a.source === Track.Source.ScreenShare && b.source !== Track.Source.ScreenShare) return -1;
            if (a.source !== Track.Source.ScreenShare && b.source === Track.Source.ScreenShare) return 1;
            return 0;
        });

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

    // Focus Layout (Active Screen Share or Pinned User)
    if (focusItem) {
        return (
            <div className="h-full w-full p-4 flex gap-4 overflow-hidden">
                <div className="flex-1 min-w-0 relative bg-black/20 rounded-lg overflow-hidden flex items-center justify-center group">
                    <div className="w-full h-full">
                        <ParticipantVideo
                            key={focusItem.id}
                            participant={focusItem.participant}
                            source={focusItem.source}
                            room={room}
                            fitContainer={true}
                        />
                    </div>

                    {selectedFocusItem && (
                        <button
                            onClick={() => setFocusedId(null)}
                            className="absolute top-4 right-4 bg-black/60 hover:bg-black/80 text-white p-2 rounded-full opacity-0 group-hover:opacity-100 transition-opacity"
                            title="Unpin / Reset View"
                        >
                            <span className="text-xs font-semibold">✕ Unpin</span>
                        </button>
                    )}
                </div>

                {otherItems.length > 0 && (
                    <div className="w-48 flex-shrink-0 flex flex-col gap-2 overflow-y-auto pr-1 custom-scrollbar max-h-full">
                        {otherItems.map((item) => (
                            <div
                                key={item.id}
                                className="w-full aspect-video shrink-0 shadow-sm cursor-pointer hover:ring-2 hover:ring-primary/50 transition-all rounded-lg overflow-hidden"
                                onClick={() => setFocusedId(item.id)}
                            >
                                <ParticipantVideo
                                    participant={item.participant}
                                    source={item.source}
                                    room={room}
                                    compact={true}
                                />
                            </div>
                        ))}
                    </div>
                )}
            </div>
        );
    }

    // Standard Grid Layout
    return (
        <div
            className="h-full w-full p-4 overflow-y-auto overflow-x-hidden flex items-center justify-center"
        >
            <div
                className="w-full max-w-7xl grid gap-4 transition-all duration-300 ease-in-out"
                style={{
                    gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))`,
                    aspectRatio: videoItems.length === 1 ? '16/9' : 'auto',
                }}
            >
                {videoItems.map((item) => (
                    <ParticipantVideo
                        key={item.id}
                        participant={item.participant}
                        source={item.source}
                        room={room}
                    />
                ))}
            </div>
        </div>
    );
}

function ParticipantVideo({ participant, source, room, compact = false, fitContainer = false }: {
    participant: Participant,
    source: Track.Source,
    room?: Room | null,
    compact?: boolean,
    fitContainer?: boolean
}) {
    const videoRef = useRef<HTMLVideoElement>(null);
    const audioRef = useRef<HTMLAudioElement>(null);
    const [hasVideo, setHasVideo] = useState(false);
    const [hasAudio, setHasAudio] = useState(false);
    const [isSpeaking, setIsSpeaking] = useState(false);
    const [reaction, setReaction] = useState<string | null>(null);
    const [isHandRaised, setIsHandRaised] = useState(false);
    const isLocal = participant instanceof LocalParticipant;
    const isScreenShare = source === Track.Source.ScreenShare;

    useEffect(() => {
        const updateMetadata = () => {
            try {
                const metadata = participant.metadata ? JSON.parse(participant.metadata) : {};
                setIsHandRaised(!!metadata.handRaised);
            } catch (e) {
                setIsHandRaised(false);
            }
        };

        updateMetadata();
        participant.on('participantMetadataChanged', updateMetadata);
        return () => {
            participant.off('participantMetadataChanged', updateMetadata);
        };
    }, [participant]);

    useEffect(() => {
        if (!room) return;

        const handleData = (payload: Uint8Array, p?: Participant) => {
            if (p?.identity !== participant.identity) return;
            try {
                const decoder = new TextDecoder();
                const msg = JSON.parse(decoder.decode(payload));
                if (msg.type === 'reaction' && msg.emoji) {
                    setReaction(msg.emoji);
                    setTimeout(() => setReaction(null), 3000);
                }

                if (msg.type === 'hand_update' && msg.participantId === participant.identity) {
                    setIsHandRaised(!!msg.handRaised);
                }
            } catch (e) { /* ignore */ }
        };

        room.on('dataReceived', handleData);
        return () => { room.off('dataReceived', handleData); };
    }, [room, participant]);

    // Track updates & speaking status
    useEffect(() => {
        const updateTracks = () => {
            const videoPublication = participant.getTrackPublication(source);
            // Audio only on camera tiles, not screen share
            const audioPublication = !isScreenShare ? participant.getTrackPublication(Track.Source.Microphone) : undefined;

            setHasVideo(
                !!videoPublication?.track &&
                (videoPublication.isSubscribed || isLocal) &&
                !videoPublication.isMuted
            );

            if (!isScreenShare) {
                setHasAudio(
                    !!audioPublication?.track &&
                    audioPublication.isSubscribed &&
                    !audioPublication.isMuted
                );
            }

            setIsSpeaking(participant.isSpeaking);
        };

        const onIsSpeakingChanged = (speaking: boolean) => {
            setIsSpeaking(speaking);
        };

        updateTracks();

        participant.on(ParticipantEvent.TrackPublished, updateTracks);
        participant.on(ParticipantEvent.TrackUnpublished, updateTracks);
        participant.on(ParticipantEvent.TrackSubscribed, updateTracks);
        participant.on(ParticipantEvent.TrackUnsubscribed, updateTracks);
        participant.on(ParticipantEvent.TrackMuted, updateTracks);
        participant.on(ParticipantEvent.TrackUnmuted, updateTracks);
        participant.on(ParticipantEvent.IsSpeakingChanged, onIsSpeakingChanged);

        return () => {
            participant.off(ParticipantEvent.TrackPublished, updateTracks);
            participant.off(ParticipantEvent.TrackUnpublished, updateTracks);
            participant.off(ParticipantEvent.TrackSubscribed, updateTracks);
            participant.off(ParticipantEvent.TrackUnsubscribed, updateTracks);
            participant.off(ParticipantEvent.TrackMuted, updateTracks);
            participant.off(ParticipantEvent.TrackUnmuted, updateTracks);
            participant.off(ParticipantEvent.IsSpeakingChanged, onIsSpeakingChanged);
        };
    }, [participant, source, isLocal, isScreenShare]);

    // Attach video track
    useEffect(() => {
        const videoElement = videoRef.current;
        if (!videoElement) return;

        const videoPublication = participant.getTrackPublication(source);
        const videoTrack = videoPublication?.track;

        if (videoTrack && (videoPublication?.isSubscribed || isLocal)) {
            videoTrack.attach(videoElement);
            return () => {
                videoTrack.detach(videoElement);
            };
        }
    }, [participant, hasVideo, source, isLocal]);

    // Attach audio track (only for remote camera tiles)
    useEffect(() => {
        if (isLocal || isScreenShare) return;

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
    }, [participant, hasAudio, isLocal, isScreenShare]);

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
    const label = isScreenShare ? `${displayName}'s Screen` : displayName;

    return (
        <div className={`relative bg-gray-900 rounded-lg overflow-hidden shadow-md border ${isSpeaking ? 'border-green-500/50' : 'border-gray-800'} ${fitContainer ? 'w-full h-full' : 'aspect-video'}`}>
            {hasVideo ? (
                <video
                    ref={videoRef}
                    className={`w-full h-full object-contain ${!isScreenShare ? "object-cover" : "bg-black"}`} // Screen share should be contain (fit), camera cover
                    autoPlay
                    playsInline
                    muted={isLocal}
                />
            ) : (
                <div className="flex items-center justify-center h-full w-full bg-gradient-to-br from-gray-800 to-gray-900">
                    <div className="text-center">
                        {!isScreenShare ? (
                            <div className={`mx-auto rounded-full bg-primary/20 flex items-center justify-center mb-2 ${compact ? 'size-12' : 'size-20'}`}>
                                <span className={`${compact ? 'text-lg' : 'text-2xl'} font-semibold text-primary`}>
                                    {getInitials(displayName)}
                                </span>
                            </div>
                        ) : (
                            <div className={`mx-auto flex items-center justify-center mb-2 opacity-50 ${compact ? 'size-12' : 'size-20'}`}>
                                <span className={`${compact ? 'text-2xl' : 'text-4xl'}`}>🖥️</span>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {!isLocal && !isScreenShare && <audio ref={audioRef} autoPlay playsInline />}

            <AnimatePresence>
                {reaction && (
                    <motion.div
                        initial={{ opacity: 0, y: 20, scale: 0.5 }}
                        animate={{ opacity: 1, y: 0, scale: 1.5 }}
                        exit={{ opacity: 0, y: -20, scale: 0.5 }}
                        className={`absolute bottom-16 left-4 pointer-events-none z-50 drop-shadow-lg ${compact ? 'text-2xl' : 'text-4xl'}`}
                    >
                        {reaction}
                    </motion.div>
                )}
            </AnimatePresence>

            {isHandRaised && (
                <div className={`absolute top-2 left-2 z-10 bg-yellow-500/90 text-white rounded-full shadow-lg animate-bounce ${compact ? 'p-1' : 'p-1.5'}`}>
                    <Hand className={compact ? "size-3" : "size-5"} />
                </div>
            )}

            <div className={`absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/70 to-transparent text-white ${compact ? 'p-1.5 text-xs' : 'p-3 text-sm'}`}>
                <div className="flex items-center gap-1.5 truncate">
                    <span className="font-medium truncate">{label}</span>
                    {isLocal && <span className="opacity-75 shrink-0">(You)</span>}

                    {!isScreenShare && (
                        <div className="flex items-center gap-1 ml-auto shrink-0">
                            {!hasAudio ? (
                                <div className="bg-red-500/80 p-1 rounded-full text-white" title="Muted">
                                    <MicOff className={compact ? "size-2" : "size-3"} />
                                </div>
                            ) : isSpeaking ? (
                                <div className="bg-green-500/80 p-1 rounded-full text-white animate-pulse" title="Speaking">
                                    <Mic className={compact ? "size-2" : "size-3"} />
                                </div>
                            ) : null}
                        </div>
                    )}
                </div>
            </div>

            {/* Screen Share Self-View Overlay */}
            {isLocal && isScreenShare && (
                <div className="absolute inset-0 bg-background/80 backdrop-blur-sm flex flex-col items-center justify-center p-4 text-center z-20">
                    <div className="bg-primary/10 p-4 rounded-full mb-4">
                        <MonitorUp className="size-12 text-primary animate-pulse" />
                    </div>
                    <h3 className="text-xl font-semibold mb-2">You are sharing your screen</h3>
                    <p className="text-muted-foreground text-sm max-w-xs">
                        Your screen is being visible to other participants.
                    </p>
                </div>
            )}
        </div>
    );
}
