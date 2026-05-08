
import { Button } from '@/components/ui/button';
import {
    Mic,
    MicOff,
    Video,
    VideoOff,
    PhoneOff,
    MessageSquare,
    Share2,
    Disc,
    Loader2,
    MonitorUp,
    Smile,
    Hand,
    Minimize2,
    SwitchCamera,
    ChevronLeft,
    ChevronRight,
    Volume2,
    VolumeX,
    MoreVertical,
    Captions,
    CaptionsOff,
    Plus,
} from 'lucide-react';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
    Sheet,
    SheetContent,
    SheetHeader,
    SheetTitle,
    SheetTrigger,
} from "@/components/ui/sheet";
import { Room, RemoteParticipant, RoomEvent, Track } from 'livekit-client';
import { useState, useEffect } from 'react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { activityTracker } from '@/lib/activity-tracker';
import { ReactionBar } from './reaction-bar';
import { useIsMobile } from '@/hooks/use-mobile';
import { DeviceSelectorMenu } from './device-selector-menu';
import { useDeviceManager } from '@/hooks/use-device-manager';
import { useCall } from '@/context/CallContext';
import { apiUrl } from '@/lib/api';
import { playSound } from '@/lib/sounds';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';


interface CustomControlBarProps {
    room: Room | null;
    onLeave: () => void;
    onMinimize?: () => void;
    onToggleChat: () => void;
    isChatOpen: boolean;
    unreadChatCount?: number;
    onShare?: () => void;
    isRecording?: boolean;
    isRecordingStarting?: boolean;
    onToggleRecording?: () => Promise<void> | void;
    isRecordingLoading?: boolean;
    isOrganizer?: boolean;
    canRecord?: boolean;
    onDisconnect?: () => void;
    captionsEnabled?: boolean;
    onToggleCaptions?: () => void;
    onCreateTaskFromMeeting?: () => void;
    canCreateTaskFromMeeting?: boolean;
    createTaskFromMeetingDisabledHint?: string;
}

function Timer({ startTime, label, className }: { startTime: number | null, label?: string, className?: string }) {
    const [elapsed, setElapsed] = useState(0);

    useEffect(() => {
        if (!startTime) {
            setElapsed(0);
            return;
        }

        const interval = setInterval(() => {
            setElapsed(Math.floor((Date.now() - startTime) / 1000));
        }, 1000);

        return () => clearInterval(interval);
    }, [startTime]);

    if (!startTime) return null;

    const formatTime = (seconds: number) => {
        const h = Math.floor(seconds / 3600);
        const m = Math.floor((seconds % 3600) / 60);
        const s = seconds % 60;
        return [
            h > 0 ? h : null,
            m.toString().padStart(h > 0 ? 2 : 1, '0'),
            s.toString().padStart(2, '0')
        ].filter(Boolean).join(':');
    };

    return (
        <div className={cn("flex items-center gap-1.5 font-mono text-xs tabular-nums", className)}>
            {label && <span className="text-muted-foreground uppercase text-[10px] tracking-wider">{label}</span>}
            <span>{formatTime(elapsed)}</span>
        </div>
    );
}

