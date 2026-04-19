import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { ChatOverlay } from './chat-overlay';
import { Room } from 'livekit-client';
import { useIsMobile } from '@/hooks/use-mobile';
import { Sheet, SheetContent } from '@/components/ui/sheet';

interface LiveCallLayoutProps {
    children: ReactNode;
    room: Room | null;
    chatOpen: boolean;
    onToggleChat: () => void;
    meetingCode?: string;
    isRecording?: boolean;
    isRecordingStarting?: boolean;
    onCreateTaskFromChatThread?: () => void;
    onCreateTaskFromChatMessage?: (message: {
        id: string;
        text: string;
        senderName: string;
        createdAt: string;
        commentType?: string;
    }) => void;
    canCreateTaskFromChat?: boolean;
    createTaskFromChatDisabledHint?: string;
}

export function LiveCallLayout({
    children,
    room,
    chatOpen,
    onToggleChat,
    meetingCode,
    isRecording,
    isRecordingStarting,
    onCreateTaskFromChatThread,
    onCreateTaskFromChatMessage,
    canCreateTaskFromChat,
    createTaskFromChatDisabledHint,
}: LiveCallLayoutProps) {
    const isMobile = useIsMobile();

    return (
        <div className={cn(
            "flex w-full bg-black overflow-hidden relative",
            isMobile ? "h-[calc(100vh-4rem)]" : "h-[calc(100vh-4rem)]"
        )}>
            {/* Main Video Stage */}
            <main className={cn(
                "flex-1 relative flex flex-col min-w-0 overflow-hidden transition-all duration-300 ease-in-out",
                isMobile && "pt-[env(safe-area-inset-top,0px)]"
            )}>
                {/* Global Recording Indicator */}
                {(isRecording || isRecordingStarting) && (
                    <div className={cn(
                        "absolute z-50 flex items-center gap-2 px-3 py-1.5 backdrop-blur-sm rounded-full shadow-sm animate-pulse",
                        isRecordingStarting 
                            ? "bg-yellow-500/90" 
                            : "bg-red-500/90",
                        isMobile ? "top-[calc(1rem+env(safe-area-inset-top,0px))] left-4" : "top-4 left-4"
                    )}>
                        <div className="w-2.5 h-2.5 rounded-full bg-white" />
                        <span className="text-white text-xs font-bold tracking-wider">
                            {isRecordingStarting ? "STARTING..." : "REC"}
                        </span>
                    </div>
                )}
                {children}
            </main>

            {/* Chat - Sidebar on desktop, Bottom Sheet on mobile */}
            {isMobile ? (
                <Sheet open={chatOpen} onOpenChange={onToggleChat}>
                    <SheetContent side="bottom" className="h-[85vh] p-0 flex flex-col">
                        <ChatOverlay
                            room={room}
                            show={chatOpen}
                            onClose={onToggleChat}
                            meetingCode={meetingCode}
                            onCreateTaskFromThread={onCreateTaskFromChatThread}
                            onCreateTaskFromMessage={onCreateTaskFromChatMessage}
                            canCreateTask={canCreateTaskFromChat}
                            createTaskDisabledHint={createTaskFromChatDisabledHint}
                        />
                    </SheetContent>
                </Sheet>
            ) : (
                <aside
                    className={cn(
                        "flex-none bg-background transition-all duration-300 ease-in-out border-l border-border overflow-hidden",
                        chatOpen ? "w-[360px]" : "w-0 border-l-0"
                    )}
                >
                    <div className="h-full w-[360px]">
                        <ChatOverlay
                            room={room}
                            show={chatOpen}
                            onClose={onToggleChat}
                            meetingCode={meetingCode}
                            onCreateTaskFromThread={onCreateTaskFromChatThread}
                            onCreateTaskFromMessage={onCreateTaskFromChatMessage}
                            canCreateTask={canCreateTaskFromChat}
                            createTaskDisabledHint={createTaskFromChatDisabledHint}
                        />
                    </div>
                </aside>
            )}
        </div>
    );
}
