import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiRequest } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Play, Users, Clock, Folder } from 'lucide-react';
import { formatTime, formatMeetingDuration } from '@/lib/date';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';


interface ActiveCall {
    id: string;
    meetingCode: string;
    roomName: string;
    projectSlug: string;
    title: string;
    startedAt: string;
    participants: number;
}

interface ActiveParticipant {
    userId?: string;
    displayName: string;
    identity: string;
}

export function ActiveCallsList() {
    const navigate = useNavigate();
    const [calls, setCalls] = useState<ActiveCall[]>([]);
    const [loading, setLoading] = useState(true);
    const [participantsMap, setParticipantsMap] = useState<Record<string, ActiveParticipant[]>>({});
    const [loadingParticipants, setLoadingParticipants] = useState<Record<string, boolean>>({});

    const fetchActiveCalls = async () => {
        try {
            const data = await apiRequest<ActiveCall[]>('/calls/active');
            console.log('[ActiveCallsList] Fetched active calls from backend:', data);
            
            // Don't overwrite live participant counts we already fetched from LiveKit
            setCalls(prevCalls => {
                if (prevCalls.length === 0) {
                    return data || [];
                }
                
                // Merge: keep live participant counts if we have them
                return (data || []).map(newCall => {
                    const existingCall = prevCalls.find(c => c.id === newCall.id);
                    if (existingCall && participantsMap[newCall.id]) {
                        console.log(`[ActiveCallsList] Preserving live count for ${newCall.id}: ${participantsMap[newCall.id].length} (backend said ${newCall.participants})`);
                        return { ...newCall, participants: participantsMap[newCall.id].length };
                    }
                    return newCall;
                });
            });
        } catch (error) {
            console.error('Failed to fetch active calls:', error);
        } finally {
            setLoading(false);
        }
    };

    const fetchParticipants = async (callId: string) => {
        if (loadingParticipants[callId] || participantsMap[callId]) {
            console.log(`[ActiveCallsList] Skipping fetch - already have participants for ${callId}`);
            return;
        }

        console.log(`[ActiveCallsList] Fetching live participants from LiveKit for call: ${callId}`);
        setLoadingParticipants(prev => ({ ...prev, [callId]: true }));
        try {
            const data = await apiRequest<ActiveParticipant[]>(`/calls/${callId}/active-participants`);
            console.log(`[ActiveCallsList] Got ${data?.length || 0} participants from LiveKit:`, data);
            
            setParticipantsMap(prev => ({ ...prev, [callId]: data || [] }));
            
            // Update the call's participant count with live data from LiveKit
            setCalls(prevCalls => {
                const updated = prevCalls.map(call => 
                    call.id === callId 
                        ? { ...call, participants: data?.length || 0 }
                        : call
                );
                console.log(`[ActiveCallsList] Updated call ${callId} participant count to ${data?.length || 0}`);
                return updated;
            });
        } catch (error) {
            console.error('Failed to fetch participants:', error);
        } finally {
            setLoadingParticipants(prev => ({ ...prev, [callId]: false }));
        }
    };

    useEffect(() => {
        fetchActiveCalls();
        // Poll every 10 seconds for call list and participant counts
        const interval = setInterval(fetchActiveCalls, 10000);
        return () => clearInterval(interval);
    }, []);

    // Force re-render every minute to update durations
    useEffect(() => {
        const durationInterval = setInterval(() => {
            setCalls(prevCalls => [...prevCalls]);
        }, 60000); // Update every minute
        return () => clearInterval(durationInterval);
    }, []);

    if (loading) {
        return (
            <div className="flex h-[150px] w-full items-center justify-center rounded-lg border border-dashed bg-card/50">
                <div className="flex flex-col items-center gap-2 text-muted-foreground">
                    <div className="h-6 w-6 animate-spin rounded-full border-3 border-primary border-t-transparent" />
                    <p className="text-xs">Loading meetings...</p>
                </div>
            </div>
        );
    }

    if (!calls || calls.length === 0) {
        return (
            <div className="flex h-[200px] w-full flex-col items-center justify-center gap-3 rounded-lg border border-dashed bg-card/50 p-6 text-center animate-in fade-in-50">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted/50">
                    <Play className="h-6 w-6 text-muted-foreground/50 ml-0.5" />
                </div>
                <div className="max-w-[280px] space-y-1">
                    <h3 className="font-semibold text-base">No active meetings</h3>
                    <p className="text-xs text-muted-foreground">
                        Start a new meeting to collaborate with your team.
                    </p>
                </div>
                <Button
                    onClick={() => navigate('/calls')}
                    size="sm"
                    className="mt-1"
                >
                    Start a Meeting
                </Button>
            </div>
        );
    }

    return (
        <div className="space-y-4">
            <div className="grid gap-3 grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {calls.map((call) => (
                    <Card key={call.id} className="group relative overflow-hidden border-border/50 bg-card/50 transition-all hover:bg-card hover:border-border hover:shadow-md">
                        <div className="p-4 flex flex-col justify-between h-full gap-3">
                            <div className="space-y-3">
                                <div className="space-y-1.5">
                                    <h3 className="font-semibold text-base leading-tight tracking-tight truncate pr-2">
                                        {call.title || "Untitled Meeting"}
                                    </h3>
                                    <div className="flex flex-col gap-1.5 text-xs">
                                        <div className="flex items-center gap-1.5 text-muted-foreground">
                                            <Clock className="size-3 flex-shrink-0" />
                                            <span>Started {formatTime(call.startedAt)}</span>
                                            <Badge variant="secondary" className="text-[10px] font-normal px-1.5 py-0 h-4 ml-auto">
                                                {formatMeetingDuration(call.startedAt)}
                                            </Badge>
                                        </div>
                                        {call.projectSlug && (
                                            <div className="flex items-center gap-1.5 text-muted-foreground">
                                                <Folder className="size-3 flex-shrink-0" />
                                                <span className="truncate text-[11px]">{call.projectSlug}</span>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                <div className="flex items-center gap-2">
                                    <Popover>
                                        <PopoverTrigger asChild>
                                            <button
                                                className="flex -space-x-1.5 overflow-hidden hover:opacity-80 transition-opacity cursor-pointer"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    fetchParticipants(call.id);
                                                }}
                                            >
                                                {participantsMap[call.id] ? (
                                                    participantsMap[call.id].slice(0, 3).map((participant) => {
                                                        const initials = participant.displayName
                                                            .split(' ')
                                                            .map(n => n[0])
                                                            .join('')
                                                            .toUpperCase()
                                                            .slice(0, 2);
                                                        return (
                                                            <Avatar key={participant.identity} className="inline-block size-5 ring-2 ring-background">
                                                                <AvatarFallback className="bg-primary/10 text-[9px] text-primary">
                                                                    {initials}
                                                                </AvatarFallback>
                                                            </Avatar>
                                                        );
                                                    })
                                                ) : (
                                                    Array.from({ length: Math.min(call.participants, 3) }).map((_, i) => (
                                                        <Avatar key={i} className="inline-block size-5 ring-2 ring-background">
                                                            <AvatarFallback className="bg-primary/10 text-[9px] text-primary">
                                                                <Users className="size-2.5" />
                                                            </AvatarFallback>
                                                        </Avatar>
                                                    ))
                                                )}
                                                {call.participants > 3 && (
                                                    <div className="flex size-5 items-center justify-center rounded-full ring-2 ring-background bg-muted text-[9px] font-medium">
                                                        +{call.participants - 3}
                                                    </div>
                                                )}
                                            </button>
                                        </PopoverTrigger>
                                        <PopoverContent className="w-56 p-2.5" align="start" side="top">
                                            <div className="space-y-1.5">
                                                <h4 className="font-semibold text-xs">Active Participants</h4>
                                                {loadingParticipants[call.id] ? (
                                                    <div className="flex items-center justify-center py-3">
                                                        <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                                                    </div>
                                                ) : participantsMap[call.id] ? (
                                                    <div className="space-y-1.5 max-h-48 overflow-y-auto">
                                                        {participantsMap[call.id].map((participant) => {
                                                            const initials = participant.displayName
                                                                .split(' ')
                                                                .map(n => n[0])
                                                                .join('')
                                                                .toUpperCase()
                                                                .slice(0, 2);
                                                            return (
                                                                <div key={participant.identity} className="flex items-center gap-2 py-0.5">
                                                                    <Avatar className="size-6">
                                                                        <AvatarFallback className="bg-primary/10 text-[10px] text-primary">
                                                                            {initials}
                                                                        </AvatarFallback>
                                                                    </Avatar>
                                                                    <span className="text-xs truncate">{participant.displayName}</span>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                ) : (
                                                    <p className="text-[10px] text-muted-foreground py-1.5">
                                                        Click to load
                                                    </p>
                                                )}
                                            </div>
                                        </PopoverContent>
                                    </Popover>
                                    <div className="flex items-center gap-1 text-[11px] text-muted-foreground bg-muted/50 px-1.5 py-0.5 rounded-full">
                                        <Users className="size-2.5" />
                                        <span>{call.participants}</span>
                                    </div>
                                </div>
                            </div>

                            <Button
                                size="sm"
                                className="w-full bg-white text-black hover:bg-white/90 font-medium h-8 text-xs"
                                onClick={() => navigate(`/live-call/${call.meetingCode || call.id}`)}
                            >
                                <Play className="size-3 mr-1.5 fill-current" />
                                Join Meeting
                            </Button>
                        </div>
                    </Card>
                ))}
            </div>
        </div>
    );
}
