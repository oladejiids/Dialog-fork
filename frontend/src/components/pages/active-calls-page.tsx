import { ActiveCallsList } from '@/components/ActiveCallsList';
import { Button } from '@/components/ui/button';
import { Plus, Calendar } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

export default function ActiveCallsPage() {
    const navigate = useNavigate();

    return (
        <>
            <div className="flex flex-1 flex-col gap-4 p-3 sm:p-4 lg:p-8">
                <div className="flex items-start sm:items-center justify-between mb-4 sm:mb-6 flex-col sm:flex-row gap-3 sm:gap-4">
                    <div>
                        <h1 className="text-xl sm:text-2xl font-bold tracking-tight mb-0.5 sm:mb-1">Active Meetings</h1>
                        <p className="text-xs sm:text-sm text-muted-foreground">
                            Join ongoing discussions and collaborations.
                        </p>
                    </div>
                    <div className="flex items-center gap-2 w-full sm:w-auto">
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => navigate('/calendar')}
                            className="gap-1.5 flex-1 sm:flex-initial text-xs"
                        >
                            <Calendar className="size-3.5" />
                            <span className="hidden xs:inline">Scheduled</span>
                            <span className="xs:hidden">Schedule</span>
                        </Button>
                        <Button
                            onClick={() => navigate('/calls')}
                            size="sm"
                            className="gap-1.5 flex-1 sm:flex-initial text-xs"
                        >
                            <Plus className="size-3.5" />
                            <span className="hidden xs:inline">New Meeting</span>
                            <span className="xs:hidden">New</span>
                        </Button>
                    </div>
                </div>

                <ActiveCallsList />
            </div>
        </>
    );
}
