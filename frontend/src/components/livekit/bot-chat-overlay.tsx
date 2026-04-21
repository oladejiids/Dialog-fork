import { RemoteParticipant, Room, RoomEvent } from 'livekit-client';
import { useState, useEffect, useRef } from 'react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { apiUrl } from '@/lib/api';
import { RichTextWithPreviews } from '@/components/link-previews/rich-text-with-previews';
import type { LinkPreview } from '@/types/link-previews';
import { DiscordTimeText } from '@/components/time/discord-time-text';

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
    commentType?: string;
    segmentId?: string; // Actual segment ID for deduplication
    linkPreviews?: LinkPreview[];

    replyTo?: {
        senderName: string;
        text: string;
    };
}

const normalizeLinkPreviews = (value: unknown): LinkPreview[] | undefined => {
    if (!Array.isArray(value)) return undefined;
    const out = value
        .map((item) => {
            if (!item || typeof item !== 'object') return null;
            const preview = item as Record<string, unknown>;
            const url = typeof preview.url === 'string' ? preview.url.trim() : '';
            const normalizedUrl = typeof preview.normalizedUrl === 'string' ? preview.normalizedUrl.trim() : '';
            if (!url || !normalizedUrl) return null;
            return {
                url,
                normalizedUrl,
                title: typeof preview.title === 'string' ? preview.title : undefined,
                description: typeof preview.description === 'string' ? preview.description : undefined,
                siteName: typeof preview.siteName === 'string' ? preview.siteName : undefined,
                thumbnailUrl: typeof preview.thumbnailUrl === 'string' ? preview.thumbnailUrl : undefined,
                faviconUrl: typeof preview.faviconUrl === 'string' ? preview.faviconUrl : undefined,
                contentType: typeof preview.contentType === 'string' ? preview.contentType : undefined,
                provider: typeof preview.provider === 'string' ? preview.provider : undefined,
                fetchedAt: typeof preview.fetchedAt === 'string' ? preview.fetchedAt : undefined,
                expiresAt: typeof preview.expiresAt === 'string' ? preview.expiresAt : undefined,
            } as LinkPreview;
        })
        .filter((preview): preview is LinkPreview => preview !== null);
    return out.length > 0 ? out : undefined;
}

