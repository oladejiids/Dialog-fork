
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
import { Room, ParticipantEvent, Track, RemoteParticipant } from 'livekit-client';
import { useState, useEffect } from 'react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { ReactionBar } from './reaction-bar';
import { useIsMobile } from '@/hooks/use-mobile';

interface CustomControlBarProps {
    room: Room | null;
    onLeave: () => void;
    onMinimize?: () => void;
    onToggleChat: () => void;
    isChatOpen: boolean;
    unreadChatCount?: number;
    onShare?: () => void;
    isRecording?: boolean;
    onToggleRecording?: () => Promise<void> | void;
    isRecordingLoading?: boolean;
    isOrganizer?: boolean;
    canRecord?: boolean;
    onDisconnect?: () => void;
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
    onToggleRecording,
    isRecordingLoading,
    isOrganizer: _isOrganizer,
    canRecord,
    onDisconnect
}: CustomControlBarProps) {
    const [isMuted, setIsMuted] = useState(false);
    const [isVideoEnabled, setIsVideoEnabled] = useState(true);
    const [isScreenSharing, setIsScreenSharing] = useState(false);
    const [isReactionOpen, setIsReactionOpen] = useState(false);
    const [isHandRaised, setIsHandRaised] = useState(false);
    const [isCollapsed, setIsCollapsed] = useState(false);
    const isMobile = useIsMobile();
    const localParticipant = room?.localParticipant;
    const [showStopRecordingDialog, setShowStopRecordingDialog] = useState(false);
    const [showStartRecordingDialog, setShowStartRecordingDialog] = useState(false);

    useEffect(() => {
        if (!localParticipant) return;

        const updateState = () => {
            setIsMuted(!localParticipant.isMicrophoneEnabled);
            setIsVideoEnabled(localParticipant.isCameraEnabled);
            setIsScreenSharing(localParticipant.isScreenShareEnabled);

            try {
                const metadata = localParticipant.metadata ? JSON.parse(localParticipant.metadata) : {};
                setIsHandRaised(!!metadata.handRaised);
            } catch {
                setIsHandRaised(false);
            }
        };

        updateState();

        localParticipant.on(ParticipantEvent.TrackMuted, updateState);
        localParticipant.on(ParticipantEvent.TrackUnmuted, updateState);
        localParticipant.on(ParticipantEvent.LocalTrackPublished, updateState);
        localParticipant.on(ParticipantEvent.LocalTrackUnpublished, updateState);
        localParticipant.on('participantMetadataChanged', updateState);

        return () => {
            localParticipant.off(ParticipantEvent.TrackMuted, updateState);
            localParticipant.off(ParticipantEvent.TrackUnmuted, updateState);
            localParticipant.off(ParticipantEvent.LocalTrackPublished, updateState);
            localParticipant.off(ParticipantEvent.LocalTrackUnpublished, updateState);
            localParticipant.off('participantMetadataChanged', updateState);
        };
    }, [localParticipant]);

    const toggleMute = async () => {
        if (!localParticipant) return;
        const newMutedState = !isMuted;

        try {
            await localParticipant.setMicrophoneEnabled(!newMutedState);
            setIsMuted(newMutedState);
        } catch (err) {
            // Handle permission errors
            if (!newMutedState && err instanceof Error &&
                (err.name === 'NotAllowedError' || err.message.includes('permission'))) {
                try {
                    toast.info('Please allow microphone access to unmute');
                    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                    stream.getTracks().forEach(track => track.stop());
                    await localParticipant.setMicrophoneEnabled(true);
                    setIsMuted(false);
                    toast.success('Microphone enabled');
                } catch (permErr) {
                    console.error('Microphone permission denied:', permErr);
                    toast.error('Microphone access denied. Please enable it in your browser settings.');
                }
            } else {
                console.error('Failed to toggle microphone:', err);
                toast.error('Failed to toggle microphone');
            }
        }
    };

    const toggleVideo = async () => {
        if (!localParticipant) return;
        const newVideoState = !isVideoEnabled;

        try {
            await localParticipant.setCameraEnabled(newVideoState);
            setIsVideoEnabled(newVideoState);
        } catch (err) {
            // Handle permission errors
            if (newVideoState && err instanceof Error &&
                (err.name === 'NotAllowedError' || err.message.includes('permission'))) {
                try {
                    toast.info('Please allow camera access to enable video');
                    const stream = await navigator.mediaDevices.getUserMedia({ video: true });
                    stream.getTracks().forEach(track => track.stop());
                    await localParticipant.setCameraEnabled(true);
                    setIsVideoEnabled(true);
                    toast.success('Camera enabled');
                } catch (permErr) {
                    console.error('Camera permission denied:', permErr);
                    toast.error('Camera access denied. Please enable it in your browser settings.');
                }
            } else {
                console.error('Failed to toggle camera:', err);
                toast.error('Failed to toggle camera');
            }
        }
    };

    const toggleCameraFacingMode = async () => {
        if (!localParticipant) return;

        const videoTrack = localParticipant.getTrackPublication(
            Track.Source.Camera
        )?.videoTrack;

        if (!videoTrack) return;

        try {
            // Get current settings to determine current facing mode
            const currentSettings = videoTrack.mediaStreamTrack.getSettings();
            // Default to 'user' if not known, toggle to 'environment'
            const newMode = currentSettings.facingMode === 'environment' ? 'user' : 'environment';

            // Cast to access restart if protected/missing in types
            await (videoTrack as unknown as { restart: (options: { facingMode: string }) => Promise<void> }).restart({
                facingMode: newMode
            });
            toast.success(`Switched to ${newMode === 'user' ? 'front' : 'back'} camera`);
        } catch (err) {
            console.error('Failed to switch camera:', err);
            toast.error('Failed to switch camera');
        }
    };


    const toggleScreenShare = async () => {
        if (!localParticipant) return;

        try {
            const newState = !isScreenSharing;
            await localParticipant.setScreenShareEnabled(newState);
            setIsScreenSharing(newState);
        } catch (err) {
            console.error('Failed to toggle screen share:', err);
            toast.error('Failed to toggle screen share');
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

            setIsHandRaised(newHandState);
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
            // Since stopping recording ends the meeting, we bypass the "End Call?" dialog
            // by using onDisconnect if available, otherwise fallback (which might show dialog)
            if (onDisconnect) {
                onDisconnect();
            } else {
                onLeave();
            }
        }
    };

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
                    <>
                        <ReactionBar
                            isOpen={isReactionOpen}
                            onClose={() => setIsReactionOpen(false)}
                            onReact={handleReaction}
                        />

                        <div className="w-px h-8 bg-border mx-1" />

                        <Button
                            onClick={toggleMute}
                            variant={isMuted ? "destructive" : "ghost"}
                            size="icon"
                            className="rounded-full size-10 hover:bg-muted"
                            title={isMuted ? "Unmute" : "Mute"}
                        >
                            {isMuted ? <MicOff className="size-5" /> : <Mic className="size-5" />}
                        </Button>

                        <Button
                            onClick={toggleVideo}
                            variant={!isVideoEnabled ? "destructive" : "ghost"}
                            size="icon"
                            className="rounded-full size-10 hover:bg-muted"
                            title={isVideoEnabled ? "Turn off camera" : "Turn on camera"}
                        >
                            {isVideoEnabled ? <Video className="size-5" /> : <VideoOff className="size-5" />}
                        </Button>

                        {isMobile && (
                            <Button
                                onClick={toggleCameraFacingMode}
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
                                disabled={isRecordingLoading}
                                variant={isRecording ? "destructive" : "secondary"}
                                size="icon"
                                className={cn(
                                    "rounded-full size-12 transition-all duration-300",
                                    isRecording && "ring-2 ring-red-500/50 ring-offset-2 ring-offset-background",
                                    !isRecording && "hover:bg-destructive/10 hover:text-destructive"
                                )}
                                title={isRecording ? "Stop Recording & End Meeting" : "Start Recording"}
                            >
                                {isRecordingLoading ? (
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
                <AlertDialogContent>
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
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Stop Recording & End Meeting?</AlertDialogTitle>
                        <AlertDialogDescription>
                            This will stop the recording and <strong>end the meeting for everyone</strong>.
                            Are you sure you want to proceed?
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={handleConfirmStopRecording} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                            Stop & End Meeting
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
