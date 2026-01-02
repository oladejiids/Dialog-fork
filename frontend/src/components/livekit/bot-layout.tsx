import type { ReactNode } from 'react';
import { BotChatOverlay } from './bot-chat-overlay';
import { Room } from 'livekit-client';
import { cn } from '@/lib/utils';

interface BotLayoutProps {
    children: ReactNode;
    room: Room | null;
    meetingCode?: string;
    isRecording?: boolean;
    isChatOpen?: boolean;
    onChatMessage?: () => void;
}

export function BotLayout({
    children,
    room,
    meetingCode,
    isRecording,
    isChatOpen = true,
    onChatMessage
}: BotLayoutProps) {
    return (
        <div className="flex h-screen w-full bg-black overflow-hidden">
            {/* Main Video Area - Left Side */}
            <main className="flex-1 relative flex flex-col min-w-0 overflow-hidden">
                {/* Global Recording Indicator */}
                {isRecording && (
                    <div className="absolute top-4 left-4 z-50 flex items-center gap-2 px-3 py-1.5 bg-red-500/90 backdrop-blur-sm rounded-full shadow-sm animate-pulse">
                        <div className="w-2.5 h-2.5 rounded-full bg-white" />
                        <span className="text-white text-xs font-bold tracking-wider">REC</span>
                    </div>
                )}
                {children}
            </main>

            {/* Chat Sidebar - Configurable Visibility, Right Side */}
            <aside className={cn(
                "flex-none bg-background border-l border-border transition-all duration-300 ease-in-out overflow-hidden",
                isChatOpen ? "w-[360px]" : "w-0 border-l-0"
            )}>
                <div className="h-full w-[360px]">
                    <BotChatOverlay
                        room={room}
                        meetingCode={meetingCode}
                        onMessageReceived={onChatMessage}
                    />
                </div>
            </aside>
        </div>
    );
}

