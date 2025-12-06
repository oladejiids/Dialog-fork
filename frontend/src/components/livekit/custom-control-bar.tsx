
import { Button } from '@/components/ui/button';
import {
    Mic,
    MicOff,
    Video,
    VideoOff,
    PhoneOff,
    MessageSquare,
    Share2
} from 'lucide-react';
import { Room } from 'livekit-client';
import { useState, useEffect } from 'react';
import { toast } from 'sonner';

interface CustomControlBarProps {
    room: Room | null;
    onLeave: () => void;
    onToggleChat: () => void;
    isChatOpen: boolean;
    onShare?: () => void;
}

export function CustomControlBar({
    room,
    onLeave,
    onToggleChat,
    isChatOpen,
    onShare
}: CustomControlBarProps) {
    const [isMuted, setIsMuted] = useState(false);
    const [isVideoEnabled, setIsVideoEnabled] = useState(true);
    const localParticipant = room?.localParticipant;

    useEffect(() => {
        if (!localParticipant) return;

        const updateState = () => {
            setIsMuted(!localParticipant.isMicrophoneEnabled);
            setIsVideoEnabled(localParticipant.isCameraEnabled);
        };

        updateState();

        localParticipant.on('trackMuted', updateState);
        localParticipant.on('trackUnmuted', updateState);
        localParticipant.on('localTrackPublished', updateState);
        localParticipant.on('localTrackUnpublished', updateState);

        return () => {
            localParticipant.off('trackMuted', updateState);
            localParticipant.off('trackUnmuted', updateState);
            localParticipant.off('localTrackPublished', updateState);
            localParticipant.off('localTrackUnpublished', updateState);
        };
    }, [localParticipant]);

    const toggleMute = async () => {
        if (!localParticipant) return;
        const newMutedState = !isMuted;

        try {
            await localParticipant.setMicrophoneEnabled(!newMutedState);
            setIsMuted(newMutedState);
        } catch (err) {
            // If enabling failed, it might be a permission issue - request permission
            if (!newMutedState && err instanceof Error &&
                (err.name === 'NotAllowedError' || err.message.includes('permission'))) {
                try {
                    toast.info('Please allow microphone access to unmute');
                    // Request microphone permission
                    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                    stream.getTracks().forEach(track => track.stop());
                    // Try again after getting permission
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
            // If enabling failed, it might be a permission issue - request permission
            if (newVideoState && err instanceof Error &&
                (err.name === 'NotAllowedError' || err.message.includes('permission'))) {
                try {
                    toast.info('Please allow camera access to enable video');
                    // Request camera permission
                    const stream = await navigator.mediaDevices.getUserMedia({ video: true });
                    stream.getTracks().forEach(track => track.stop());
                    // Try again after getting permission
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

    return (
        <div className="flex items-center justify-center gap-2 p-2 bg-background/90 backdrop-blur-md border border-border/50 rounded-full shadow-lg transition-all hover:bg-background/95">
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
                variant={isChatOpen ? "secondary" : "ghost"}
                size="icon"
                className="rounded-full size-10 hover:bg-muted"
                title="Chat"
            >
                <MessageSquare className="size-5" />
            </Button>

            <div className="w-px h-8 bg-border mx-1" />

            <Button
                onClick={onLeave}
                variant="destructive"
                size="icon"
                className="rounded-full size-10"
                title="Leave call"
            >
                <PhoneOff className="size-5" />
            </Button>
        </div>
    );
}