export function CustomControlBar({
    room,
    onLeave,
    onMinimize,
    onToggleChat,
    isChatOpen,
    unreadChatCount = 0,
    onShare,
    isRecording,
    isRecordingStarting,
    onToggleRecording,
    isRecordingLoading,
    isOrganizer: _isOrganizer,
    canRecord,
    captionsEnabled = true,
    onToggleCaptions,
    onCreateTaskFromMeeting,
    canCreateTaskFromMeeting = false,
    createTaskFromMeetingDisabledHint = "Members only",
}: CustomControlBarProps) {
    const { 
        isMuted, 
        isVideoOff, 
        toggleMute: contextToggleMute, 
        toggleVideo: contextToggleVideo, 
        callIdUuid, 
        meetingCode,
        callStartTime
    } = useCall();
    
    // Track recording start time locally for UI timer
    const [recordingStartTime, setRecordingStartTime] = useState<number | null>(null);

    useEffect(() => {
        if (isRecording && !recordingStartTime) {
            setRecordingStartTime(Date.now());
        } else if (!isRecording) {
            setRecordingStartTime(null);
        }
    }, [isRecording, recordingStartTime]);
    
    const localParticipant = room?.localParticipant;
    const actualVideoOff = localParticipant ? !localParticipant.isCameraEnabled : isVideoOff;
    const [isSpeakerMuted, setIsSpeakerMuted] = useState(false);
    const [isScreenSharing, setIsScreenSharing] = useState(false);
    const [isReactionOpen, setIsReactionOpen] = useState(false);
    const [isHandRaised, setIsHandRaised] = useState(false);
    const [isCollapsed, setIsCollapsed] = useState(false);
    const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
    const [isToggling, setIsToggling] = useState({ mic: false, video: false, screen: false });
    const isMobile = useIsMobile();
    const [showStopRecordingDialog, setShowStopRecordingDialog] = useState(false);
    const [showStartRecordingDialog, setShowStartRecordingDialog] = useState(false);

    const {
        audioInputDevices,
        audioOutputDevices,
        videoInputDevices,
        selectedAudioInputId,
        selectedAudioOutputId,
        selectedVideoInputId,
        currentFacingMode,
        switchAudioInput,
        switchAudioOutput,
        switchVideoInput,
        switchCameraFacingMode,
        isLoading: isDevicesLoading,
        supportsSinkId,
    } = useDeviceManager({ room, autoSelectDefault: true });

    useEffect(() => {
        if (!localParticipant || !room) {
            setIsScreenSharing(false);
            setIsHandRaised(false);
            return;
        }

        const updateState = () => {
            setIsScreenSharing(prev => {
                const current = localParticipant.isScreenShareEnabled;
                return prev !== current ? current : prev;
            });

            try {
                const metadata = localParticipant.metadata ? JSON.parse(localParticipant.metadata) : {};
                const handRaised = !!metadata.handRaised;
                setIsHandRaised(prev => prev !== handRaised ? handRaised : prev);
            } catch {
                setIsHandRaised(false);
            }
        };

        updateState();

        const handleLocalTrackPublished = () => updateState();
        const handleLocalTrackUnpublished = () => updateState();

        room.on(RoomEvent.LocalTrackPublished, handleLocalTrackPublished);
        room.on(RoomEvent.LocalTrackUnpublished, handleLocalTrackUnpublished);

        if ('participantMetadataChanged' in localParticipant) {
            localParticipant.on('participantMetadataChanged' as any, updateState);
        }

        return () => {
            room.off(RoomEvent.LocalTrackPublished, handleLocalTrackPublished);
            room.off(RoomEvent.LocalTrackUnpublished, handleLocalTrackUnpublished);
            if ('participantMetadataChanged' in localParticipant) {
                localParticipant.off('participantMetadataChanged' as any, updateState);
            }
        };
    }, [localParticipant, room]);

    const isPermissionError = (err: unknown): boolean => {
        if (!(err instanceof Error)) return false;
        const errorName = err.name;
        const errorMessage = err.message.toLowerCase();
        return (
            errorName === 'NotAllowedError' ||
            errorName === 'PermissionDeniedError' ||
            errorMessage.includes('permission') ||
            errorMessage.includes('not allowed') ||
            errorMessage.includes('denied') ||
            errorMessage.includes('camera permission denied') ||
            errorMessage.includes('microphone permission denied')
        );
    };

    const checkDevicePermission = async (type: 'microphone' | 'camera'): Promise<boolean> => {
        try {
            if ('permissions' in navigator) {
                const permissionName = type === 'microphone' ? 'microphone' : 'camera';
                const permissionStatus = await navigator.permissions.query({ 
                    name: permissionName as PermissionName 
                });
                return permissionStatus.state !== 'denied';
            }
            return true;
        } catch {
            return true;
        }
    };

    const toggleMute = async () => {
        if (!localParticipant || isToggling.mic) return;
        
        setIsToggling(prev => ({ ...prev, mic: true }));

        try {
            await contextToggleMute();
            playSound('pop');
        } catch (err) {
            const isTryingToUnmute = !isMuted;
            
            if (isTryingToUnmute && isPermissionError(err)) {
                const hasPermission = await checkDevicePermission('microphone');
                if (!hasPermission) {
                    toast.error('Microphone permission denied. Please enable microphone access in your browser settings and refresh the page.');
                } else {
                    try {
                        toast.info('Please allow microphone access to unmute');
                        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                        stream.getTracks().forEach(track => track.stop());
                        await localParticipant.setMicrophoneEnabled(true);
                        toast.success('Microphone enabled');
                    } catch (permErr) {
                        console.error('Microphone permission denied:', permErr);
                        if (isPermissionError(permErr)) {
                            toast.error('Microphone permission denied. Please enable microphone access in your browser settings and refresh the page.');
                        } else {
                            toast.error('Failed to access microphone. Please check your device settings.');
                        }
                    }
                }
            } else if (isPermissionError(err)) {
                toast.error('Microphone permission denied. Please enable microphone access in your browser settings and refresh the page.');
            } else {
                console.error('Failed to toggle microphone:', err);
                toast.error('Failed to toggle microphone');
            }
        } finally {
            setIsToggling(prev => ({ ...prev, mic: false }));
        }
    };

    const toggleVideo = async () => {
        if (!localParticipant || isToggling.video) {
            return;
        }
        
        setIsToggling(prev => ({ ...prev, video: true }));

        try {
            await contextToggleVideo();
            playSound('pop');
            await new Promise(resolve => setTimeout(resolve, 150));
        } catch (err) {
            const currentVideoOff = !localParticipant.isCameraEnabled;
            const isTryingToEnable = currentVideoOff;
            
            if (isTryingToEnable && isPermissionError(err)) {
                const hasPermission = await checkDevicePermission('camera');
                if (!hasPermission) {
                    toast.error('Camera permission denied. Please enable camera access in your browser settings and refresh the page.');
                } else {
                    try {
                        toast.info('Please allow camera access to enable video');
                        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
                        stream.getTracks().forEach(track => track.stop());
                        await localParticipant.setCameraEnabled(true);
                        toast.success('Camera enabled');
                    } catch (permErr) {
                        console.error('[CustomControlBar] Camera permission denied:', permErr);
                        if (isPermissionError(permErr)) {
                            toast.error('Camera permission denied. Please enable camera access in your browser settings and refresh the page.');
                        } else {
                            toast.error('Failed to access camera. Please check your device settings.');
                        }
                    }
                }
            } else if (isPermissionError(err)) {
                toast.error('Camera permission denied. Please enable camera access in your browser settings and refresh the page.');
            } else {
                console.error('[CustomControlBar] Failed to toggle camera:', err);
                toast.error('Failed to toggle camera');
            }
        } finally {
            setIsToggling(prev => ({ ...prev, video: false }));
        }
    };

    const toggleCameraFacingMode = async () => {
        if (!localParticipant) return;
        try {
            const newMode = currentFacingMode === 'user' ? 'environment' : 'user';
            const cameraName = newMode === 'user' ? 'front' : 'back';
            toast.loading(`Switching to ${cameraName} camera...`, { id: 'camera-switch' });
            await switchCameraFacingMode(newMode);
            toast.success(`Switched to ${cameraName} camera`, { id: 'camera-switch' });
        } catch (err) {
            console.error('Failed to switch camera:', err);
            toast.error('Failed to switch camera', { id: 'camera-switch' });
        }
    };

    const toggleScreenShare = async () => {
        if (!localParticipant || isToggling.screen) return;

        setIsToggling(prev => ({ ...prev, screen: true }));

        try {
            const newState = !isScreenSharing;
            if (!newState) {
                await localParticipant.setScreenShareEnabled(false);
                playSound('share');
                return;
            }

            const isUserCancellationError = (err: unknown): boolean => {
                if (!(err instanceof Error)) return false;
                return (
                    err.name === 'AbortError' ||
                    err.name === 'NotAllowedError' ||
                    err.name === 'PermissionDeniedError'
                );
            };

            try {
                await localParticipant.setScreenShareEnabled(true, {
                    audio: true,
                    video: true,
                    systemAudio: 'include',
                });
                playSound('share');

                // Give LiveKit a brief moment to register the screen-share audio publication.
                await new Promise(resolve => setTimeout(resolve, 200));
                const hasScreenShareAudio = Boolean(
                    localParticipant.getTrackPublication(Track.Source.ScreenShareAudio)
                );

                if (hasScreenShareAudio) {
                    toast.success('Screen sharing started with system audio.');
                } else {
                    toast.warning('Screen sharing started. If prompted, check "Share system audio".');
                }
            } catch (startErr) {
                if (isUserCancellationError(startErr)) {
                    return;
                }

                console.warn('Failed to start screen share with audio; retrying video-only share:', startErr);
                try {
                    await localParticipant.setScreenShareEnabled(true, {
                        audio: false,
                        video: true,
                    });
                    playSound('share');
                    toast.warning('Screen sharing started without system audio.');
                } catch (fallbackErr) {
                    console.error('Failed to start screen share (including fallback):', fallbackErr);
                    toast.error('Failed to start screen share');
                }
            }
        } catch (err) {
            console.error('Failed to toggle screen share:', err);
            toast.error('Failed to toggle screen share');
        } finally {
            setIsToggling(prev => ({ ...prev, screen: false }));
        }
    };

    const toggleHandRaise = async () => {
        if (!localParticipant) return;

        try {
            const currentMetadata = localParticipant.metadata ? JSON.parse(localParticipant.metadata) : {};
            const newHandState = !isHandRaised;

            const newMetadata = {
                ...currentMetadata,
                handRaised: newHandState
            };

            await localParticipant.setMetadata(JSON.stringify(newMetadata));

            // Broadcast for immediate UI update
            const encoder = new TextEncoder();
            const payload = encoder.encode(JSON.stringify({
                type: 'hand_update',
                handRaised: newHandState,
                participantId: localParticipant.identity
            }));
            await localParticipant.publishData(payload, { reliable: true });

            // Log to backend for analytics
            if (meetingCode) {
                try {
                    await fetch(apiUrl(`/calls/${meetingCode}/hand-raise`), {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        credentials: 'include',
                        body: JSON.stringify({ raised: newHandState })
                    });
                } catch (apiErr) {
                    console.error('Failed to log hand raise to backend:', apiErr);
                }
            }

            setIsHandRaised(newHandState);
            if (newHandState) playSound('pop');
        } catch (err) {
            console.error('Failed to toggle hand raise:', err);
            toast.error('Failed to toggle hand raise');
        }
    };

    const handleReaction = async (emoji: string) => {
        if (!localParticipant) return;
        try {
            const encoder = new TextEncoder();
            const payload = encoder.encode(JSON.stringify({ type: 'reaction', emoji }));
            await localParticipant.publishData(payload, { reliable: true });

            // Emit local event for self-view
            if (room) {
                room.emit('dataReceived', payload, localParticipant as unknown as RemoteParticipant, undefined, undefined);
            }

            // Log to backend for analytics
            if (meetingCode) {
                try {
                    await fetch(apiUrl(`/calls/${meetingCode}/emoji-reaction`), {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        credentials: 'include',
                        body: JSON.stringify({ emoji })
                    });
                } catch (apiErr) {
                    console.error('Failed to log emoji reaction to backend:', apiErr);
                }
            }
        } catch (err) {
            console.error('Failed to send reaction:', err);
        }
    };

    const handleRecordingClick = () => {
        if (!onToggleRecording) return;

        if (isRecording) {
            setShowStopRecordingDialog(true);
        } else {
            setShowStartRecordingDialog(true);
        }
    };

    const handleConfirmStartRecording = async () => {
        setShowStartRecordingDialog(false);
        if (onToggleRecording) {
            await onToggleRecording();
        }
    };

    const handleConfirmStopRecording = async () => {
        setShowStopRecordingDialog(false);
        if (onToggleRecording) {
            await onToggleRecording();
        }
    };

    const handleDeviceSelect = async (kind: 'audioinput' | 'audiooutput' | 'videoinput', deviceId: string) => {
        if (kind === 'audioinput' && deviceId === selectedAudioInputId) return;
        if (kind === 'audiooutput' && deviceId === selectedAudioOutputId) return;
        if (kind === 'videoinput' && deviceId === selectedVideoInputId) return;

        try {
            let action = '';
            let deviceName = '';
            let oldDeviceId = '';
            let oldDeviceName = '';
            let deviceType = '';

            if (kind === 'audioinput') {
                action = 'Switching microphone';
                deviceName = audioInputDevices.find(d => d.deviceId === deviceId)?.label || 'microphone';
                oldDeviceId = selectedAudioInputId || '';
                oldDeviceName = audioInputDevices.find(d => d.deviceId === selectedAudioInputId)?.label || 'previous microphone';
                deviceType = 'microphone';
                await switchAudioInput(deviceId);
            } else if (kind === 'audiooutput') {
                action = 'Switching speaker';
                deviceName = audioOutputDevices.find(d => d.deviceId === deviceId)?.label || 'speaker';
                oldDeviceId = selectedAudioOutputId || '';
                oldDeviceName = audioOutputDevices.find(d => d.deviceId === selectedAudioOutputId)?.label || 'previous speaker';
                deviceType = 'speaker';
                await switchAudioOutput(deviceId);
            } else if (kind === 'videoinput') {
                action = 'Switching camera';
                deviceName = videoInputDevices.find(d => d.deviceId === deviceId)?.label || 'camera';
                oldDeviceId = selectedVideoInputId || '';
                oldDeviceName = videoInputDevices.find(d => d.deviceId === selectedVideoInputId)?.label || 'previous camera';
                deviceType = 'camera';
                await switchVideoInput(deviceId);
            }

            toast.success(`${action} to ${deviceName}`);

            // Log device switch to backend for activity tracking
            if (callIdUuid && oldDeviceId && oldDeviceId !== deviceId) {
                await activityTracker.logActivity(callIdUuid, {
                    activityType: 'device_switch',
                    deviceType,
                    fromDevice: {
                        id: oldDeviceId,
                        name: oldDeviceName,
                    },
                    toDevice: {
                        id: deviceId,
                        name: deviceName,
                    },
                });
            }
        } catch (err) {
            console.error(`Failed to switch ${kind}:`, err);
            toast.error(`Failed to switch device`);
        }
    }

    const showCreateTaskAction = Boolean(onCreateTaskFromMeeting);
    const createTaskActionEnabled = showCreateTaskAction && canCreateTaskFromMeeting;
    const createTaskActionTitle = createTaskActionEnabled
        ? "Create task from meeting"
        : createTaskFromMeetingDisabledHint;

    if (isMobile) {
        return (
            <>
                <ReactionBar
                    isOpen={isReactionOpen}
                    onClose={() => setIsReactionOpen(false)}
                    onReact={handleReaction}
                />

                <div className="relative flex items-center justify-center gap-2 p-3 pb-safe bg-background/95 backdrop-blur-md border-t border-border shadow-lg">
                    <div className="flex items-center gap-0 bg-muted/50 rounded-full p-0.5">
                        <Button
                            onClick={toggleMute}
                            variant={isMuted ? "destructive" : "ghost"}
                            size="icon"
                            className={cn("rounded-full size-12 hover:bg-muted", isMuted && "hover:bg-destructive/90")}
                            title={isMuted ? "Unmute" : "Mute"}
                        >
                            {isMuted ? <MicOff className="size-5" /> : <Mic className="size-5" />}
                        </Button>
                        <DeviceSelectorMenu
                            kind="audioinput"
                            devices={audioInputDevices}
                            selectedDeviceId={selectedAudioInputId}
                            onSelect={(id) => handleDeviceSelect('audioinput', id)}
                            isLoading={isDevicesLoading}
                        />
                    </div>

                    <div className="flex items-center gap-0 bg-muted/50 rounded-full p-0.5">
                        <Button
                            onClick={toggleVideo}
                            variant={actualVideoOff ? "destructive" : "ghost"}
                            size="icon"
                            className={cn("rounded-full size-12 hover:bg-muted", actualVideoOff && "hover:bg-destructive/90")}
                            title={!actualVideoOff ? "Turn off camera" : "Turn on camera"}
                        >
                            {!actualVideoOff ? <Video className="size-5" /> : <VideoOff className="size-5" />}
                        </Button>
                        <DeviceSelectorMenu
                            kind="videoinput"
                            devices={videoInputDevices}
                            selectedDeviceId={selectedVideoInputId}
                            onSelect={(id) => handleDeviceSelect('videoinput', id)}
                            isLoading={isDevicesLoading}
                        />
                    </div>

                    <Sheet open={isMobileMenuOpen} onOpenChange={setIsMobileMenuOpen}>
                        <SheetTrigger asChild>
                            <Button
                                variant="ghost"
                                size="icon"
                                className="rounded-full size-12 hover:bg-muted relative"
                                title="More options"
                            >
                                <MoreVertical className="size-5" />
                                {(unreadChatCount > 0 || isHandRaised || isRecording) && (
                                    <span className="absolute top-1 right-1 flex h-2 w-2 rounded-full bg-destructive" />
                                )}
                            </Button>
                        </SheetTrigger>
                        <SheetContent side="bottom" className="h-auto">
                            <SheetHeader>
                                <SheetTitle>Call Controls</SheetTitle>
                            </SheetHeader>
                            <div className="grid grid-cols-4 gap-4 py-6">
                                <Button
                                    onClick={() => {
                                        toggleCameraFacingMode();
                                        setIsMobileMenuOpen(false);
                                    }}
                                    variant="ghost"
                                    className="flex flex-col h-auto py-4 gap-2"
                                >
                                    <SwitchCamera className="size-6" />
                                    <span className="text-xs">Flip</span>
                                </Button>

                                <Button
                                    onClick={() => {
                                        toggleScreenShare();
                                        setIsMobileMenuOpen(false);
                                    }}
                                    variant={isScreenSharing ? "secondary" : "ghost"}
                                    className={cn(
                                        "flex flex-col h-auto py-4 gap-2",
                                        isScreenSharing && "bg-green-500/10 text-green-500"
                                    )}
                                >
                                    <MonitorUp className="size-6" />
                                    <span className="text-xs">Share</span>
                                </Button>

                                <Button
                                    onClick={() => {
                                        toggleHandRaise();
                                        setIsMobileMenuOpen(false);
                                    }}
                                    variant={isHandRaised ? "secondary" : "ghost"}
                                    className={cn(
                                        "flex flex-col h-auto py-4 gap-2",
                                        isHandRaised && "bg-yellow-500/10 text-yellow-500"
                                    )}
                                >
                                    <Hand className="size-6" />
                                    <span className="text-xs">{isHandRaised ? "Lower" : "Raise"}</span>
                                </Button>

                                <Button
                                    onClick={() => {
                                        setIsReactionOpen(!isReactionOpen);
                                        setIsMobileMenuOpen(false);
                                    }}
                                    variant={isReactionOpen ? "secondary" : "ghost"}
                                    className={cn(
                                        "flex flex-col h-auto py-4 gap-2",
                                        isReactionOpen && "bg-primary/10 text-primary"
                                    )}
                                >
                                    <Smile className="size-6" />
                                    <span className="text-xs">React</span>
                                </Button>

                                {canRecord && onToggleRecording && (
                                    <Button
                                        onClick={() => {
                                            handleRecordingClick();
                                            setIsMobileMenuOpen(false);
                                        }}
                                        disabled={isRecordingLoading || isRecordingStarting}
                                        variant={isRecording ? "destructive" : "ghost"}
                                        className={cn(
                                            "flex flex-col h-auto py-4 gap-2",
                                            isRecording && "ring-2 ring-red-500/50",
                                            isRecordingStarting && "ring-2 ring-yellow-500/50"
                                        )}
                                        title={
                                            isRecordingStarting 
                                                ? "Recording is starting... please wait" 
                                                : isRecording 
                                                    ? "Stop Recording" 
                                                    : "Start Recording"
                                        }
                                    >
                                        {isRecordingLoading || isRecordingStarting ? (
                                            <Loader2 className="size-6 animate-spin" />
                                        ) : (
                                            <Disc className={cn(
                                                "size-6",
                                                isRecording && "fill-current animate-pulse text-red-500"
                                            )} />
                                        )}
                                        <span className="text-xs">
                                            {isRecordingStarting 
                                                ? "Starting..." 
                                                : isRecording 
                                                    ? "Stop" 
                                                    : "Record"}
                                        </span>
                                    </Button>
                                )}

                                {onShare && (
                                    <Button
                                        onClick={() => {
                                            onShare();
                                            setIsMobileMenuOpen(false);
                                        }}
                                        variant="ghost"
                                        className="flex flex-col h-auto py-4 gap-2"
                                    >
                                        <Share2 className="size-6" />
                                        <span className="text-xs">Share</span>
                                    </Button>
                                )}

                                {onToggleCaptions && (
                                    <Button
                                        onClick={() => {
                                            onToggleCaptions();
                                            setIsMobileMenuOpen(false);
                                        }}
                                        variant={captionsEnabled ? "secondary" : "ghost"}
                                        className={cn(
                                            "flex flex-col h-auto py-4 gap-2",
                                            captionsEnabled && "bg-primary/10 text-primary"
                                        )}
                                    >
                                        {captionsEnabled ? <Captions className="size-6" /> : <CaptionsOff className="size-6" />}
                                        <span className="text-xs">Captions</span>
                                    </Button>
                                )}

                                {showCreateTaskAction && (
                                    createTaskActionEnabled ? (
                                        <Button
                                            onClick={() => {
                                                onCreateTaskFromMeeting?.();
                                                setIsMobileMenuOpen(false);
                                            }}
                                            variant="ghost"
                                            className="flex flex-col h-auto py-4 gap-2"
                                            title={createTaskActionTitle}
                                        >
                                            <Plus className="size-6" />
                                            <span className="text-xs">Task</span>
                                        </Button>
                                    ) : (
                                        <Tooltip>
                                            <TooltipTrigger asChild>
                                                <span className="inline-flex">
                                                    <Button
                                                        disabled
                                                        variant="ghost"
                                                        className="flex flex-col h-auto py-4 gap-2"
                                                        title={createTaskActionTitle}
                                                    >
                                                        <Plus className="size-6" />
                                                        <span className="text-xs">Task</span>
                                                    </Button>
                                                </span>
                                            </TooltipTrigger>
                                            <TooltipContent side="top">
                                                {createTaskFromMeetingDisabledHint}
                                            </TooltipContent>
                                        </Tooltip>
                                    )
                                )}

                                <Button
                                    onClick={() => {
                                        onToggleChat();
                                        setIsMobileMenuOpen(false);
                                    }}
                                    variant={isChatOpen ? "secondary" : "ghost"}
                                    className={cn(
                                        "flex flex-col h-auto py-4 gap-2 relative",
                                        isChatOpen && "bg-primary/10 text-primary"
                                    )}
                                >
                                    <MessageSquare className="size-6" />
                                    <span className="text-xs">Chat</span>
                                    {unreadChatCount > 0 && !isChatOpen && (
                                        <span className="absolute top-2 right-2 flex h-5 w-5 items-center justify-center rounded-full bg-destructive text-[10px] font-bold text-destructive-foreground">
                                            {unreadChatCount > 9 ? '9+' : unreadChatCount}
                                        </span>
                                    )}
                                </Button>

                                {onMinimize && (
                                    <Button
                                        onClick={() => {
                                            onMinimize();
                                            setIsMobileMenuOpen(false);
                                        }}
                                        variant="ghost"
                                        className="flex flex-col h-auto py-4 gap-2"
                                    >
                                        <Minimize2 className="size-6" />
                                        <span className="text-xs">Minimize</span>
                                    </Button>
                                )}
                            </div>
                        </SheetContent>
                    </Sheet>

                    <Button
                        onClick={onLeave}
                        variant="destructive"
                        size="icon"
                        className="rounded-full size-12"
                        title="Leave call"
                    >
                        <PhoneOff className="size-5" />
                    </Button>
                </div>

                <AlertDialog open={showStartRecordingDialog} onOpenChange={setShowStartRecordingDialog}>
                    <AlertDialogContent mobileAsSheet={true}>
                        <AlertDialogHeader>
                            <AlertDialogTitle>Start Recording?</AlertDialogTitle>
                            <AlertDialogDescription>
                                This will start recording the meeting. All participants will be notified that recording is in progress.
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogAction onClick={handleConfirmStartRecording}>
                                Start Recording
                            </AlertDialogAction>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>

                <AlertDialog open={showStopRecordingDialog} onOpenChange={setShowStopRecordingDialog}>
                    <AlertDialogContent mobileAsSheet={true}>
                        <AlertDialogHeader>
                            <AlertDialogTitle>Stop Recording?</AlertDialogTitle>
                            <AlertDialogDescription>
                                This will stop the recording. The meeting will continue for everyone.
                                Are you sure you want to proceed?
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogAction 
                                onClick={handleConfirmStopRecording} 
                                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                            >
                                Stop Recording
                            </AlertDialogAction>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
            </>
        );
    }

    return (
        <>
            <div className={cn(
                "relative flex items-center justify-center gap-2 p-2 bg-background/90 backdrop-blur-md border border-border/50 rounded-full shadow-lg transition-all hover:bg-background/95",
                isCollapsed ? "w-auto" : "w-auto"
            )}>
                <Button
                    onClick={() => setIsCollapsed(!isCollapsed)}
                    variant="ghost"
                    size="icon"
                    className="rounded-full size-10 hover:bg-muted"
                    title={isCollapsed ? "Expand controls" : "Collapse controls"}
                >
                    {isCollapsed ? <ChevronRight className="size-5" /> : <ChevronLeft className="size-5" />}
                </Button>

                {!isCollapsed && (
                    <div className="flex items-center gap-4 px-2">
                        <Timer startTime={callStartTime} className="text-muted-foreground" />
                        {isRecording && (
                            <div className="flex items-center gap-2 px-2 py-0.5 bg-red-500/10 rounded-full border border-red-500/20">
                                <div className="size-1.5 rounded-full bg-red-500 animate-pulse" />
                                <Timer startTime={recordingStartTime} className="text-red-500 text-[10px]" />
                            </div>
                        )}
                    </div>
                )}

                {!isCollapsed && (
                    <>
                        <ReactionBar
                            isOpen={isReactionOpen}
                            onClose={() => setIsReactionOpen(false)}
                            onReact={handleReaction}
                        />

                        <div className="w-px h-8 bg-border mx-1" />

                        <div className="flex items-center gap-0 bg-muted/50 rounded-full p-0.5">
                            <Button
                                onClick={toggleMute}
                                variant={isMuted ? "destructive" : "ghost"}
                                size="icon"
                                className={cn("rounded-full size-10 hover:bg-muted", isMuted && "hover:bg-destructive/90")}
                                title={isMuted ? "Unmute" : "Mute"}
                            >
                                {isMuted ? <MicOff className="size-5" /> : <Mic className="size-5" />}
                            </Button>
                            <DeviceSelectorMenu
                                kind="audioinput"
                                devices={audioInputDevices}
                                selectedDeviceId={selectedAudioInputId}
                                onSelect={(id) => handleDeviceSelect('audioinput', id)}
                                isLoading={isDevicesLoading}
                            />
                        </div>

                        {supportsSinkId && (
                            <div className="flex items-center gap-0 bg-muted/50 rounded-full p-0.5">
                                <Button
                                    onClick={async () => {
                                        const newMuted = !isSpeakerMuted;
                                        setIsSpeakerMuted(newMuted);
                                        document.querySelectorAll('audio').forEach(el => el.muted = newMuted);
                                        
                                        // Track speaker mute/unmute activity
                                        if (callIdUuid) {
                                            const deviceId = selectedAudioOutputId || 'default';
                                            const deviceName = audioOutputDevices.find(d => d.deviceId === deviceId)?.label || 'Speaker';
                                            
                                            await activityTracker.logActivity(callIdUuid, {
                                                activityType: 'speaker_toggle',
                                                action: newMuted ? 'mute' : 'unmute',
                                                deviceId,
                                                deviceName,
                                            });
                                        }
                                    }}
                                    variant={isSpeakerMuted ? "destructive" : "ghost"}
                                    size="icon"
                                    className={cn("rounded-full size-10 hover:bg-muted", isSpeakerMuted && "hover:bg-destructive/90")}
                                    title={isSpeakerMuted ? "Unmute Speaker" : "Mute Speaker"}
                                >
                                    {isSpeakerMuted ? <VolumeX className="size-5" /> : <Volume2 className="size-5" />}
                                </Button>
                                <DeviceSelectorMenu
                                    kind="audiooutput"
                                    devices={audioOutputDevices}
                                    selectedDeviceId={selectedAudioOutputId}
                                    onSelect={(id) => handleDeviceSelect('audiooutput', id)}
                                    isLoading={isDevicesLoading}
                                />
                            </div>
                        )}


                        <div className="flex items-center gap-0 bg-muted/50 rounded-full p-0.5">
                            <Button
                                onClick={toggleVideo}
                            variant={actualVideoOff ? "destructive" : "ghost"}
                            size="icon"
                            className={cn("rounded-full size-10 hover:bg-muted", actualVideoOff && "hover:bg-destructive/90")}
                            title={!actualVideoOff ? "Turn off camera" : "Turn on camera"}
                        >
                            {!actualVideoOff ? <Video className="size-5" /> : <VideoOff className="size-5" />}
                            </Button>
                            <DeviceSelectorMenu
                                kind="videoinput"
                                devices={videoInputDevices}
                                selectedDeviceId={selectedVideoInputId}
                                onSelect={(id) => handleDeviceSelect('videoinput', id)}
                                isLoading={isDevicesLoading}
                            />
                        </div>


                        {isMobile && (
                            <Button
                                onClick={() => toggleCameraFacingMode()}
                                variant="ghost"
                                size="icon"
                                className="rounded-full size-10 hover:bg-muted"
                                title="Switch Camera"
                            >
                                <SwitchCamera className="size-5" />
                            </Button>
                        )}

                        <Button
                            onClick={toggleScreenShare}
                            variant={isScreenSharing ? "secondary" : "ghost"}
                            size="icon"
                            className={cn(
                                "rounded-full size-10 hover:bg-muted",
                                isScreenSharing && "bg-green-500/10 text-green-500 hover:bg-green-500/20"
                            )}
                            title={isScreenSharing ? "Stop sharing" : "Share screen"}
                        >
                            <MonitorUp className="size-5" />
                        </Button>

                        {/* Deprecate old Device Settings modal button */}
                        {/* <DeviceSettings room={room} /> */}

                        <Button
                            onClick={toggleHandRaise}
                            variant={isHandRaised ? "secondary" : "ghost"}
                            size="icon"
                            className={cn(
                                "rounded-full size-10 hover:bg-muted",
                                isHandRaised && "bg-yellow-500/10 text-yellow-500 hover:bg-yellow-500/20"
                            )}
                            title={isHandRaised ? "Lower hand" : "Raise hand"}
                        >
                            <Hand className="size-5" />
                        </Button>

                        <Button
                            onClick={() => setIsReactionOpen(!isReactionOpen)}
                            variant={isReactionOpen ? "secondary" : "ghost"}
                            size="icon"
                            className={cn(
                                "rounded-full size-10 hover:bg-muted",
                                isReactionOpen && "bg-primary/10 text-primary"
                            )}
                            title="Reactions"
                        >
                            <Smile className="size-5" />
                        </Button>

                        {canRecord && onToggleRecording && (
                            <Button
                                onClick={handleRecordingClick}
                                disabled={isRecordingLoading || isRecordingStarting}
                                variant={isRecording ? "destructive" : "secondary"}
                                size="icon"
                                className={cn(
                                    "rounded-full size-12 transition-all duration-300",
                                    isRecording && "ring-2 ring-red-500/50 ring-offset-2 ring-offset-background",
                                    isRecordingStarting && "ring-2 ring-yellow-500/50 ring-offset-2 ring-offset-background",
                                    !isRecording && !isRecordingStarting && "hover:bg-destructive/10 hover:text-destructive"
                                )}
                                title={
                                    isRecordingStarting 
                                        ? "Recording is starting... please wait" 
                                        : isRecording 
                                            ? "Stop Recording" 
                                            : "Start Recording"
                                }
                            >
                                {isRecordingLoading || isRecordingStarting ? (
                                    <Loader2 className="size-6 animate-spin" />
                                ) : (
                                    <Disc className={cn(
                                        "size-6 transition-all",
                                        isRecording && "fill-current animate-pulse bg-red-800 rounded-full"
                                    )} />
                                )}
                            </Button>
                        )}

                        {onShare && (
                            <Button
                                onClick={onShare}
                                variant="ghost"
                                size="icon"
                                className="rounded-full size-10 hover:bg-muted"
                                title="Share"
                            >
                                <Share2 className="size-5" />
                            </Button>
                        )}

                        {onToggleCaptions && (
                            <Button
                                onClick={onToggleCaptions}
                                variant={captionsEnabled ? "secondary" : "ghost"}
                                size="icon"
                                className={cn(
                                    "rounded-full size-10 hover:bg-muted",
                                    captionsEnabled && "bg-primary/10 text-primary hover:bg-primary/20"
                                )}
                                title={captionsEnabled ? "Turn off captions" : "Turn on captions"}
                            >
                                {captionsEnabled ? <Captions className="size-5" /> : <CaptionsOff className="size-5" />}
                            </Button>
                        )}

                        {showCreateTaskAction && (
                            createTaskActionEnabled ? (
                                <Button
                                    onClick={onCreateTaskFromMeeting}
                                    variant="ghost"
                                    size="icon"
                                    className="rounded-full size-10 hover:bg-muted"
                                    title={createTaskActionTitle}
                                >
                                    <Plus className="size-5" />
                                </Button>
                            ) : (
                                <Tooltip>
                                    <TooltipTrigger asChild>
                                        <span className="inline-flex">
                                            <Button
                                                disabled
                                                variant="ghost"
                                                size="icon"
                                                className="rounded-full size-10"
                                                title={createTaskActionTitle}
                                            >
                                                <Plus className="size-5" />
                                            </Button>
                                        </span>
                                    </TooltipTrigger>
                                    <TooltipContent side="top">
                                        {createTaskFromMeetingDisabledHint}
                                    </TooltipContent>
                                </Tooltip>
                            )
                        )}

                        <Button
                            onClick={onToggleChat}
                            variant="ghost"
                            size="icon"
                            className={cn(
                                "rounded-full size-10 hover:bg-muted transition-colors relative",
                                isChatOpen && "bg-primary text-primary-foreground hover:bg-primary/90"
                            )}
                            title="Chat"
                        >
                            <MessageSquare className="size-5" />
                            {unreadChatCount > 0 && !isChatOpen && (
                                <span className="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-destructive text-[10px] font-bold text-destructive-foreground">
                                    {unreadChatCount > 9 ? '9+' : unreadChatCount}
                                </span>
                            )}
                        </Button>

                        <div className="w-px h-8 bg-border mx-1" />

                        {onMinimize && (
                            <Button
                                onClick={onMinimize}
                                variant="ghost"
                                size="icon"
                                className="rounded-full size-10 hover:bg-muted"
                                title="Minimize call"
                            >
                                <Minimize2 className="size-5" />
                            </Button>
                        )}

                        <Button
                            onClick={onLeave}
                            variant="destructive"
                            size="icon"
                            className="rounded-full size-10"
                            title="Leave call"
                        >
                            <PhoneOff className="size-5" />
                        </Button>
                    </>
                )}
            </div>

            <AlertDialog open={showStartRecordingDialog} onOpenChange={setShowStartRecordingDialog}>
                <AlertDialogContent mobileAsSheet={false}>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Start Recording?</AlertDialogTitle>
                        <AlertDialogDescription>
                            This will start recording the meeting. All participants will be notified that recording is in progress.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={handleConfirmStartRecording}>
                            Start Recording
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            <AlertDialog open={showStopRecordingDialog} onOpenChange={setShowStopRecordingDialog}>
                <AlertDialogContent mobileAsSheet={false}>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Stop Recording?</AlertDialogTitle>
                        <AlertDialogDescription>
                            This will stop the recording. The meeting will continue for everyone.
                            Are you sure you want to proceed?
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={handleConfirmStopRecording} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                            Stop Recording
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
