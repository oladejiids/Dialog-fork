"use client"

import * as React from "react"
import * as AlertDialogPrimitive from "@radix-ui/react-alert-dialog"

import { cn } from "@/lib/utils"
import { buttonVariants } from "@/components/ui/button"

const AlertDialog = AlertDialogPrimitive.Root

const AlertDialogTrigger = AlertDialogPrimitive.Trigger

const AlertDialogPortal = AlertDialogPrimitive.Portal

const AlertDialogOverlay = React.forwardRef<
    React.ElementRef<typeof AlertDialogPrimitive.Overlay>,
    React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Overlay>
>(({ className, onClick, ...props }, ref) => (
    <AlertDialogPrimitive.Overlay
        className={cn(
            "fixed inset-0 z-50 bg-black/80 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 cursor-pointer",
            className
        )}
        onClick={onClick}
        {...props}
        ref={ref}
    />
))
AlertDialogOverlay.displayName = AlertDialogPrimitive.Overlay.displayName

const AlertDialogContent = React.forwardRef<
    React.ElementRef<typeof AlertDialogPrimitive.Content>,
    React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Content> & {
        mobileAsSheet?: boolean;
    }
>(({ className, mobileAsSheet = true, children, ...props }, ref) => {
    const [isMobile, setIsMobile] = React.useState(false);
    const contentRef = React.useRef<HTMLDivElement>(null);
    const overlayRef = React.useRef<HTMLDivElement>(null);
    
    React.useEffect(() => {
        const checkMobile = () => setIsMobile(window.innerWidth < 768);
        checkMobile();
        window.addEventListener('resize', checkMobile);
        return () => window.removeEventListener('resize', checkMobile);
    }, []);
    
    React.useEffect(() => {
        if (!isMobile || !mobileAsSheet) return;
        if (!contentRef.current) return;
        
        const handleClickOutside = (e: MouseEvent | TouchEvent) => {
            const target = e.target as HTMLElement;
            const content = contentRef.current;
            
            if (!content) return;
            
            // Check if click is outside the content area
            if (target && !content.contains(target)) {
                // Check if click is on the overlay
                const overlay = overlayRef.current;
                if (overlay && (overlay === target || overlay.contains(target))) {
                    const cancelButton = content.querySelector('[data-radix-alert-dialog-cancel]') as HTMLElement;
                    if (cancelButton) {
                        e.preventDefault();
                        e.stopPropagation();
                        cancelButton.click();
                    }
                }
            }
        };
        
        // Use both mousedown and touchstart for better mobile support
        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('touchstart', handleClickOutside);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('touchstart', handleClickOutside);
        };
    }, [isMobile, mobileAsSheet]);
    
    if (isMobile && mobileAsSheet) {
        return (
            <AlertDialogPortal>
                <AlertDialogOverlay 
                    ref={overlayRef}
                    className="bg-black/60 backdrop-blur-sm"
                    onClick={(e) => {
                        // Direct overlay click handler
                        const content = contentRef.current;
                        if (content && !content.contains(e.target as Node)) {
                            const cancelButton = content.querySelector('[data-radix-alert-dialog-cancel]') as HTMLElement;
                            if (cancelButton) {
                                cancelButton.click();
                            }
                        }
                    }}
                />
                <AlertDialogPrimitive.Content
                    ref={(node) => {
                        if (typeof ref === 'function') {
                            ref(node);
                        } else if (ref) {
                            ref.current = node;
                        }
                        contentRef.current = node;
                    }}
                    className={cn(
                        "fixed bottom-0 left-0 right-0 z-50 flex flex-col w-full border-t border-border bg-background shadow-2xl duration-300 ease-out data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom rounded-t-3xl max-h-[92vh] overflow-hidden",
                        className
                    )}
                    {...props}
                >
                    <div className="flex-shrink-0 pt-3 pb-2 px-6">
                        <div className="mx-auto w-12 h-1.5 rounded-full bg-muted-foreground/40" />
                    </div>
                    <div className="flex-1 overflow-y-auto overscroll-contain px-6 pb-6">
                        {children}
                    </div>
                </AlertDialogPrimitive.Content>
            </AlertDialogPortal>
        );
    }
    
    return (
        <AlertDialogPortal>
            <AlertDialogOverlay />
            <AlertDialogPrimitive.Content
                ref={ref}
                className={cn(
                    "fixed left-[50%] top-[50%] z-50 grid w-full max-w-lg translate-x-[-50%] translate-y-[-50%] gap-4 border bg-background p-6 shadow-lg duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%] sm:rounded-lg",
                    className
                )}
                {...props}
            >
                <div ref={contentRef}>
                    {children}
                </div>
            </AlertDialogPrimitive.Content>
        </AlertDialogPortal>
    );
})
AlertDialogContent.displayName = AlertDialogPrimitive.Content.displayName

