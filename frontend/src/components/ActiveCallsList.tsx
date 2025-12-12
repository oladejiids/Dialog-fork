import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiRequest } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Play, Users } from 'lucide-react';
import { formatTimeAgo } from '@/lib/date';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';


interface ActiveCall {
    id: string;
    meetingCode: string;
    roomName: string;
    projectSlug: string;
    title: string;
    startedAt: string;
    participants: number;
}

export function ActiveCallsList() {
    const navigate = useNavigate();
    const [calls, setCalls] = useState<ActiveCall[]>([]);
    const [loading, setLoading] = useState(true);

    const fetchActiveCalls = async () => {
        try {
            const data = await apiRequest<ActiveCall[]>('/calls/active');
            setCalls(data || []);
        } catch (error) {
            console.error('Failed to fetch active calls:', error);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchActiveCalls();
        // Poll every 10 seconds
        const interval = setInterval(fetchActiveCalls, 10000);
        return () => clearInterval(interval);
    }, []);

    if (loading) {
        return (
            <div className="flex h-[200px] w-full items-center justify-center rounded-lg border border-dashed bg-card/50">
                <div className="flex flex-col items-center gap-2 text-muted-foreground">
                    <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
                    <p className="text-sm">Loading active meetings...</p>
                </div>
            </div>
        );
    }

    if (!calls || calls.length === 0) {
        return (
            <div className="flex h-[300px] w-full flex-col items-center justify-center gap-4 rounded-lg border border-dashed bg-card/50 p-8 text-center animate-in fade-in-50">
                <div className="flex h-16 w-16 items-center justify-center rounded-full bg-muted/50">
                    <Play className="h-8 w-8 text-muted-foreground/50 ml-1" />
                </div>
                <div className="max-w-[300px] space-y-1">
                    <h3 className="font-semibold text-lg">No active meetings</h3>
                    <p className="text-sm text-muted-foreground">
                        There are no ongoing calls at the moment. Start a new meeting to collaborate with your team.
                    </p>
                </div>
                <Button
                    onClick={() => navigate('/calls')}
                    variant="default"
                    className="mt-2"
                >
                    Start a Meeting
                </Button>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {calls.map((call) => (
                    <Card key={call.id} className="group relative overflow-hidden border-border/50 bg-card/50 transition-all hover:bg-card hover:border-border hover:shadow-md">
                        <div className="p-6 flex flex-col justify-between h-full gap-4">
                            <div className="space-y-4">
                                <div className="space-y-1">
                                    <h3 className="font-semibold text-lg leading-none tracking-tight truncate pr-8">
                                        {call.title || "Untitled Meeting"}
                                    </h3>
                                    <p className="text-sm text-muted-foreground">
                                        Started {formatTimeAgo(call.startedAt)}
                                    </p>
                                </div>

                                <div className="flex items-center gap-2">
                                    <div className="flex -space-x-2 overflow-hidden">
                                        {Array.from({ length: Math.min(call.participants, 3) }).map((_, i) => (
                                            <Avatar key={i} className="inline-block size-6 ring-2 ring-background">
                                                <AvatarFallback className="bg-primary/10 text-[10px] text-primary">
                                                    U{i + 1}
                                                </AvatarFallback>
                                            </Avatar>
                                        ))}
                                        {call.participants > 3 && (
                                            <div className="flex size-6 items-center justify-center rounded-full ring-2 ring-background bg-muted text-[10px] font-medium">
                                                +{call.participants - 3}
                                            </div>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground bg-muted/50 px-2 py-0.5 rounded-full">
                                        <Users className="size-3" />
                                        <span>{call.participants}</span>
                                    </div>
                                </div>
                            </div>

                            <Button
                                className="w-full bg-white text-black hover:bg-white/90 font-medium group-hover:translate-y-0 transition-all"
                                onClick={() => navigate(`/live-call/${call.meetingCode || call.id}`)}
                            >
                                <Play className="size-3.5 mr-2 fill-current" />
                                Join Meeting
                            </Button>
                        </div>
                    </Card>
                ))}
            </div>
        </div>
    );
}
