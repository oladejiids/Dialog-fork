import { RemoteParticipant, Room, RoomEvent } from 'livekit-client';
import { Button } from '@/components/ui/button';
import { Loader2, X, Send, Reply } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { useState, useEffect, useRef } from 'react';
import { useAuth } from '@/context/AuthContext';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { apiUrl } from '@/lib/api';
import { toast } from 'sonner';

interface ChatOverlayProps {
    room: Room | null;
    show: boolean;
    onClose: () => void;
    meetingCode?: string;
    displayName?: string;
    isRecordingBot?: boolean;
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

    isRemote?: boolean;
    avatarUrl?: string;
}

export function ChatOverlay({ room, show, onClose, meetingCode, displayName, isRecordingBot = false }: ChatOverlayProps) {
    const { profile } = useAuth();
    // Use provided displayName (for guests) or profile name (for authenticated users)
    const senderName = displayName || profile?.name || 'Guest';
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [newMessage, setNewMessage] = useState('');
    const [isSending, setIsSending] = useState(false);
    const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
    const scrollRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (scrollRef.current) {
            scrollRef.current.scrollIntoView({ behavior: 'smooth' });
        }
    }, [messages, show, replyingTo]);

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


    // Listen for P2P chat messages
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
    }, [room]);

    const handleSendMessage = async (e?: React.FormEvent) => {
        e?.preventDefault();
        if (!newMessage.trim() || !meetingCode || isSending) return;

        try {
            setIsSending(true);

            const msgID = crypto.randomUUID(); // Client-side ID for consistency
            const now = new Date();
            const text = newMessage.trim();

            const payloadP2P = {
                type: 'chat',
                id: msgID,
                text: text,
                timestamp: now.getTime(),
                createdAt: now.toISOString(),
                replyToId: replyingTo?.id,
                replyToSnapshot: replyingTo ? {
                    senderName: replyingTo.senderName,
                    text: replyingTo.text
                } : undefined
            };

            // Publish P2P message
            const encoder = new TextEncoder();
            const data = encoder.encode(JSON.stringify(payloadP2P));
            await room?.localParticipant.publishData(data, { reliable: true });

            // Add to local state (optimistic)
            const optimisiticMsg: ChatMessage = {
                id: msgID,
                senderName: senderName,
                senderIdentity: profile?.id || 'guest',
                text: text,
                isBot: false,
                replyToId: replyingTo?.id,
                createdAt: now.toISOString(),
                timestamp: now.getTime(),
                replyTo: replyingTo ? {
                    senderName: replyingTo.senderName,
                    text: replyingTo.text
                } : undefined
            };

            setMessages(prev => [...prev, optimisiticMsg]);
            setNewMessage('');
            setReplyingTo(null);
            inputRef.current?.focus();

            fetch(apiUrl(`calls/${meetingCode}/chat`), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({
                    id: msgID,
                    text: text,
                    replyToId: replyingTo?.id,
                    senderName: senderName
                })
            }).catch(err => console.error("Background save failed:", err));

        } catch (error) {
            console.error('Failed to send message:', error);
            toast.error("Failed to send message");
        } finally {
            setIsSending(false);
        }
    };

    const isMe = (msg: ChatMessage) => {
        if (profile?.id && msg.senderIdentity === profile.id) return true;
        // For guests, check by sender name
        if (!profile?.id && displayName) {
            return msg.senderName === displayName && msg.senderIdentity === 'guest';
        }
        return msg.senderName === profile?.name;
    };

    return (
        <div className="flex flex-col h-full bg-card border-l border-border hover:bg-card">
            <div className="flex items-center justify-between p-4 border-b border-border shrink-0">
                <h3 className="font-semibold text-lg">Chat</h3>
                {!isRecordingBot && (
                    <Button variant="ghost" size="icon" onClick={onClose} title="Close Chat">
                        <X className="size-4" />
                    </Button>
                )}
            </div>

            <div className="flex-1 overflow-y-auto p-4">
                <div className="space-y-4">
                    {messages.length === 0 && (
                        <div className="flex flex-col items-center justify-center h-48 text-muted-foreground text-center">
                            <p className="text-sm">No messages yet</p>
                            <p className="text-xs">Start the conversation!</p>
                        </div>
                    )}
                    {messages.map((msg) => {
                        const me = isMe(msg);
                        return (
                            <div
                                key={msg.id}
                                className={`group flex gap-3 ${me ? 'flex-row-reverse' : ''}`}
                            >
                                <Avatar className="size-8 mt-1 shrink-0">
                                    <AvatarFallback>{msg.senderName?.[0]?.toUpperCase()}</AvatarFallback>
                                </Avatar>

                                <div className={`flex flex-col max-w-[80%] ${me ? 'items-end' : 'items-start'}`}>
                                    <div className="flex items-center gap-2 mb-1">
                                        <span className="text-xs font-medium text-muted-foreground">
                                            {msg.senderName}
                                        </span>
                                        <span className="text-[10px] text-muted-foreground/70">
                                            {new Date(msg.createdAt || msg.timestamp || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                        </span>
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            className="h-4 w-4 opacity-0 group-hover:opacity-100 transition-opacity p-0"
                                            onClick={() => {
                                                setReplyingTo(msg);
                                                inputRef.current?.focus();
                                            }}
                                            title="Reply"
                                        >
                                            <Reply className="size-3" />
                                        </Button>
                                    </div>

                                    {msg.replyTo && (
                                        <div className="mb-1 text-xs bg-muted/50 p-2 rounded border-l-2 border-primary/50 text-muted-foreground truncate w-full">
                                            <span className="font-semibold text-primary/80">{msg.replyTo.senderName}</span>: {msg.replyTo.text}
                                        </div>
                                    )}

                                    <div
                                        className={`px-3 py-2 rounded-lg text-sm ${me
                                            ? 'bg-primary text-primary-foreground'
                                            : 'bg-muted'
                                            }`}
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

            {/* Input area - hide for bot */}
            {!isRecordingBot && (
                <div
                    className="p-4 border-t border-border mt-auto shrink-0 bg-background"
                    onClick={(e) => e.stopPropagation()}
                >
                    {replyingTo && (
                        <div className="flex items-center justify-between bg-muted/30 p-2 mb-2 rounded border-l-4 border-primary text-xs">
                            <div>
                                <span className="font-bold text-primary">Replying to {replyingTo.senderName}</span>
                                <div className="text-muted-foreground truncate max-w-[200px]">{replyingTo.text}</div>
                            </div>
                            <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => setReplyingTo(null)}>
                                <X className="size-3" />
                            </Button>
                        </div>
                    )}

                    <form onSubmit={handleSendMessage} className="flex gap-2">
                        <Input
                            ref={inputRef}
                            value={newMessage}
                            onChange={(e) => setNewMessage(e.target.value)}
                            placeholder="Type a message..."
                            disabled={isSending}
                            className="flex-1"
                            autoFocus={true}
                        />
                        <Button type="submit" size="icon" disabled={!newMessage.trim() || isSending}>
                            {isSending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
                        </Button>
                    </form>
                </div>
            )}
        </div>
    );
}
