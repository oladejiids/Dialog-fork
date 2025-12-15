import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { ChatOverlay } from './chat-overlay';
import { Room } from 'livekit-client';

interface LiveCallLayoutProps {
    children: ReactNode; // Main video content
    room: Room | null;
    chatOpen: boolean;
    onToggleChat: () => void;
    callId?: string;
    isRecording?: boolean;
    // Control bar controls could be passed here or handled by the children/context
}

export function LiveCallLayout({
    children,
    room,
    chatOpen,
    onToggleChat,
    callId,
    isRecording
}: LiveCallLayoutProps) {
    return (
        <div className="flex h-[calc(100vh-4rem)] w-full bg-black overflow-hidden relative">
            {/* Main Video Stage */}
            <main className="flex-1 relative flex flex-col min-w-0 overflow-hidden transition-all duration-300 ease-in-out">
                {/* Global Recording Indicator */}
                {isRecording && (
                    <div className="absolute top-4 left-4 z-50 flex items-center gap-2 px-3 py-1.5 bg-red-500/90 backdrop-blur-sm rounded-full shadow-sm animate-pulse">
                        <div className="w-2.5 h-2.5 rounded-full bg-white" />
                        <span className="text-white text-xs font-bold tracking-wider">REC</span>
                    </div>
                )}
                {children}
            </main>

            {/* Chat Sidebar */}
            <aside
                className={cn(
                    "flex-none bg-background transition-all duration-300 ease-in-out border-l border-border overflow-hidden",
                    chatOpen ? "w-[360px]" : "w-0 border-l-0"
                )}
            >
                <div className="h-full w-[360px]"> {/* Fixed width inner container to prevent squashing content during transition */}
                    <ChatOverlay
                        room={room}
                        show={chatOpen}
                        onClose={onToggleChat}
                        callId={callId}
                    />
                </div>
            </aside>
        </div>
    );
}
