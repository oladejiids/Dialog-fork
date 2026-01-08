import { formatDistanceToNow, format, differenceInMinutes, differenceInHours } from 'date-fns';

export function formatTimeAgo(date: string | Date): string {
    const d = typeof date === 'string' ? new Date(date) : date;
    return formatDistanceToNow(d, { addSuffix: true });
}

export function formatTime(date: string | Date): string {
    const d = typeof date === 'string' ? new Date(date) : date;
    return format(d, 'h:mm a');
}

export function formatDateTime(date: string | Date): string {
    const d = typeof date === 'string' ? new Date(date) : date;
    return format(d, 'MMM d, h:mm a');
}

export function formatMeetingDuration(startDate: string | Date): string {
    const start = typeof startDate === 'string' ? new Date(startDate) : startDate;
    const now = new Date();
    
    const totalMinutes = differenceInMinutes(now, start);
    const hours = differenceInHours(now, start);
    const minutes = totalMinutes % 60;
    
    if (hours > 0) {
        return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
    }
    
    return `${minutes}m`;
}