const AlertDialogHeader = ({
    className,
    ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
    <div
        className={cn(
            "flex flex-col space-y-2 sm:space-y-1.5 text-left pb-4",
            className
        )}
        {...props}
    />
)
AlertDialogHeader.displayName = "AlertDialogHeader"

const AlertDialogFooter = ({
    className,
    ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
    <div
        className={cn(
            "flex flex-col gap-3 sm:flex-row sm:justify-end sm:space-x-2 sm:gap-0 pt-4 border-t border-border/50 mt-4",
            className
        )}
        {...props}
    />
)
AlertDialogFooter.displayName = "AlertDialogFooter"

const AlertDialogTitle = React.forwardRef<
    React.ElementRef<typeof AlertDialogPrimitive.Title>,
    React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Title>
>(({ className, ...props }, ref) => (
    <AlertDialogPrimitive.Title
        ref={ref}
        className={cn("text-xl sm:text-lg font-semibold leading-tight", className)}
        {...props}
    />
))
AlertDialogTitle.displayName = AlertDialogPrimitive.Title.displayName

const AlertDialogDescription = React.forwardRef<
    React.ElementRef<typeof AlertDialogPrimitive.Description>,
    React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Description>
>(({ className, ...props }, ref) => (
    <AlertDialogPrimitive.Description
        ref={ref}
        className={cn("text-base sm:text-sm text-muted-foreground leading-relaxed", className)}
        {...props}
    />
))
AlertDialogDescription.displayName =
    AlertDialogPrimitive.Description.displayName

const AlertDialogAction = React.forwardRef<
    React.ElementRef<typeof AlertDialogPrimitive.Action>,
    React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Action>
>(({ className, ...props }, ref) => (
    <AlertDialogPrimitive.Action
        ref={ref}
        className={cn(
            buttonVariants(), 
            "w-full sm:w-auto h-12 sm:h-9 text-base sm:text-sm font-semibold rounded-xl sm:rounded-md shadow-sm active:scale-[0.98] transition-transform touch-manipulation",
            className
        )}
        {...props}
    />
))
AlertDialogAction.displayName = AlertDialogPrimitive.Action.displayName

const AlertDialogCancel = React.forwardRef<
    React.ElementRef<typeof AlertDialogPrimitive.Cancel>,
    React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Cancel>
>(({ className, ...props }, ref) => (
    <AlertDialogPrimitive.Cancel
        ref={ref}
        className={cn(
            buttonVariants({ variant: "ghost" }),
            "w-full sm:w-auto h-12 sm:h-9 text-base sm:text-sm rounded-xl sm:rounded-md active:scale-[0.98] transition-transform touch-manipulation text-muted-foreground hover:text-foreground",
            className
        )}
        {...props}
    />
))
AlertDialogCancel.displayName = AlertDialogPrimitive.Cancel.displayName

export {
    AlertDialog,
    AlertDialogPortal,
    AlertDialogOverlay,
    AlertDialogTrigger,
    AlertDialogContent,
    AlertDialogHeader,
    AlertDialogFooter,
    AlertDialogTitle,
    AlertDialogDescription,
    AlertDialogAction,
    AlertDialogCancel,
}
