import { RemoteParticipant, Room, RoomEvent } from 'livekit-client';
import { Button } from '@/components/ui/button';
import { Loader2, X, Send, Reply, ListTodo } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useAuth } from '@/context/AuthContext';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { apiUrl } from '@/lib/api';
import { toast } from 'sonner';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';
import { playSound } from '@/lib/sounds';
import { RichTextWithPreviews } from '@/components/link-previews/rich-text-with-previews';
import { resolveLinkPreviews } from '@/lib/link-previews';
import type { LinkPreview } from '@/types/link-previews';
import { TimeInsertPopover } from '@/components/time/time-insert-popover';
import { DiscordTimeText } from '@/components/time/discord-time-text';
import { AttachmentPicker } from '@/components/attachments/attachment-picker';
import { AttachmentList } from '@/components/attachments/attachment-list';
import {
    attachFilesToContext,
    listContextFiles,
    type ContextFileItem,
    type FileAsset,
} from '@/lib/files-api';

interface ChatOverlayProps {
    room: Room | null;
    show: boolean;
    onClose: () => void;
    meetingCode?: string;
    displayName?: string;
    isRecordingBot?: boolean;
    onCreateTaskFromThread?: () => void;
    onCreateTaskFromMessage?: (message: {
        id: string;
        text: string;
        senderName: string;
        createdAt: string;
        commentType?: string;
    }) => void;
    canCreateTask?: boolean;
    createTaskDisabledHint?: string;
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

