
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuCheckboxItem,
    DropdownMenuTrigger,
    DropdownMenuLabel,
    DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { ChevronUp, Loader2 } from "lucide-react";
import type { MediaDevice } from "@/hooks/use-device-manager";

interface DeviceSelectorMenuProps {
    kind: 'audioinput' | 'audiooutput' | 'videoinput';
    devices: MediaDevice[];
    selectedDeviceId: string | null;
    onSelect: (deviceId: string) => void;
    isLoading?: boolean;
    disabled?: boolean;
}

export function DeviceSelectorMenu({
    kind,
    devices,
    selectedDeviceId,
    onSelect,
    isLoading,
    disabled
}: DeviceSelectorMenuProps) {
    const getLabel = () => {
        switch (kind) {
            case 'audioinput': return 'Microphone';
            case 'audiooutput': return 'Speaker';
            case 'videoinput': return 'Camera';
        }
    };

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button
                    variant="ghost"
                    size="icon"
                    className="h-10 w-4 p-0 rounded-r-full rounded-l-none ml-[1px] hover:bg-muted data-[state=open]:bg-muted"
                    disabled={disabled}
                >
                    <ChevronUp className="h-3 w-3" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="center" side="top" className="w-auto max-w-[320px]">
                <DropdownMenuLabel>Select {getLabel()}</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {isLoading ? (
                    <div className="flex items-center gap-2 px-2 py-1.5 text-sm text-muted-foreground">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        <span>Loading...</span>
                    </div>
                ) : devices.length === 0 ? (
                    <div className="px-2 py-1.5 text-sm text-muted-foreground">
                        No devices found
                    </div>
                ) : (
                    devices.map((device) => (
                        <DropdownMenuCheckboxItem
                            key={device.deviceId}
                            checked={device.deviceId === selectedDeviceId}
                            onCheckedChange={() => onSelect(device.deviceId)}
                        >
                            <span className="truncate">
                                {device.label}
                            </span>
                        </DropdownMenuCheckboxItem>
                    ))
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
