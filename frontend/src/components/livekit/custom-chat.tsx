import { useState, useEffect, useRef } from 'react';
import { RoomEvent, LocalParticipant, RemoteParticipant } from 'livekit-client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Send, MessageSquare, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import type { CustomChatProps, ChatMessage } from '@/types/chat';

export function CustomChat({ room, onClose }: CustomChatProps) {
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [input, setInput] = useState('');
    const messagesEndRef = useRef<HTMLDivElement>(null);
    const localParticipant = room?.localParticipant;

    // Auto-scroll to bottom
    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages]);

    // Listen for messages
    useEffect(() => {
        if (!room) return;

        const handleDataReceived = (payload: Uint8Array, participant?: RemoteParticipant | LocalParticipant) => {
            try {
                const decoder = new TextDecoder();
                const data = JSON.parse(decoder.decode(payload));

                if (data.type === 'chat' && data.text) {
                    // Skip if local (we add optimistically)
                    if (participant?.identity === room.localParticipant.identity) return;

                    const newMessage: ChatMessage = {
                        id: `${Date.now()}-${Math.random()}`,
                        participantId: participant?.identity || 'unknown',
                        participantName: participant?.name || participant?.identity || 'Unknown',
                        text: data.text,
                        timestamp: data.timestamp || Date.now(),
                        isLocal: false,
                    };

                    setMessages(prev => [...prev, newMessage]);
                }
            } catch (err) {
                console.error('Failed to parse chat message:', err);
            }
        };

        room.on(RoomEvent.DataReceived, handleDataReceived);

        return () => {
            room.off(RoomEvent.DataReceived, handleDataReceived);
        };
    }, [room]);

    const sendMessage = async () => {
        if (!room || !input.trim() || !localParticipant) return;

        const text = input.trim();
        const timestamp = Date.now();

        // Optimistic update
        const newMessage: ChatMessage = {
            id: `${timestamp}-local`,
            participantId: localParticipant.identity,
            participantName: localParticipant.name || localParticipant.identity || 'You',
            text,
            timestamp,
            isLocal: true,
        };

        setMessages(prev => [...prev, newMessage]);
        setInput('');

        try {
            const encoder = new TextEncoder();
            const data = JSON.stringify({
                type: 'chat',
                text,
                timestamp,
            });

            await localParticipant.publishData(
                encoder.encode(data),
                { reliable: true }
            );
        } catch (err) {
            console.error('Failed to send message:', err);
            toast.error('Failed to send message');
            // Revert optimistic update
            setMessages(prev => prev.filter(m => m.id !== newMessage.id));
        }
    };

    const handleKeyPress = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            sendMessage();
        }
    };

    const getInitials = (name: string) => {
        return name
            .split(' ')
            .map(n => n[0])
            .join('')
            .toUpperCase()
            .slice(0, 2) || '?';
    };

    const formatTime = (timestamp: number) => {
        return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    };

    return (
        <div
            className="flex flex-col h-full bg-background border-l border-border"
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
        >
            <div className="flex items-center justify-between p-4 border-b border-border">
                <h2 className="text-lg font-semibold">Chat</h2>
                {onClose && (
                    <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        onClick={onClose}
                        aria-label="Close chat"
                    >
                        <X className="size-4" />
                    </Button>
                )}
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {messages.length === 0 ? (
                    <div className="flex items-center justify-center h-full text-center text-muted-foreground">
                        <div>
                            <MessageSquare className="mx-auto size-12 mb-4 opacity-50" />
                            <p className="text-sm font-medium">No messages yet</p>
                            <p className="text-xs mt-1 opacity-70">Start the conversation!</p>
                        </div>
                    </div>
                ) : (
                    messages.map((msg) => (
                        <div
                            key={msg.id}
                            className={cn(
                                "flex gap-3",
                                msg.isLocal ? "flex-row-reverse" : "flex-row"
                            )}
                        >
                            <Avatar className="size-8 shrink-0">
                                <AvatarFallback className={cn(
                                    "text-xs",
                                    msg.isLocal ? "bg-primary text-primary-foreground" : "bg-muted text-foreground"
                                )}>
                                    {getInitials(msg.participantName)}
                                </AvatarFallback>
                            </Avatar>

                            <div className={cn(
                                "flex flex-col gap-1 max-w-[75%]",
                                msg.isLocal ? "items-end" : "items-start"
                            )}>
                                <div className={cn(
                                    "flex items-center gap-2",
                                    msg.isLocal ? "flex-row-reverse" : "flex-row"
                                )}>
                                    <span className="text-xs font-medium text-muted-foreground">
                                        {msg.isLocal ? 'You' : msg.participantName}
                                    </span>
                                    <span className="text-xs text-muted-foreground/60">
                                        {formatTime(msg.timestamp)}
                                    </span>
                                </div>

                                <div className={cn(
                                    "rounded-lg px-3 py-2 text-sm break-words",
                                    msg.isLocal
                                        ? "bg-primary text-primary-foreground rounded-br-sm"
                                        : "bg-muted text-foreground rounded-bl-sm"
                                )}>
                                    {msg.text}
                                </div>
                            </div>
                        </div>
                    ))
                )}
                <div ref={messagesEndRef} />
            </div>

            <div className="p-4 border-t border-border bg-background z-10">
                <div className="flex gap-2">
                    <Input
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        onKeyDown={handleKeyPress}
                        placeholder="Type a message..."
                        className="flex-1"
                        aria-label="Chat message input"
                        autoFocus={false}
                        onFocus={(e) => e.stopPropagation()}
                        onMouseDown={(e) => e.stopPropagation()}
                    />
                    <Button
                        onClick={sendMessage}
                        disabled={!input.trim()}
                        size="icon"
                        className="shrink-0"
                        aria-label="Send message"
                        onMouseDown={(e) => e.stopPropagation()}
                    >
                        <Send className="size-4" />
                    </Button>
                </div>
            </div>
        </div>
    );
}
