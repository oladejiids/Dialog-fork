import { RemoteParticipant, Room, RoomEvent } from 'livekit-client';
import { Button } from '@/components/ui/button';
import { Loader2, X, Send, Reply } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useAuth } from '@/context/AuthContext';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { apiUrl } from '@/lib/api';
import { toast } from 'sonner';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';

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
    const isMobile = useIsMobile();
    const senderName = displayName || profile?.name || 'Guest';
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [newMessage, setNewMessage] = useState('');
    const [isSending, setIsSending] = useState(false);
    const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
    const [mentionableUsers, setMentionableUsers] = useState<Array<{ id: string; name: string; email?: string; avatarUrl?: string }>>([]);
    const [mentionQuery, setMentionQuery] = useState<string | null>(null);
    const [mentionTriggerIndex, setMentionTriggerIndex] = useState<number | null>(null);
    const [mentionIndex, setMentionIndex] = useState(0);
    const scrollRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (scrollRef.current) {
            setTimeout(() => {
                scrollRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
            }, 100);
        }
    }, [messages, show, replyingTo]);

    useEffect(() => {
        if (show && isMobile && inputRef.current) {
            const handleFocus = () => {
                setTimeout(() => {
                    scrollRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
                }, 300);
            };
            inputRef.current.addEventListener('focus', handleFocus);
            return () => {
                inputRef.current?.removeEventListener('focus', handleFocus);
            };
        }
    }, [show, isMobile]);

    useEffect(() => {
        if (!meetingCode) return;

        const fetchHistory = async () => {
            try {
                const res = await fetch(apiUrl(`calls/${meetingCode}/chat`), { credentials: 'include' });
                if (!res.ok) throw new Error('Failed to load chat');
                const comments = await res.json();
                
                // Convert Comments to ChatMessage format for display
                const chatMessages: ChatMessage[] = comments.map((comment: any) => ({
                    id: comment.id,
                    senderName: comment.author?.name || comment.author || 'Unknown',
                    senderIdentity: comment.authorId || comment.author?.id || '',
                    text: comment.text,
                    isBot: false,
                    replyToId: comment.parentCommentId,
                    createdAt: comment.createdAt,
                    timestamp: comment.timestampSec,
                    avatarUrl: comment.author?.avatarUrl,
                }));
                
                setMessages(chatMessages);
            } catch (err) {
                console.error("Failed to fetch chat history", err);
            }
        };

        fetchHistory();
    }, [meetingCode]);

    // Fetch team members for mentions
    useEffect(() => {
        const fetchTeamMembers = async () => {
            if (!profile?.team?.id) return;
            try {
                const res = await fetch(apiUrl(`teams/${profile.team.id}/members`), { credentials: 'include' });
                if (!res.ok) return;
                const data: Array<{ userId: string; name: string; email: string; avatarUrl?: string }> = await res.json();
                setMentionableUsers(data.map(m => ({ id: m.userId, name: m.name, email: m.email, avatarUrl: m.avatarUrl })));
            } catch (err) {
                console.error('Failed to fetch team members for mentions', err);
            }
        };

        fetchTeamMembers();
    }, [profile?.team?.id]);

    const mentionSuggestions = useMemo(() => {
        if (mentionQuery === null) return [];
        const q = mentionQuery.toLowerCase();
        const filtered = q
            ? mentionableUsers.filter(u => u.name.toLowerCase().includes(q) || (u.email?.toLowerCase().includes(q)))
            : mentionableUsers;
        return filtered.slice(0, 8);
    }, [mentionQuery, mentionableUsers]);

    useEffect(() => {
        if (mentionIndex >= mentionSuggestions.length) {
            setMentionIndex(0);
        }
    }, [mentionIndex, mentionSuggestions]);

    const insertMention = useCallback((user: { id: string; name: string }) => {
        if (mentionTriggerIndex === null || !inputRef.current) return;
        const value = newMessage;
        const before = value.slice(0, mentionTriggerIndex);
        const queryLen = (mentionQuery ?? '').length;
        const after = value.slice(mentionTriggerIndex + 1 + queryLen);
        const mentionText = `@${user.name} `;
        const nextValue = `${before}${mentionText}${after}`;
        setNewMessage(nextValue);
        setMentionQuery(null);
        setMentionTriggerIndex(null);
        setMentionIndex(0);

        requestAnimationFrame(() => {
            if (inputRef.current) {
                const caretPos = (before + mentionText).length;
                inputRef.current.focus();
                inputRef.current.setSelectionRange(caretPos, caretPos);
            }
        });
    }, [mentionTriggerIndex, mentionQuery, newMessage]);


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
                    replyToId: replyingTo?.id ? replyingTo.id : undefined
                })
            })
            .then(async (res) => {
                if (res.ok) {
                    const comment = await res.json();
                    // Update the optimistic message with the actual comment data
                    setMessages(prev => prev.map(msg => 
                        msg.id === msgID ? {
                            ...msg,
                            id: comment.id,
                            timestamp: comment.timestampSec,
                        } : msg
                    ));
                }
            })
            .catch(err => console.error("Background save failed:", err));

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
        <div className={cn(
            "flex flex-col h-full bg-card",
            !isMobile && "border-l border-border hover:bg-card"
        )}>
            <div className={cn(
                "flex items-center justify-between border-b border-border shrink-0",
                isMobile ? "p-3" : "p-4"
            )}>
                <h3 className={cn("font-semibold", isMobile ? "text-base" : "text-lg")}>Chat</h3>
                {!isRecordingBot && !isMobile && (
                    <Button 
                        variant="ghost" 
                        size="icon" 
                        onClick={onClose} 
                        title="Close Chat"
                    >
                        <X className="size-4" />
                    </Button>
                )}
            </div>

            <div className={cn(
                "flex-1 overflow-y-auto",
                isMobile ? "p-3" : "p-4"
            )}>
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
                                className={cn(
                                    "group flex",
                                    isMobile ? "gap-2" : "gap-3",
                                    me ? 'flex-row-reverse' : ''
                                )}
                            >
                                <Avatar className={cn(
                                    "mt-1 shrink-0",
                                    isMobile ? "size-7" : "size-8"
                                )}>
                                    <AvatarFallback>{msg.senderName?.[0]?.toUpperCase()}</AvatarFallback>
                                </Avatar>

                                <div className={cn(
                                    "flex flex-col",
                                    isMobile ? "max-w-[75%]" : "max-w-[80%]",
                                    me ? 'items-end' : 'items-start'
                                )}>
                                    <div className={cn(
                                        "flex items-center mb-1",
                                        isMobile ? "gap-1.5" : "gap-2"
                                    )}>
                                        <span className={cn(
                                            "font-medium text-muted-foreground",
                                            isMobile ? "text-[11px]" : "text-xs"
                                        )}>
                                            {msg.senderName}
                                        </span>
                                        <span className={cn(
                                            "text-muted-foreground/70",
                                            isMobile ? "text-[9px]" : "text-[10px]"
                                        )}>
                                            {new Date(msg.createdAt || msg.timestamp || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                        </span>
                                        {!isMobile && (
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
                                        )}
                                    </div>

                                    {msg.replyTo && (
                                        <div className={cn(
                                            "mb-1 bg-muted/50 rounded border-l-2 border-primary/50 text-muted-foreground truncate w-full",
                                            isMobile ? "text-[10px] p-1.5" : "text-xs p-2"
                                        )}>
                                            <span className="font-semibold text-primary/80">{msg.replyTo.senderName}</span>: {msg.replyTo.text}
                                        </div>
                                    )}

                                    <div
                                        className={cn(
                                            "rounded-lg",
                                            isMobile ? "px-2.5 py-1.5 text-sm" : "px-3 py-2 text-sm",
                                            me
                                                ? 'bg-primary text-primary-foreground'
                                                : 'bg-muted'
                                        )}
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

            {!isRecordingBot && (
                <div
                    className={cn(
                        "border-t border-border mt-auto shrink-0 bg-background",
                        isMobile ? "p-3" : "p-4"
                    )}
                    onClick={(e) => e.stopPropagation()}
                >
                    {replyingTo && (
                        <div className={cn(
                            "flex items-center justify-between bg-muted/30 rounded border-l-4 border-primary text-xs mb-2",
                            isMobile ? "p-1.5" : "p-2"
                        )}>
                            <div className="flex-1 min-w-0">
                                <span className="font-bold text-primary">Replying to {replyingTo.senderName}</span>
                                <div className={cn(
                                    "text-muted-foreground truncate",
                                    isMobile ? "max-w-[180px]" : "max-w-[200px]"
                                )}>{replyingTo.text}</div>
                            </div>
                            <Button 
                                variant="ghost" 
                                size="icon" 
                                className={cn(isMobile ? "h-7 w-7 ml-2 shrink-0" : "h-6 w-6")} 
                                onClick={() => setReplyingTo(null)}
                            >
                                <X className={cn(isMobile ? "size-3.5" : "size-3")} />
                            </Button>
                        </div>
                    )}

                    <form onSubmit={handleSendMessage} className={cn("flex gap-2", isMobile && "gap-2")}>
                        <div className="relative flex-1">
                            <Input
                                ref={inputRef}
                                value={newMessage}
                                onChange={(e) => {
                                    const value = e.target.value;
                                    const caret = e.target.selectionStart ?? value.length;
                                    const pre = value.slice(0, caret);
                                    const match = pre.match(/@([\w.\-_]{0,32})$/);
                                    if (match) {
                                        setMentionQuery(match[1]);
                                        setMentionTriggerIndex(caret - match[0].length);
                                        setMentionIndex(0);
                                    } else {
                                        setMentionQuery(null);
                                        setMentionTriggerIndex(null);
                                        setMentionIndex(0);
                                    }
                                    setNewMessage(value);
                                }}
                                onKeyDown={(e) => {
                                    if (mentionQuery !== null && mentionSuggestions.length > 0) {
                                        if (e.key === 'ArrowDown') {
                                            e.preventDefault();
                                            setMentionIndex(prev => (prev + 1) % mentionSuggestions.length);
                                            return;
                                        }
                                        if (e.key === 'ArrowUp') {
                                            e.preventDefault();
                                            setMentionIndex(prev => (prev - 1 + mentionSuggestions.length) % mentionSuggestions.length);
                                            return;
                                        }
                                        if (e.key === 'Enter' && !e.shiftKey) {
                                            e.preventDefault();
                                            const selected = mentionSuggestions[mentionIndex] ?? mentionSuggestions[0];
                                            if (selected) {
                                                insertMention(selected);
                                                return;
                                            }
                                        }
                                        if (e.key === 'Escape') {
                                            setMentionQuery(null);
                                            setMentionTriggerIndex(null);
                                            setMentionIndex(0);
                                            return;
                                        }
                                    }
                                }}
                                placeholder="Type a message..."
                                disabled={isSending}
                                className={cn("flex-1", isMobile && "text-base")}
                                autoFocus={!isMobile}
                            />
                            {mentionQuery !== null && mentionSuggestions.length > 0 && (
                                <div className="absolute bottom-full left-0 right-0 z-20 mb-1 rounded-md border bg-popover shadow-md max-h-60 overflow-y-auto">
                                    {mentionSuggestions.map((user, idx) => {
                                        const isActive = idx === mentionIndex;
                                        return (
                                            <button
                                                key={user.id}
                                                type="button"
                                                className={cn(
                                                    "w-full flex items-center gap-2 px-2 py-1.5 text-left text-sm hover:bg-muted",
                                                    isActive && "bg-muted"
                                                )}
                                                onClick={() => insertMention(user)}
                                            >
                                                <Avatar className="h-6 w-6">
                                                    <AvatarImage src={user.avatarUrl} alt={user.name} />
                                                    <AvatarFallback>{(user.name?.[0] || 'U').toUpperCase()}</AvatarFallback>
                                                </Avatar>
                                                <div className="flex-1 min-w-0">
                                                    <div className="font-medium truncate">{user.name}</div>
                                                    {user.email && <div className="text-xs text-muted-foreground truncate">{user.email}</div>}
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                        <Button 
                            type="submit" 
                            size="icon" 
                            disabled={!newMessage.trim() || isSending}
                            className={cn(isMobile && "size-10")}
                        >
                            {isSending ? (
                                <Loader2 className={cn(isMobile ? "size-5" : "size-4", "animate-spin")} />
                            ) : (
                                <Send className={cn(isMobile ? "size-5" : "size-4")} />
                            )}
                        </Button>
                    </form>
                </div>
            )}
        </div>
    );
}
