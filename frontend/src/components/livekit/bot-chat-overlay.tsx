import { RemoteParticipant, Room, RoomEvent } from 'livekit-client';
import { useState, useEffect, useRef } from 'react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { apiUrl } from '@/lib/api';

interface BotChatOverlayProps {
    room: Room | null;
    meetingCode?: string;
    onMessageReceived?: () => void;
}

interface ChatMessage {
    id: string;
    senderName: string;
    senderIdentity: string;
    text: string;
    isBot: boolean;
    replyToId?: string;
    createdAt: string;
    timestamp?: number;

    replyTo?: {
        senderName: string;
        text: string;
    };
}

export function BotChatOverlay({ room, meetingCode, onMessageReceived }: BotChatOverlayProps) {
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const scrollRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (scrollRef.current) {
            scrollRef.current.scrollIntoView({ behavior: 'smooth' });
        }
    }, [messages]);

    useEffect(() => {
        if (!meetingCode) return;

        const fetchHistory = async () => {
            try {
                const res = await fetch(apiUrl(`calls/${meetingCode}/chat`), { credentials: 'include' });
                if (!res.ok) throw new Error('Failed to load chat');
                const data = await res.json();
                setMessages(data);
            } catch (err) {
                console.error("Failed to fetch chat history", err);
            }
        };

        fetchHistory();
    }, [meetingCode]);

    useEffect(() => {
        if (!room) return;

        const handleDataReceived = (payload: Uint8Array, participant?: RemoteParticipant) => {
            try {
                const decoder = new TextDecoder();
                const strData = decoder.decode(payload);
                const json = JSON.parse(strData);

                if (json.type === 'chat') {
                    const newMsg: ChatMessage = {
                        id: json.id || Math.random().toString(),
                        senderName: participant?.name || 'Guest',
                        senderIdentity: participant?.identity || '',
                        text: json.text,
                        isBot: false,
                        replyToId: json.replyToId,
                        createdAt: json.createdAt || new Date().toISOString(),
                        timestamp: json.timestamp || Date.now(),
                        replyTo: json.replyToSnapshot ? {
                            senderName: json.replyToSnapshot.senderName,
                            text: json.replyToSnapshot.text
                        } : undefined
                    };

                    setMessages(prev => {
                        if (prev.some(m => m.id === newMsg.id)) return prev;
                        // Notify parent that a new message arrived (triggers chat open and resets collapse timer)
                        if (onMessageReceived) {
                            onMessageReceived();
                        }
                        return [...prev, newMsg];
                    });
                }
            } catch (error) {
                console.error('Failed to parse chat message:', error);
            }
        };

        room.on(RoomEvent.DataReceived, handleDataReceived);
        return () => {
            room.off(RoomEvent.DataReceived, handleDataReceived);
        };
    }, [room, onMessageReceived]);

    return (
        <div 
            className="flex flex-col h-full bg-card border-l border-border"
            data-bot-chat="true"
            style={{ 
                position: 'relative',
                height: '100%',
                width: '100%',
                display: 'block',
                visibility: 'visible',
                zIndex: 50
            }}
        >
            <div className="flex items-center justify-between p-4 border-b border-border shrink-0">
                <h3 className="font-semibold text-lg">Chat</h3>
            </div>

            <div className="flex-1 overflow-y-auto p-4">
                <div className="space-y-4">
                    {messages.length === 0 && (
                        <div className="flex flex-col items-center justify-center h-48 text-muted-foreground text-center">
                            <p className="text-sm">No messages yet</p>
                        </div>
                    )}
                    {messages.map((msg) => {
                        return (
                            <div
                                key={msg.id}
                                className="group flex gap-3"
                            >
                                <Avatar className="size-8 mt-1 shrink-0">
                                    <AvatarFallback>{msg.senderName?.[0]?.toUpperCase()}</AvatarFallback>
                                </Avatar>

                                <div className="flex flex-col max-w-[80%] items-start">
                                    <div className="flex items-center gap-2 mb-1">
                                        <span className="text-xs font-medium text-muted-foreground">
                                            {msg.senderName}
                                        </span>
                                        <span className="text-[10px] text-muted-foreground/70">
                                            {new Date(msg.createdAt || msg.timestamp || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                        </span>
                                    </div>

                                    {msg.replyTo && (
                                        <div className="mb-1 text-xs bg-muted/50 p-2 rounded border-l-2 border-primary/50 text-muted-foreground truncate w-full">
                                            <span className="font-semibold text-primary/80">{msg.replyTo.senderName}</span>: {msg.replyTo.text}
                                        </div>
                                    )}

                                    <div
                                        className="px-3 py-2 rounded-lg text-sm bg-muted"
                                    >
                                        {msg.text}
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                    <div ref={scrollRef} />
                </div>
            </div>
        </div>
    );
}

