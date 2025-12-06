import type { CustomChatProps } from '@/types/chat';
import { CustomChat } from './custom-chat';
import { cn } from '@/lib/utils';

interface DesktopChatProps extends CustomChatProps {
    isOpen: boolean;
}

export function DesktopChat({ room, onClose, isOpen }: DesktopChatProps) {
    if (!isOpen) return null;
    
    return (
        <div
            className={cn(
                "h-full w-[360px] bg-background border-l border-border transition-all duration-300 ease-in-out hidden md:block absolute right-0 top-0 z-30"
            )}
        >
            <CustomChat room={room} onClose={onClose} />
        </div>
    );
}
