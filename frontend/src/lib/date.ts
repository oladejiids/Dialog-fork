import { formatDistanceToNow } from 'date-fns';

export function formatTimeAgo(date: string | Date): string {
    const d = typeof date === 'string' ? new Date(date) : date;
    return formatDistanceToNow(d, { addSuffix: true });
}
