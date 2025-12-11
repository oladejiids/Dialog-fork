import { motion, AnimatePresence } from 'framer-motion';
import { Button } from '@/components/ui/button';

export const REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '👏', '🎉', '👋'];

interface ReactionBarProps {
    isOpen: boolean;
    onReact: (emoji: string) => void;
    onClose: () => void;
}

export function ReactionBar({ isOpen, onReact, onClose }: ReactionBarProps) {
    if (!isOpen) return null;

    return (
        <AnimatePresence>
            <motion.div
                initial={{ opacity: 0, y: 10, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 10, scale: 0.95 }}
                transition={{ duration: 0.2 }}
                className="absolute bottom-20 left-1/2 -translate-x-1/2 bg-background/90 backdrop-blur-md border border-border rounded-full shadow-xl p-2 flex items-center gap-1 z-50"
            >
                {REACTION_EMOJIS.map((emoji) => (
                    <Button
                        key={emoji}
                        variant="ghost"
                        size="icon"
                        className="text-2xl hover:scale-125 transition-transform size-10 rounded-full"
                        onClick={() => {
                            onReact(emoji);
                            onClose();
                        }}
                    >
                        {emoji}
                    </Button>
                ))}
            </motion.div>
        </AnimatePresence>
    );
}