export function BotChatOverlay({ room, meetingCode, onMessageReceived }: BotChatOverlayProps) {
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [isPinnedToBottom, setIsPinnedToBottom] = useState(true);
    const [unseenMessages, setUnseenMessages] = useState(0);
    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const scrollRef = useRef<HTMLDivElement>(null);
    const previousMessageCountRef = useRef(0);

    const isNearBottom = () => {
        const el = scrollContainerRef.current;
        if (!el) return true;
        const threshold = 64;
        return el.scrollHeight - el.scrollTop - el.clientHeight <= threshold;
    };

    const scrollToLatest = (behavior: ScrollBehavior = 'smooth') => {
        scrollRef.current?.scrollIntoView({ behavior, block: 'end' });
        setIsPinnedToBottom(true);
        setUnseenMessages(0);
    };

    useEffect(() => {
        const previousCount = previousMessageCountRef.current;
        const addedCount = Math.max(messages.length - previousCount, 0);
        previousMessageCountRef.current = messages.length;

        if (addedCount === 0) {
            return;
        }

        if (isPinnedToBottom) {
            setTimeout(() => scrollToLatest('smooth'), 50);
            return;
        }

        setUnseenMessages((current) => current + addedCount);
    }, [messages.length, isPinnedToBottom]);

    const handleScroll = () => {
        const nearBottom = isNearBottom();
        setIsPinnedToBottom(nearBottom);
        if (nearBottom) {
            setUnseenMessages(0);
        }
    };

    useEffect(() => {
        if (!meetingCode) return;

        const fetchHistory = async () => {
            try {
                const res = await fetch(apiUrl(`calls/${meetingCode}/chat`), { credentials: 'include' });
                if (!res.ok) throw new Error('Failed to load chat');
                const comments = await res.json();
                
                // Convert Comments and Transcript Segments to ChatMessage format
                const chatMessages: ChatMessage[] = comments.map((comment: any) => {
                    // Handle transcript segments (commentType === 'transcript')
                    if (comment.commentType === 'transcript') {
                        // Extract actual segment ID from virtual ID (format: "transcript-{uuid}")
                        const segmentId = comment.id.startsWith('transcript-') 
                            ? comment.id.replace('transcript-', '')
                            : undefined;
                        return {
                            id: comment.id,
                            senderName: comment.author?.name || comment.transcriptSegment?.speakerName || 'Speaker',
                            senderIdentity: comment.authorId || comment.transcriptSegment?.participantIdentity || '',
                            text: comment.text,
                            isBot: false,
                            createdAt: comment.createdAt,
                            timestamp: comment.timestampSec ? comment.timestampSec * 1000 : undefined,
                            commentType: 'transcript',
                            segmentId: segmentId,
                            linkPreviews: normalizeLinkPreviews(comment.linkPreviews),
                        };
                    }
                    // Handle regular chat messages
                    return {
                        id: comment.id,
                        senderName: comment.author?.name || 'Unknown',
                        senderIdentity: comment.authorId || '',
                        text: comment.text,
                        isBot: false,
                        replyToId: comment.parentCommentId,
                        createdAt: comment.createdAt,
                        timestamp: comment.timestampSec ? comment.timestampSec * 1000 : undefined,
                        commentType: comment.commentType || 'chat',
                        linkPreviews: normalizeLinkPreviews(comment.linkPreviews),
                        replyTo: comment.parentComment ? {
                            senderName: comment.parentComment.author?.name || 'Unknown',
                            text: comment.parentComment.text,
                        } : undefined,
                    };
                });
                
                // Sort strictly by createdAt (when created) for all message types
                chatMessages.sort((a, b) => {
                    const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
                    const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
                    return timeA - timeB;
                });
                
                // Merge with existing messages and deduplicate by segmentId (for transcripts) or id (for chat)
                setMessages(prev => {
                    const existingMap = new Map<string, ChatMessage>();
                    
                    // Add existing messages to map, keyed by segmentId (for transcripts) or id (for chat)
                    prev.forEach(msg => {
                        const key = msg.commentType === 'transcript' && msg.segmentId 
                            ? `segment-${msg.segmentId}` 
                            : `id-${msg.id}`;
                        existingMap.set(key, msg);
                    });
                    
                    // Add new messages from API, skipping duplicates
                    chatMessages.forEach(msg => {
                        const key = msg.commentType === 'transcript' && msg.segmentId 
                            ? `segment-${msg.segmentId}` 
                            : `id-${msg.id}`;
                        
                        if (!existingMap.has(key)) {
                            existingMap.set(key, msg);
                        } else {
                            const existing = existingMap.get(key);
                            if (existing && (!existing.linkPreviews || existing.linkPreviews.length === 0) && msg.linkPreviews && msg.linkPreviews.length > 0) {
                                existingMap.set(key, { ...existing, linkPreviews: msg.linkPreviews });
                            }
                        }
                    });
                    
                    // Convert map back to array and sort strictly by createdAt
                    const merged = Array.from(existingMap.values());
                    merged.sort((a, b) => {
                        const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
                        const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
                        return timeA - timeB;
                    });
                    
                    return merged;
                });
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
                        } : undefined,
                        linkPreviews: normalizeLinkPreviews(json.linkPreviews),
                    };

                    setMessages(prev => {
                        if (prev.some(m => m.id === newMsg.id)) return prev;
                        // Notify parent that a new message arrived (triggers chat open and resets collapse timer)
                        if (onMessageReceived) {
                            onMessageReceived();
                        }
                        const updated = [...prev, newMsg];
                        // Sort strictly by createdAt (when created) for all message types
                        updated.sort((a, b) => {
                            const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
                            const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
                            return timeA - timeB;
                        });
                        return updated;
                    });
                } else if (json.type === 'transcript') {
                    const transcriptId = json.id || `transcript-${json.sequenceNumber || Date.now()}`;
                    const segmentId = json.segmentId || (transcriptId.startsWith('transcript-') ? transcriptId.replace('transcript-', '') : undefined);
                    const newMsg: ChatMessage = {
                        id: transcriptId,
                        senderName: json.speakerName || 'Speaker',
                        senderIdentity: json.participantIdentity || '',
                        text: json.text,
                        isBot: false,
                        createdAt: json.createdAt || new Date().toISOString(), // Use actual createdAt from backend
                        timestamp: json.startTimeMs || Date.now(),
                        commentType: 'transcript',
                        segmentId: segmentId,
                    };

                    setMessages(prev => {
                        // Deduplicate by segmentId (actual UUID) or virtual ID - same transcript segment should not appear twice
                        const existing = segmentId 
                            ? prev.find(m => m.segmentId === segmentId || m.id === transcriptId)
                            : prev.find(m => m.id === transcriptId);
                        if (existing) return prev;
                        // Notify parent that a new message arrived (triggers chat open and resets collapse timer)
                        if (onMessageReceived) {
                            onMessageReceived();
                        }
                        const updated = [...prev, newMsg];
                        // Sort strictly by createdAt (when created) for all message types
                        updated.sort((a, b) => {
                            const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
                            const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
                            return timeA - timeB;
                        });
                        return updated;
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

            <div className="relative flex-1">
                <div
                    ref={scrollContainerRef}
                    onScroll={handleScroll}
                    className="h-full overflow-y-auto p-4"
                >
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

                                    <RichTextWithPreviews
                                        className="w-full"
                                        linkPreviews={msg.linkPreviews}
                                        previewClassName="mt-2 space-y-2"
                                        renderText={() => (
                                            <div
                                                className="px-3 py-2 rounded-lg text-sm bg-muted"
                                            >
                                                <DiscordTimeText text={msg.text} />
                                            </div>
                                        )}
                                    />
                                </div>
                                </div>
                            );
                        })}
                        <div ref={scrollRef} />
                    </div>
                </div>
                {!isPinnedToBottom && (
                    <div className="pointer-events-none absolute bottom-3 left-0 right-0 flex justify-center">
                        <Button
                            size="sm"
                            className="pointer-events-auto shadow-md"
                            onClick={() => scrollToLatest('smooth')}
                        >
                            {unseenMessages > 0 ? `Jump to latest (${unseenMessages})` : 'Jump to latest'}
                        </Button>
                    </div>
                )}
                </div>
        </div>
    );
}

