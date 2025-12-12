import { ActiveCallsList } from '@/components/ActiveCallsList';

export default function ActiveCallsPage() {
    return (
        <>
            <div className="flex flex-1 flex-col gap-4 p-4 lg:p-8">
                <div className="flex items-center justify-between mb-6">
                    <div>
                        <h1 className="text-2xl font-bold tracking-tight mb-1">Active Meetings</h1>
                        <p className="text-muted-foreground">
                            Join ongoing discussions and collaborations.
                        </p>
                    </div>
                </div>

                <ActiveCallsList />
            </div>
        </>
    );
}