    isRemote?: boolean;
    avatarUrl?: string;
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

type ChatFilter = 'all' | 'messages' | 'captions';
type OverlayTab = 'chat' | 'files';

export function ChatOverlay({
    room,
    show,
    onClose,
    meetingCode,
    displayName,
    isRecordingBot = false,
    onCreateTaskFromThread,
    onCreateTaskFromMessage,
    canCreateTask = false,
    createTaskDisabledHint = 'Members only',
}: ChatOverlayProps) {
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
    const [filter, setFilter] = useState<ChatFilter>('all');
    const [activeTab, setActiveTab] = useState<OverlayTab>('chat');
    const [pendingAttachments, setPendingAttachments] = useState<FileAsset[]>([]);
    const [contextFiles, setContextFiles] = useState<ContextFileItem[]>([]);
    const [filesLoading, setFilesLoading] = useState(false);
    const [isPinnedToBottom, setIsPinnedToBottom] = useState(true);
    const [unseenMessages, setUnseenMessages] = useState(0);
    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const scrollRef = useRef<HTMLDivElement>(null);
    const previousMessageCountRef = useRef(0);
    const inputRef = useRef<HTMLInputElement>(null);
    const showCreateTaskAction = !!onCreateTaskFromThread || !!onCreateTaskFromMessage;
    const createTaskEnabled = showCreateTaskAction && canCreateTask;
    const createTaskActionTitle = createTaskEnabled ? 'Create task from chat' : createTaskDisabledHint;

    const isNearBottom = useCallback(() => {
        const el = scrollContainerRef.current;
        if (!el) return true;
        const threshold = 64;
        return el.scrollHeight - el.scrollTop - el.clientHeight <= threshold;
    }, []);

    const scrollToLatest = useCallback((behavior: ScrollBehavior = 'smooth') => {
        scrollRef.current?.scrollIntoView({ behavior, block: 'end' });
        setIsPinnedToBottom(true);
        setUnseenMessages(0);
    }, []);

    useEffect(() => {
        if (!show) {
            previousMessageCountRef.current = messages.length;
            return;
        }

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
    }, [messages.length, show, isPinnedToBottom, scrollToLatest]);

    useEffect(() => {
        if (show) {
            setTimeout(() => scrollToLatest('auto'), 0);
        }
    }, [show, scrollToLatest]);

    useEffect(() => {
        if (show && isMobile && inputRef.current) {
            const handleFocus = () => {
                if (!isPinnedToBottom) return;
                setTimeout(() => scrollToLatest('smooth'), 300);
            };
            inputRef.current.addEventListener('focus', handleFocus);
            return () => {
                inputRef.current?.removeEventListener('focus', handleFocus);
            };
        }
    }, [show, isMobile, isPinnedToBottom, scrollToLatest]);

    const handleScroll = useCallback(() => {
        const nearBottom = isNearBottom();
        setIsPinnedToBottom(nearBottom);
        if (nearBottom) {
            setUnseenMessages(0);
        }
    }, [isNearBottom]);

    useEffect(() => {
        if (!meetingCode) return;

        const fetchHistory = async () => {
            try {
                const res = await fetch(apiUrl(`calls/${meetingCode}/chat`), { credentials: 'include' });
                if (!res.ok) throw new Error('Failed to load chat');
                const comments = await res.json();
                
                console.log('[ChatOverlay] Fetched comments from API:', {
                    total: comments.length,
                    breakdown: {
                        chat: comments.filter((c: any) => c.commentType === 'chat').length,
                        transcript: comments.filter((c: any) => c.commentType === 'transcript').length,
                    },
                    comments: comments.map((c: any) => ({
                        id: c.id,
                        type: c.commentType,
                        text: c.text?.substring(0, 30),
                        timestampSec: c.timestampSec,
                        createdAt: c.createdAt,
                        sender: c.author?.name || 'unknown',
                    })),
                });
                
                // Convert Comments and Transcript Segments to ChatMessage format for display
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
                            replyToId: comment.parentCommentId,
                            createdAt: comment.createdAt,
                            timestamp: comment.timestampSec ? comment.timestampSec * 1000 : undefined,
                            avatarUrl: comment.author?.avatarUrl,
                            commentType: 'transcript',
                            segmentId: segmentId,
                            linkPreviews: normalizeLinkPreviews(comment.linkPreviews),
                        };
                    }
                    // Handle regular chat messages
                    return {
                    id: comment.id,
                    senderName: comment.author?.name || comment.author || 'Unknown',
                    senderIdentity: comment.authorId || comment.author?.id || '',
                    text: comment.text,
                    isBot: false,
                    replyToId: comment.parentCommentId,
                    createdAt: comment.createdAt,
                        timestamp: comment.timestampSec ? comment.timestampSec * 1000 : undefined,
                    avatarUrl: comment.author?.avatarUrl,
                        commentType: comment.commentType || 'chat',
                        linkPreviews: normalizeLinkPreviews(comment.linkPreviews),
                    };
                });
                
                // Sort strictly by createdAt (when created) for all message types
                // This ensures chronological order regardless of type (chat, transcript, reply)
                chatMessages.sort((a, b) => {
                    const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
                    const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
                    return timeA - timeB;
                });
                
                console.log('[ChatOverlay] After sorting:', {
                    total: chatMessages.length,
                    sorted: chatMessages.map(m => ({
                        id: m.id,
                        type: m.commentType,
                        text: m.text?.substring(0, 30),
                        timestamp: m.timestamp,
                        createdAt: m.createdAt,
                        sortTime: (m.commentType === 'transcript' && m.timestamp) 
                            ? m.timestamp 
                            : (m.createdAt ? new Date(m.createdAt).getTime() : 0),
                        sender: m.senderName,
                    })),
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
                    let addedCount = 0;
                    let skippedCount = 0;
                    chatMessages.forEach(msg => {
                        const key = msg.commentType === 'transcript' && msg.segmentId 
                            ? `segment-${msg.segmentId}` 
                            : `id-${msg.id}`;
                        
                        if (!existingMap.has(key)) {
                            existingMap.set(key, msg);
                            addedCount++;
                        } else {
                            const existing = existingMap.get(key);
                            if (existing && (!existing.linkPreviews || existing.linkPreviews.length === 0) && msg.linkPreviews && msg.linkPreviews.length > 0) {
                                existingMap.set(key, { ...existing, linkPreviews: msg.linkPreviews });
                            }
                            skippedCount++;
                        }
                    });
                    
                    console.log('[ChatOverlay] Merged messages:', {
                        existing: prev.length,
                        fromApi: chatMessages.length,
                        added: addedCount,
                        skipped: skippedCount,
                        final: existingMap.size,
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

    const refreshContextFiles = useCallback(async () => {
        if (!meetingCode) return;
        setFilesLoading(true);
        try {
            const items = await listContextFiles('call_chat', meetingCode);
            setContextFiles(items);
        } catch {
            setContextFiles([]);
        } finally {
            setFilesLoading(false);
        }
    }, [meetingCode]);

    useEffect(() => {
        if (!meetingCode) return;
        void refreshContextFiles();
    }, [meetingCode, refreshContextFiles, messages.length]);

    const filesByCaptionId = useMemo(() => {
        const map: Record<string, FileAsset[]> = {};
        for (const item of contextFiles) {
            const key = item.caption?.trim();
            if (!key) continue;
            if (!map[key]) map[key] = [];
            map[key].push(item.file);
        }
        return map;
    }, [contextFiles]);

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

    const handleInsertTimeToken = useCallback((token: string) => {
        const insertion = `${token} `;
        const input = inputRef.current;
        if (!input) {
            setNewMessage(prev => `${prev}${insertion}`);
            return;
        }

        const start = input.selectionStart ?? newMessage.length;
        const end = input.selectionEnd ?? newMessage.length;
        const next = `${newMessage.slice(0, start)}${insertion}${newMessage.slice(end)}`;
        setNewMessage(next);

        requestAnimationFrame(() => {
            input.focus();
            const cursor = start + insertion.length;
            input.setSelectionRange(cursor, cursor);
        });
    }, [newMessage]);


    // Listen for P2P chat messages and transcript segments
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
                        if (prev.some(m => m.id === newMsg.id)) {
                            console.log('[ChatOverlay] Duplicate chat message detected, skipping:', newMsg.id);
                            return prev;
                        }
                        console.log('[ChatOverlay] Adding new chat message:', {
                            id: newMsg.id,
                            text: newMsg.text?.substring(0, 30),
                            createdAt: newMsg.createdAt,
                            timestamp: newMsg.timestamp,
                            replyToId: newMsg.replyToId,
                        });
                        const updated = [...prev, newMsg];
                        updated.sort((a, b) => {
                            const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
                            const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
                            return timeA - timeB;
                        });

                        if (newMsg.senderIdentity !== profile?.id) {
                            playSound('message');
                        }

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

                    console.log('[ChatOverlay] Received real-time transcript:', {
                        id: transcriptId,
                        segmentId: segmentId,
                        text: json.text?.substring(0, 30),
                        startTimeMs: json.startTimeMs,
                        sequenceNumber: json.sequenceNumber,
                        speakerName: json.speakerName,
                    });

                    setMessages(prev => {
                        // Deduplicate by segmentId (actual UUID) or virtual ID - same transcript segment should not appear twice
                        // CRITICAL: Also check for identical content from same speaker at same time (redundancy for multiple agent dispatches)
                        const existing = segmentId 
                            ? prev.find(m => m.segmentId === segmentId || m.id === transcriptId)
                            : prev.find(m => m.id === transcriptId);

                        const contentDuplicate = prev.find(m => 
                            m.commentType === 'transcript' &&
                            m.senderName === newMsg.senderName &&
                            Math.abs((m.timestamp || 0) - (newMsg.timestamp || 0)) < 100 && // Within 100ms
                            m.text === newMsg.text
                        );

                        if (existing || contentDuplicate) {
                            console.log('[ChatOverlay] Duplicate transcript detected, skipping:', {
                                virtualId: transcriptId,
                                segmentId: segmentId,
                                isContentDuplicate: !!contentDuplicate && !existing,
                                existing: (existing || contentDuplicate)
                            });
                            return prev;
                        }
                        console.log('[ChatOverlay] Adding new transcript, current count:', prev.length);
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
    }, [room]);

    const handleSendMessage = async (e?: React.FormEvent) => {
        e?.preventDefault();
        if (!newMessage.trim() || !meetingCode || isSending) return;

        try {
            setIsSending(true);

            const msgID = crypto.randomUUID(); // Client-side ID for consistency
            const now = new Date();
            const text = newMessage.trim();
            const resolvedLinkPreviews = await resolveLinkPreviews({ text, timeoutMs: 900 });

            const payloadP2P = {
                type: 'chat',
                id: msgID,
                text: text,
                linkPreviews: resolvedLinkPreviews,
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
                } : undefined,
                linkPreviews: resolvedLinkPreviews,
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
                    replyToId: replyingTo?.id ? replyingTo.id : undefined,
                    linkPreviews: resolvedLinkPreviews,
                })
            })
            .then(async (res) => {
                if (res.ok) {
                    const comment = await res.json();
                    if (pendingAttachments.length > 0) {
                        await attachFilesToContext({
                            contextType: 'call_chat',
                            contextId: meetingCode,
                            fileIds: pendingAttachments.map((file) => file.id),
                            caption: comment.id,
                        });
                        await refreshContextFiles();
                    }
                    // Update the optimistic message with the actual comment data
                    setMessages(prev => prev.map(msg => 
                        msg.id === msgID ? {
                            ...msg,
                            id: comment.id,
                            timestamp: comment.timestampSec,
                            linkPreviews: normalizeLinkPreviews(comment.linkPreviews) ?? msg.linkPreviews,
                        } : msg
                    ));
                    setPendingAttachments([]);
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
                <div className="flex items-center gap-2">
                    <button
                        className={cn(
                            "text-sm font-semibold px-2 py-1 rounded",
                            activeTab === 'chat' ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
                        )}
                        onClick={() => setActiveTab('chat')}
                    >
                        Chat
                    </button>
                    <button
                        className={cn(
                            "text-sm font-semibold px-2 py-1 rounded",
                            activeTab === 'files' ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
                        )}
                        onClick={() => setActiveTab('files')}
                    >
                        Files
                    </button>
                </div>
                {!isRecordingBot && (
                    <div className="flex items-center gap-1">
                        {activeTab === 'chat' && showCreateTaskAction && (
                            <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8"
                                title={createTaskActionTitle}
                                onClick={() => {
                                    if (!createTaskEnabled) return;
                                    onCreateTaskFromThread?.();
                                }}
                                disabled={!createTaskEnabled}
                            >
                                <ListTodo className="size-4" />
                            </Button>
                        )}
                        {activeTab === 'chat' && (
                            <>
                        <Button 
                            variant={filter === 'all' ? "secondary" : "ghost"} 
                            size="sm" 
                            className="h-7 text-[10px] px-2"
                            onClick={() => setFilter('all')}
                        >
                            All
                        </Button>
                        <Button 
                            variant={filter === 'messages' ? "secondary" : "ghost"} 
                            size="sm" 
                            className="h-7 text-[10px] px-2"
                            onClick={() => setFilter('messages')}
                        >
                            MSGS
                        </Button>
                        <Button 
                            variant={filter === 'captions' ? "secondary" : "ghost"} 
                            size="sm" 
                            className="h-7 text-[10px] px-2"
                            onClick={() => setFilter('captions')}
                        >
                            CAPS
                        </Button>
                            </>
                        )}
                        {!isMobile && (
                            <Button 
                                variant="ghost" 
                                size="icon" 
                                className="h-8 w-8 ml-1"
                                onClick={onClose} 
                                title="Close Chat"
                            >
                                <X className="size-4" />
                            </Button>
                        )}
                    </div>
                )}
            </div>

            <div className="relative flex-1">
                <div
                    ref={scrollContainerRef}
                    onScroll={handleScroll}
                    className={cn(
                        "h-full overflow-y-auto",
                        isMobile ? "p-3" : "p-4"
                    )}
                >
                {activeTab === 'chat' ? (
                    <div className="space-y-4">
                        {messages.length === 0 && (
                            <div className="flex flex-col items-center justify-center h-48 text-muted-foreground text-center">
                                <p className="text-sm">No messages yet</p>
                                <p className="text-xs">Start the conversation!</p>
                            </div>
                        )}
                        {messages
                            .filter(msg => {
                                if (filter === 'all') return true;
                                if (filter === 'messages') return msg.commentType !== 'transcript';
                                if (filter === 'captions') return msg.commentType === 'transcript';
                                return true;
                            })
                            .map((msg) => {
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
                                        {showCreateTaskAction && (
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                className={cn(
                                                    "h-4 w-4 p-0",
                                                    !isMobile && "opacity-0 group-hover:opacity-100 transition-opacity"
                                                )}
                                                title={createTaskActionTitle}
                                                disabled={!createTaskEnabled}
                                                onClick={() => {
                                                    if (!createTaskEnabled) return;
                                                    onCreateTaskFromMessage?.({
                                                        id: msg.id,
                                                        text: msg.text,
                                                        senderName: msg.senderName,
                                                        createdAt: msg.createdAt,
                                                        commentType: msg.commentType,
                                                    });
                                                }}
                                            >
                                                <ListTodo className="size-3" />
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

                                    <RichTextWithPreviews
                                        className="w-full"
                                        linkPreviews={msg.linkPreviews}
                                        previewClassName="mt-2 space-y-2"
                                        renderText={() => (
                                            <div
                                                className={cn(
                                                    "rounded-lg",
                                                    isMobile ? "px-2.5 py-1.5 text-sm" : "px-3 py-2 text-sm",
                                                    me
                                                        ? 'bg-primary text-primary-foreground'
                                                        : 'bg-muted'
                                                )}
                                            >
                                                <DiscordTimeText text={msg.text} />
                                            </div>
                                        )}
                                    />
                                    <div className="mt-2 w-full">
                                        <AttachmentList
                                            items={filesByCaptionId[msg.id] ?? []}
                                            compact
                                            showEmptyState={false}
                                        />
                                    </div>
                                </div>
                            </div>
                            );
                        })}
                        <div ref={scrollRef} />
                    </div>
                ) : (
                    <div className="space-y-3">
                        <div className="rounded-md border bg-muted/20 p-3 space-y-3">
                            <p className="text-xs text-muted-foreground">
                                Upload files here to share with everyone in the meeting.
                            </p>
                            <AttachmentPicker value={pendingAttachments} onChange={setPendingAttachments} />
                            <Button
                                className="w-full"
                                disabled={pendingAttachments.length === 0 || !meetingCode}
                                onClick={async () => {
                                    if (!meetingCode || pendingAttachments.length === 0) return;
                                    try {
                                        await attachFilesToContext({
                                            contextType: 'call_chat',
                                            contextId: meetingCode,
                                            fileIds: pendingAttachments.map((file) => file.id),
                                        });
                                        setPendingAttachments([]);
                                        await refreshContextFiles();
                                        toast.success("Files shared to meeting");
                                    } catch (error) {
                                        toast.error(
                                            error instanceof Error ? error.message : "Failed to share files",
                                        );
                                    }
                                }}
                            >
                                Upload To Meeting Files
                            </Button>
                        </div>
                        <div className="flex items-center justify-between">
                            <p className="text-xs text-muted-foreground">
                                Meeting files shared in this call.
                            </p>
                            <Button
                                variant="ghost"
                                size="sm"
                                className="h-7 text-xs"
                                onClick={() => void refreshContextFiles()}
                                disabled={filesLoading}
                            >
                                {filesLoading ? "Refreshing..." : "Refresh"}
                            </Button>
                        </div>
                        <AttachmentList
                            items={contextFiles.map((item) => item.file)}
                            emptyText="No files shared yet."
                        />
                    </div>
                )}
                </div>
                {activeTab === 'chat' && !isPinnedToBottom && (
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

            {!isRecordingBot && activeTab === 'chat' && (
                <div
                    className={cn(
                        "border-t border-border mt-auto shrink-0 bg-background",
                        isMobile ? "p-3" : "p-4"
                    )}
                    onClick={(e) => e.stopPropagation()}
                >
                    <>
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
                                <div className="relative flex-1 space-y-2">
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
                                    <AttachmentPicker
                                        value={pendingAttachments}
                                        onChange={setPendingAttachments}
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
                                <TimeInsertPopover onInsert={handleInsertTimeToken} />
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
                    </>
                </div>
            )}
        </div>
    );
}
