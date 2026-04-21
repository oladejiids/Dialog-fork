import { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import {
    Participant,
    Track,
    LocalParticipant,
    ParticipantEvent,
    Room,
    RoomEvent
} from 'livekit-client';
import { Video, Hand, Mic, MicOff, SignalHigh, SignalMedium, SignalLow, Signal } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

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
    const isMobile = useIsMobile();
    const [screenShareUpdates, setScreenShareUpdates] = useState(0);

    useEffect(() => {
        const update = () => setScreenShareUpdates(prev => prev + 1);

        participants.forEach(p => {
            p.on(ParticipantEvent.TrackPublished, update);
            p.on(ParticipantEvent.TrackUnpublished, update);
            p.on(ParticipantEvent.TrackSubscribed, update);
            p.on(ParticipantEvent.TrackUnsubscribed, update);
        });

        if (room) {
            room.on(RoomEvent.LocalTrackPublished, update);
            room.on(RoomEvent.LocalTrackUnpublished, update);
        }

        return () => {
            participants.forEach(p => {
                p.off(ParticipantEvent.TrackPublished, update);
                p.off(ParticipantEvent.TrackUnpublished, update);
                p.off(ParticipantEvent.TrackSubscribed, update);
                p.off(ParticipantEvent.TrackUnsubscribed, update);
            });

            if (room) {
                room.off(RoomEvent.LocalTrackPublished, update);
                room.off(RoomEvent.LocalTrackUnpublished, update);
            }
        };
    }, [participants, room]);

    const videoItems = useMemo(() => {
        const items: VideoItem[] = [];

        // Touch the ticker so eslint recognizes the dependency used for recomputing on track events
        void screenShareUpdates;

        participants.forEach(p => {
            // Always show camera tile (even if off, to show avatar)
            items.push({
                id: `${p.identity}-camera`,
                participant: p,
                source: Track.Source.Camera
            });

            const screenSharePub = p.getTrackPublication(Track.Source.ScreenShare);
            // Show screen share if published (LiveKit auto-subscribes, so we show it even if not yet subscribed)
            if (screenSharePub) {
                items.push({
                    id: `${p.identity}-screen`,
                    participant: p,
                    source: Track.Source.ScreenShare
                });
            }
        });

        return items;
    }, [participants, screenShareUpdates]);

    const getGridCols = () => {
        if (isMobile) {
            return 1;
        }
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

    if (focusItem) {
        if (isMobile) {
            return (
                <div className="h-full w-full flex flex-col gap-2 overflow-hidden">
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
                                className="absolute top-2 right-2 bg-black/70 hover:bg-black/90 text-white p-2 rounded-full touch-manipulation"
                                title="Unpin / Reset View"
                            >
                                <span className="text-xs font-semibold">✕ Unpin</span>
                            </button>
                        )}
                    </div>

                    {otherItems.length > 0 && (
                        <div className="flex gap-2 overflow-x-auto pb-2 px-2 custom-scrollbar">
                            {otherItems.map((item) => (
                                <div
                                    key={item.id}
                                    className="w-32 flex-shrink-0 aspect-video shadow-sm cursor-pointer active:ring-2 active:ring-primary/50 transition-all rounded-lg overflow-hidden touch-manipulation"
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

    return (
        <div
            className={cn(
                "h-full w-full overflow-hidden flex items-center justify-center",
                isMobile ? "p-2" : "p-4"
            )}
        >
            <div
                className={cn(
                    "w-full h-full grid transition-all duration-300 ease-in-out",
                    isMobile ? "gap-2 max-w-full" : "gap-4 max-w-7xl"
                )}
                style={{
                    gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))`,
                }}
            >
                {videoItems.map((item) => (
                    <ParticipantVideo
                        key={item.id}
                        participant={item.participant}
                        source={item.source}
                        room={room}
                        fitContainer={true}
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
    const [connectionQuality, setConnectionQuality] = useState(participant.connectionQuality);
    const [zoom, setZoom] = useState(1);
    const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
    const isLocal = participant instanceof LocalParticipant;
    const isScreenShare = source === Track.Source.ScreenShare;

    useEffect(() => {
        const updateMetadata = () => {
            try {
                const metadata = participant.metadata ? JSON.parse(participant.metadata) : {};
                setIsHandRaised(!!metadata.handRaised);
            } catch {
                setIsHandRaised(false);
            }
        };

        const updateConnectionQuality = (quality: any) => {
            setConnectionQuality(quality);
        };

        updateMetadata();
        participant.on('participantMetadataChanged', updateMetadata);
        participant.on(ParticipantEvent.ConnectionQualityChanged, updateConnectionQuality);
        return () => {
            participant.off('participantMetadataChanged', updateMetadata);
            participant.off(ParticipantEvent.ConnectionQualityChanged, updateConnectionQuality);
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
            } catch { /* ignore */ }
        };

        room.on('dataReceived', handleData);
        return () => { room.off('dataReceived', handleData); };
    }, [room, participant]);

    // Track updates & speaking status
    useEffect(() => {
        const updateTracks = () => {
            const videoPublication = participant.getTrackPublication(source);
            const audioSource = isScreenShare ? Track.Source.ScreenShareAudio : Track.Source.Microphone;
            const audioPublication = participant.getTrackPublication(audioSource);

            const newHasVideo = !!videoPublication?.track &&
                (videoPublication.isSubscribed || isLocal) &&
                !videoPublication.isMuted;

            console.log('[ParticipantVideo] updateTracks called', {
                participantIdentity: participant.identity,
                source,
                isLocal,
                hasVideoTrack: !!videoPublication?.track,
                isSubscribed: videoPublication?.isSubscribed,
                isMuted: videoPublication?.isMuted,
                newHasVideo,
                currentHasVideo: hasVideo,
            });

            setHasVideo(newHasVideo);
            setHasAudio(
                !!audioPublication?.track &&
                audioPublication.isSubscribed &&
                !audioPublication.isMuted
            );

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

        if (room && isLocal) {
            const handleLocalTrackPublished = (publication: any) => {
                if (publication?.source === source) {
                    console.log('[ParticipantVideo] LocalTrackPublished event for this source', {
                        source,
                        publicationSource: publication?.source,
                    });
                    setTimeout(updateTracks, 50);
                }
            };
            
            const handleLocalTrackUnpublished = (publication: any) => {
                if (publication?.source === source) {
                    console.log('[ParticipantVideo] LocalTrackUnpublished event for this source', {
                        source,
                        publicationSource: publication?.source,
                    });
                    updateTracks();
                }
            };

            room.on(RoomEvent.LocalTrackPublished, handleLocalTrackPublished);
            room.on(RoomEvent.LocalTrackUnpublished, handleLocalTrackUnpublished);

            return () => {
                participant.off(ParticipantEvent.TrackPublished, updateTracks);
                participant.off(ParticipantEvent.TrackUnpublished, updateTracks);
                participant.off(ParticipantEvent.TrackSubscribed, updateTracks);
                participant.off(ParticipantEvent.TrackUnsubscribed, updateTracks);
                participant.off(ParticipantEvent.TrackMuted, updateTracks);
                participant.off(ParticipantEvent.TrackUnmuted, updateTracks);
                participant.off(ParticipantEvent.IsSpeakingChanged, onIsSpeakingChanged);
                room.off(RoomEvent.LocalTrackPublished, handleLocalTrackPublished);
                room.off(RoomEvent.LocalTrackUnpublished, handleLocalTrackUnpublished);
            };
        }

        return () => {
            participant.off(ParticipantEvent.TrackPublished, updateTracks);
            participant.off(ParticipantEvent.TrackUnpublished, updateTracks);
            participant.off(ParticipantEvent.TrackSubscribed, updateTracks);
            participant.off(ParticipantEvent.TrackUnsubscribed, updateTracks);
            participant.off(ParticipantEvent.TrackMuted, updateTracks);
            participant.off(ParticipantEvent.TrackUnmuted, updateTracks);
            participant.off(ParticipantEvent.IsSpeakingChanged, onIsSpeakingChanged);
        };
    }, [participant, source, isLocal, isScreenShare, room, hasVideo]);

    // Attach video track
    useEffect(() => {
        const videoElement = videoRef.current;
        if (!videoElement) {
            console.log('[ParticipantVideo] No video element available');
            return;
        }

        const videoPublication = participant.getTrackPublication(source);
        const videoTrack = videoPublication?.track;
        const shouldAttach = videoTrack && (videoPublication?.isSubscribed || isLocal) && !videoPublication?.isMuted;

        console.log('[ParticipantVideo] Video attachment effect', {
            participantIdentity: participant.identity,
            source,
            isLocal,
            hasVideo,
            hasVideoTrack: !!videoTrack,
            isSubscribed: videoPublication?.isSubscribed,
            isMuted: videoPublication?.isMuted,
            trackId: videoTrack?.sid,
            shouldAttach,
        });

        if (shouldAttach) {
            console.log('[ParticipantVideo] Attaching video track to element');
            
            const attachTrack = async () => {
                try {
                    if (videoElement.srcObject) {
                        console.log('[ParticipantVideo] Video element already has srcObject, detaching first');
                        const existingTracks = (videoElement.srcObject as MediaStream)?.getTracks() || [];
                        existingTracks.forEach(track => track.stop());
                    }
                    
                    videoTrack.attach(videoElement);
                    
                    // If this is an audio track or if we need to sync output device
                    if (room && 'setSinkId' in videoElement) {
                        const selectedOutputId = localStorage.getItem('selectedAudioOutputId');
                        if (selectedOutputId) {
                            try {
                                await (videoElement as any).setSinkId(selectedOutputId);
                            } catch (e) {
                                console.warn('[ParticipantVideo] Failed to set sinkId on video element:', e);
                            }
                        }
                    }

                    await new Promise(resolve => setTimeout(resolve, 50));
                    
                    const playPromise = videoElement.play();
                    if (playPromise !== undefined) {
                        await playPromise;
                        console.log('[ParticipantVideo] Video play succeeded');
                    }
                } catch (err) {
                    console.error('[ParticipantVideo] Error attaching/playing video track:', err);
                }
            };
            
            attachTrack();
            
            return () => {
                console.log('[ParticipantVideo] Detaching video track');
                try {
                    videoTrack.detach(videoElement);
                    if (videoElement.srcObject) {
                        const stream = videoElement.srcObject as MediaStream;
                        stream.getTracks().forEach(track => track.stop());
                        videoElement.srcObject = null;
                    }
                } catch (err) {
                    console.warn('[ParticipantVideo] Error detaching video track:', err);
                }
            };
        } else {
            console.log('[ParticipantVideo] Not attaching video track', {
                hasTrack: !!videoTrack,
                isSubscribed: videoPublication?.isSubscribed,
                isLocal,
                isMuted: videoPublication?.isMuted,
            });
            
            if (videoElement.srcObject) {
                console.log('[ParticipantVideo] Clearing video element srcObject');
                const stream = videoElement.srcObject as MediaStream;
                stream.getTracks().forEach(track => track.stop());
                videoElement.srcObject = null;
            }
        }
    }, [participant, hasVideo, source, isLocal]);

    const handleZoomReset = () => {
        setZoom(1);
        setPanOffset({ x: 0, y: 0 });
    };

    // Attach audio track for remote participants (mic on camera tiles, screen-share audio on screen tiles).
    useEffect(() => {
        if (isLocal) return;

        const audioElement = audioRef.current;
        if (!audioElement) return;

        const audioSource = isScreenShare ? Track.Source.ScreenShareAudio : Track.Source.Microphone;
        const audioPublication = participant.getTrackPublication(audioSource);
        const audioTrack = audioPublication?.track;

        if (audioTrack && audioPublication?.isSubscribed && !audioPublication?.isMuted) {
            audioTrack.attach(audioElement);
            
            // Fix Speaker Selection persistence: Apply selected speaker to newly attached audio element
            if ('setSinkId' in audioElement) {
                const selectedOutputId = localStorage.getItem('selectedAudioOutputId');
                if (selectedOutputId) {
                    try {
                        (audioElement as any).setSinkId(selectedOutputId);
                    } catch (e) {
                        console.warn('[ParticipantVideo] Failed to set sinkId on audio element:', e);
                    }
                }
            }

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
    const isMobile = useIsMobile();

    const ConnectionIcon = useCallback(() => {
        const quality = connectionQuality?.toLowerCase();
        const iconProps = { className: "size-3" };
        if (quality === 'excellent') return <SignalHigh {...iconProps} className={cn(iconProps.className, "text-green-500")} />;
        if (quality === 'good') return <SignalMedium {...iconProps} className={cn(iconProps.className, "text-yellow-500")} />;
        if (quality === 'poor') return <SignalLow {...iconProps} className={cn(iconProps.className, "text-orange-500")} />;
        if (quality === 'lost') return <Signal {...iconProps} className={cn(iconProps.className, "text-red-500 animate-pulse")} />;
        return <SignalHigh {...iconProps} className={cn(iconProps.className, "opacity-50")} />;
    }, [connectionQuality]);

    return (
        <div className={`relative bg-gray-900 rounded-lg overflow-hidden shadow-md border ${isSpeaking ? 'border-green-500/50' : 'border-gray-800'} ${fitContainer ? 'w-full h-full' : 'aspect-video'} ${isMobile ? 'touch-manipulation' : ''}`}>
            {hasVideo ? (
                <motion.video
                    ref={videoRef}
                    drag={zoom > 1}
                    dragMomentum={false}
                    animate={{ 
                        scale: zoom,
                        x: zoom > 1 ? panOffset.x : 0,
                        y: zoom > 1 ? panOffset.y : 0
                    }}
                    onDragEnd={(_, info) => {
                        setPanOffset(prev => ({
                            x: prev.x + info.offset.x,
                            y: prev.y + info.offset.y
                        }));
                    }}
                    className={cn(
                        "w-full h-full transition-shadow duration-300",
                        !isScreenShare ? "object-cover" : "bg-black object-contain",
                        zoom > 1 ? "cursor-grab active:cursor-grabbing" : ""
                    )}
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

            {!isLocal && <audio ref={audioRef} autoPlay playsInline />}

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

            {isScreenShare && !compact && (
                <div className="absolute top-2 left-2 z-20 flex gap-2">
                    <Button 
                        variant="secondary" 
                        size="sm" 
                        className="h-7 px-2 bg-black/50 backdrop-blur-md text-[10px] border border-white/10"
                        onClick={(e: React.MouseEvent) => {
                            e.stopPropagation();
                            if (zoom === 1) {
                                setZoom(2.5);
                            } else {
                                handleZoomReset();
                            }
                        }}
                    >
                        {zoom === 1 ? 'ZOOM IN' : 'ZOOM OUT'}
                    </Button>
                    {zoom > 1 && (
                        <Button 
                            variant="secondary" 
                            size="sm" 
                            className="h-7 px-2 bg-black/50 backdrop-blur-md text-[10px] border border-white/10"
                            onClick={(e: React.MouseEvent) => {
                                e.stopPropagation();
                                handleZoomReset();
                            }}
                        >
                            CENTER
                        </Button>
                    )}
                </div>
            )}

            {!isScreenShare && (
                <div className={`absolute top-2 right-2 z-10 bg-black/40 backdrop-blur-sm rounded-full p-1 border border-white/10 ${compact ? 'scale-75 origin-top-right' : ''}`}>
                    <ConnectionIcon />
                </div>
            )}

            <div className={`absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/70 to-transparent text-white ${compact ? 'p-1.5 text-xs' : isMobile ? 'p-2 text-xs' : 'p-3 text-sm'}`}>
                <div className="flex items-center gap-1.5 truncate">
                    <span className="font-medium truncate">{label}</span>
                    {isLocal && <span className="opacity-75 shrink-0">(You)</span>}

                    {!isScreenShare && (
                        <div className="flex items-center gap-1 ml-auto shrink-0">
                            {!hasAudio ? (
                                <div className="bg-red-500/80 p-1 rounded-full text-white" title="Muted">
                                    <MicOff className={compact ? "size-2" : isMobile ? "size-2.5" : "size-3"} />
                                </div>
                            ) : isSpeaking ? (
                                <div className="bg-green-500/80 p-1 rounded-full text-white animate-pulse" title="Speaking">
                                    <Mic className={compact ? "size-2" : isMobile ? "size-2.5" : "size-3"} />
                                </div>
                            ) : null}
                        </div>
                    )}
                </div>
            </div>

        </div>
    );
}
