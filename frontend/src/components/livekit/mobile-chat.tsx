import type { CustomChatProps } from '@/types/chat';
import { CustomChat } from './custom-chat';
import { Sheet, SheetContent } from '@/components/ui/sheet';

interface MobileChatProps extends CustomChatProps {
    isOpen: boolean;
    onOpenChange: (open: boolean) => void;
}

export function MobileChat({ room, onClose, isOpen, onOpenChange }: MobileChatProps) {
    return (
        <Sheet open={isOpen} onOpenChange={onOpenChange} modal={false}>
            <SheetContent
                side="right"
                className="w-full sm:w-96 p-0 flex flex-col bg-background md:hidden"
            >
                <CustomChat room={room} onClose={onClose} />
            </SheetContent>
        </Sheet>
    );
}
