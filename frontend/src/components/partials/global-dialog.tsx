import { useState, useEffect } from "react";
import { useDialog } from "@/context/DialogContext";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function GlobalDialog() {
  const { state, close } = useDialog();
  const [promptValue, setPromptValue] = useState("");

  useEffect(() => {
    if (state.isOpen && state.type === "prompt") {
      setPromptValue(state.defaultValue || "");
    }
  }, [state.isOpen, state.type, state.defaultValue]);

  if (!state.isOpen) return null;

  if (state.type === "alert" || state.type === "confirm") {
    return (
      <AlertDialog open={state.isOpen} onOpenChange={(open) => !open && close(false)}>
        <AlertDialogContent className="bg-[#0A0A0A] border-[#1f1f23] text-white">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-white">
              {state.title || (state.type === "confirm" ? "Confirm" : "Alert")}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground whitespace-pre-wrap">
              {state.message}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            {state.type === "confirm" && (
              <AlertDialogCancel
                onClick={() => close(false)}
                className="bg-transparent border-white/10 text-white hover:bg-white/5 hover:text-white"
              >
                {state.cancelText || "Cancel"}
              </AlertDialogCancel>
            )}
            <AlertDialogAction
              onClick={() => close(true)}
              className={
                state.variant === "destructive"
                  ? "bg-red-600 hover:bg-red-700 text-white border-none"
                  : "bg-white text-black hover:bg-[#E8E8E8] border-none"
              }
            >
              {state.confirmText || "OK"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    );
  }

  if (state.type === "prompt") {
    return (
      <Dialog open={state.isOpen} onOpenChange={(open) => !open && close(null)}>
        <DialogContent className="bg-[#0A0A0A] border-[#1f1f23] text-white">
          <DialogHeader>
            <DialogTitle className="text-white">
              {state.title || "Prompt"}
            </DialogTitle>
            <DialogDescription className="text-muted-foreground">
              {state.message}
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <Input
              value={promptValue}
              onChange={(e) => setPromptValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") close(promptValue);
              }}
              autoFocus
              className="bg-[#141414] border-white/10 text-white focus:ring-white/5"
            />
          </div>
          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => close(null)}
              className="text-muted-foreground hover:text-white hover:bg-white/5"
            >
              {state.cancelText || "Cancel"}
            </Button>
            <Button
              onClick={() => close(promptValue)}
              className="bg-white text-black hover:bg-[#E8E8E8]"
            >
              {state.confirmText || "OK"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return null;
}
