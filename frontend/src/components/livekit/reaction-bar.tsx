import { motion, AnimatePresence } from 'framer-motion';
import { Button } from '@/components/ui/button';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';
import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export const REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '👏', '🎉', '👋'];

interface ReactionBarProps {
    isOpen: boolean;
    onReact: (emoji: string) => void;
    onClose: () => void;
}

export function ReactionBar({ isOpen, onReact, onClose }: ReactionBarProps) {
    const isMobile = useIsMobile();
    const containerRef = useRef<HTMLDivElement>(null);
    const scrollRef = useRef<HTMLDivElement>(null);
    const [canScrollLeft, setCanScrollLeft] = useState(false);
    const [canScrollRight, setCanScrollRight] = useState(false);
    
    useEffect(() => {
        if (!isOpen) return;

        const handleClickOutside = (event: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
                onClose();
            }
        };

        const handleEscape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                onClose();
            }
        };

        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('keydown', handleEscape);

        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('keydown', handleEscape);
        };
    }, [isOpen, onClose]);

    const checkScrollability = () => {
        if (!scrollRef.current || !isMobile) return;
        const { scrollLeft, scrollWidth, clientWidth } = scrollRef.current;
        setCanScrollLeft(scrollLeft > 0);
        setCanScrollRight(scrollLeft < scrollWidth - clientWidth - 1);
    };

    useEffect(() => {
        if (!isOpen || !isMobile) return;
        
        checkScrollability();
        
        const scrollElement = scrollRef.current;
        if (scrollElement) {
            scrollElement.addEventListener('scroll', checkScrollability);
            window.addEventListener('resize', checkScrollability);
            
            return () => {
                scrollElement.removeEventListener('scroll', checkScrollability);
                window.removeEventListener('resize', checkScrollability);
            };
        }
    }, [isOpen, isMobile]);
    
    if (!isOpen) return null;

    return (
        <AnimatePresence>
            {isMobile && (
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.2 }}
                    className="fixed inset-0 bg-black/20 z-40"
                    onClick={onClose}
                />
            )}
            <motion.div
                ref={containerRef}
                initial={{ opacity: 0, y: isMobile ? 20 : 10, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: isMobile ? 20 : 10, scale: 0.95 }}
                transition={{ duration: 0.2 }}
                className={cn(
                    "absolute bg-background/95 backdrop-blur-md border border-border shadow-2xl z-50",
                    isMobile
                        ? "bottom-24 left-2 right-2 rounded-2xl p-3"
                        : "bottom-20 left-1/2 -translate-x-1/2 rounded-full p-2"
                )}
            >
                {isMobile ? (
                    <div className="relative -mx-3">
                        {canScrollLeft && (
                            <div className="absolute left-0 top-0 bottom-0 w-12 bg-gradient-to-r from-background/95 via-background/80 to-transparent pointer-events-none z-10 flex items-center pl-2">
                                <ChevronLeft className="size-5 text-foreground/60" />
                            </div>
                        )}
                        {canScrollRight && (
                            <div className="absolute right-0 top-0 bottom-0 w-12 bg-gradient-to-l from-background/95 via-background/80 to-transparent pointer-events-none z-10 flex items-center justify-end pr-2">
                                <ChevronRight className="size-5 text-foreground/60" />
                            </div>
                        )}
                        <div 
                            ref={scrollRef}
                            className="flex items-center gap-3 overflow-x-auto pb-1 px-3 scrollbar-hide" 
                            style={{ WebkitOverflowScrolling: 'touch' }}
                        >
                            {REACTION_EMOJIS.map((emoji) => (
                                <Button
                                    key={emoji}
                                    variant="ghost"
                                    size="icon"
                                    className="text-3xl active:scale-110 transition-transform size-14 rounded-full touch-manipulation flex-shrink-0"
                                    onClick={() => {
                                        onReact(emoji);
                                        onClose();
                                    }}
                                >
                                    {emoji}
                                </Button>
                            ))}
                        </div>
                    </div>
                ) : (
                    <div className="flex items-center gap-1">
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
                    </div>
                )}
            </motion.div>
        </AnimatePresence>
    );
}
