import { useState, useEffect } from 'react';
import { Settings, Mic, Video, Volume2, Loader2, Check, RotateCw, AlertCircle } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { useDeviceManager } from '@/hooks/use-device-manager';
import { Room, Track } from 'livekit-client';
import { toast } from 'sonner';

interface DeviceSettingsProps {
  room: Room | null;
  trigger?: React.ReactNode;
}

export function DeviceSettings({ room, trigger }: DeviceSettingsProps) {
  const [open, setOpen] = useState(false);
  const [isSwitching, setIsSwitching] = useState(false);

  const {
    audioInputDevices,
    audioOutputDevices,
    videoInputDevices,
    selectedAudioInputId,
    selectedAudioOutputId,
    selectedVideoInputId,
    currentFacingMode,
    isLoading,
    error,
    cameraPermissionDenied,
    microphonePermissionDenied,
    switchAudioInput,
    switchAudioOutput,
    switchVideoInput,
    switchCameraFacingMode,
    enumerateDevices,
    useFacingMode,
    supportsSinkId,
  } = useDeviceManager({ room, autoSelectDefault: true });

  // Re-enumerate devices when dialog opens
  useEffect(() => {
    if (open) {
      enumerateDevices();
    }
  }, [open, enumerateDevices]);

  // Force re-enumeration after camera switch to sync state
  useEffect(() => {
    if (!open || isSwitching) return;
    
    const timeoutId = setTimeout(() => {
      enumerateDevices();
    }, 500);
    
    return () => clearTimeout(timeoutId);
  }, [currentFacingMode, selectedVideoInputId, open, isSwitching, enumerateDevices]);

  const handleAudioInputChange = async (deviceId: string) => {
    if (deviceId === selectedAudioInputId) return;

    setIsSwitching(true);
    const deviceName = audioInputDevices.find(d => d.deviceId === deviceId)?.label || 'device';
    const action = room ? 'Switching to' : 'Selecting';
    toast.loading(`${action} ${deviceName}...`, { id: 'audio-input-switch' });
    
    try {
      await switchAudioInput(deviceId);
      const successMsg = room ? 'Microphone switched' : 'Microphone selected';
      toast.success(successMsg, { id: 'audio-input-switch' });
    } catch (err) {
      const errorMsg = room ? 'Failed to switch microphone' : 'Failed to select microphone';
      toast.error(errorMsg, { id: 'audio-input-switch' });
      console.error(err);
    } finally {
      setIsSwitching(false);
    }
  };

  const handleAudioOutputChange = async (deviceId: string) => {
    if (deviceId === selectedAudioOutputId) return;

    setIsSwitching(true);
    const deviceName = audioOutputDevices.find(d => d.deviceId === deviceId)?.label || 'device';
    const action = room ? 'Switching to' : 'Selecting';
    toast.loading(`${action} ${deviceName}...`, { id: 'audio-output-switch' });
    
    try {
      await switchAudioOutput(deviceId);
      const successMsg = room ? 'Speaker switched' : 'Speaker selected';
      toast.success(successMsg, { id: 'audio-output-switch' });
    } catch (err) {
      const errorMsg = room ? 'Failed to switch speaker' : 'Failed to select speaker';
      toast.error(errorMsg, { id: 'audio-output-switch' });
      console.error(err);
    } finally {
      setIsSwitching(false);
    }
  };


  const handleCameraChange = async (deviceId: string) => {
    if (isSwitching || !deviceId) return;

    const device = videoInputDevices.find(d => d.deviceId === deviceId);
    if (!device) {
      console.error('[DeviceSettings] Camera device not found:', deviceId);
      return;
    }

    setIsSwitching(true);
    const deviceName = device.label;
    const action = room ? 'Switching to' : 'Selecting';
    toast.loading(`${action} ${deviceName}...`, { id: 'camera-switch' });
    
    try {
      if (useFacingMode) {
        const label = device.label.toLowerCase();
        const isFront = label.includes('front') || label.includes('user');
        const facingMode = isFront ? 'user' : 'environment';
        
        if (facingMode === currentFacingMode) {
          toast.dismiss('camera-switch');
          setIsSwitching(false);
          return;
        }

        await switchCameraFacingMode(facingMode);
        
        await new Promise(resolve => setTimeout(resolve, 400));
        
        if (room) {
          const localParticipant = room.localParticipant;
          if (localParticipant) {
            let retryCount = 0;
            const maxRetries = 3;
            
            while (retryCount < maxRetries) {
              const cameraPublication = localParticipant.getTrackPublication(Track.Source.Camera);
              const trackSettings = cameraPublication?.track?.mediaStreamTrack?.getSettings();
              const actualFacingMode = trackSettings?.facingMode === 'user' ? 'user' : 'environment';
              
              if (actualFacingMode === facingMode && cameraPublication?.track) {
                break;
              }
              
              if (retryCount < maxRetries - 1) {
                console.warn('[DeviceSettings] Facing mode mismatch, retrying...');
                await new Promise(resolve => setTimeout(resolve, 300));
                await switchCameraFacingMode(facingMode);
                await new Promise(resolve => setTimeout(resolve, 300));
              } else {
                console.error('[DeviceSettings] Camera switch failed after', maxRetries, 'attempts');
                throw new Error(`Failed to switch camera: expected ${facingMode}, got ${actualFacingMode}`);
              }
              
              retryCount++;
            }
          } else {
            console.warn('[DeviceSettings] No local participant found after camera switch');
          }
        }
        
        await new Promise(resolve => setTimeout(resolve, 100));
        await enumerateDevices();
        
        const successMsg = room ? `Switched to ${deviceName}` : `${deviceName} selected`;
        toast.success(successMsg, { id: 'camera-switch' });
      } else {
        if (deviceId === selectedVideoInputId) {
          toast.dismiss('camera-switch');
          setIsSwitching(false);
          return;
        }

        await switchVideoInput(deviceId);
        
        await new Promise(resolve => setTimeout(resolve, 200));
        await enumerateDevices();
        
        const successMsg = room ? `Switched to ${deviceName}` : `${deviceName} selected`;
        toast.success(successMsg, { id: 'camera-switch' });
      }
    } catch (err) {
      const errorMsg = room ? 'Failed to switch camera' : 'Failed to select camera';
      toast.error(errorMsg, { id: 'camera-switch' });
      console.error('[DeviceSettings] Camera switch error:', err);
    } finally {
      setIsSwitching(false);
    }
  };

  const getGroupedCameras = () => {
    const frontCameras = videoInputDevices.filter(d => {
      const label = d.label.toLowerCase();
      return label.includes('front') || label.includes('user');
    });
    
    const backCameras = videoInputDevices.filter(d => {
      const label = d.label.toLowerCase();
      return label.includes('back') || label.includes('environment') || label.includes('rear');
    });
    
    const otherCameras = videoInputDevices.filter(d => 
      !frontCameras.includes(d) && !backCameras.includes(d)
    );

    return { frontCameras, backCameras, otherCameras };
  };

  const getSelectedCameraValue = () => {
    if (useFacingMode) {
      const { frontCameras, backCameras } = getGroupedCameras();
      const validFrontCameras = frontCameras.filter(d => d.deviceId && d.deviceId !== '');
      const validBackCameras = backCameras.filter(d => d.deviceId && d.deviceId !== '');
      if (currentFacingMode === 'user' && validFrontCameras.length > 0) {
        return validFrontCameras[0].deviceId;
      }
      if (currentFacingMode === 'environment' && validBackCameras.length > 0) {
        return validBackCameras[0].deviceId;
      }
      return undefined;
    }
    return selectedVideoInputId && selectedVideoInputId !== '' ? selectedVideoInputId : undefined;
  };

  const defaultTrigger = (
    <Button
      variant="ghost"
      size="icon"
      className="rounded-full size-10 hover:bg-muted"
      title="Device settings"
    >
      <Settings className="size-5" />
    </Button>
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger || defaultTrigger}
      </DialogTrigger>
      <DialogContent mobileAsSheet={true} className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Settings className="size-5" />
            Device Settings
          </DialogTitle>
          <DialogDescription>
            Select your audio and video devices for this meeting
          </DialogDescription>
        </DialogHeader>

        {error && (
          <div className="rounded-md border border-destructive bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </div>
        )}

        <div className="space-y-6 py-4">
          <div className="space-y-2">
            <Label className="flex items-center gap-2 text-base">
              <Mic className="size-4" />
              Microphone
            </Label>
            {isLoading ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" />
                Loading devices...
              </div>
            ) : microphonePermissionDenied ? (
              <div className="flex items-center gap-2 rounded-md border border-yellow-500/30 bg-yellow-500/5 px-3 py-2 text-sm">
                <AlertCircle className="h-4 w-4 text-yellow-600 dark:text-yellow-400 shrink-0" />
                <span className="text-yellow-700 dark:text-yellow-300">
                  Microphone permission denied. Enable access in browser settings.
                </span>
              </div>
            ) : audioInputDevices.length === 0 ? (
              <div className="text-sm text-muted-foreground">
                No microphones found
              </div>
            ) : selectedAudioInputId ? (
              <Select
                value={selectedAudioInputId}
                onValueChange={handleAudioInputChange}
                disabled={isSwitching}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select microphone" />
                </SelectTrigger>
                <SelectContent>
                  {audioInputDevices
                    .filter(device => device.deviceId && device.deviceId !== '')
                    .map((device) => (
                      <SelectItem key={device.deviceId} value={device.deviceId}>
                        <div className="flex items-center gap-2">
                          {device.label}
                          {device.deviceId === selectedAudioInputId && (
                            <Check className="size-3 text-primary" />
                          )}
                        </div>
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            ) : (
              <div className="text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin inline mr-2" />
                Initializing...
              </div>
            )}
          </div>

          {supportsSinkId && (
            <>
              <Separator />

              <div className="space-y-2">
                <Label className="flex items-center gap-2 text-base">
                  <Volume2 className="size-4" />
                  Speaker
                </Label>
                {isLoading ? (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="size-4 animate-spin" />
                    Loading devices...
                  </div>
                ) : audioOutputDevices.length === 0 ? (
                  <div className="text-sm text-muted-foreground">
                    No speakers found
                  </div>
                ) : selectedAudioOutputId ? (
                  <Select
                    value={selectedAudioOutputId}
                    onValueChange={handleAudioOutputChange}
                    disabled={isSwitching}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select speaker" />
                    </SelectTrigger>
                    <SelectContent>
                      {audioOutputDevices
                        .filter(device => device.deviceId && device.deviceId !== '')
                        .map((device) => (
                          <SelectItem key={device.deviceId} value={device.deviceId}>
                            <div className="flex items-center gap-2">
                              {device.label}
                              {device.deviceId === selectedAudioOutputId && (
                                <Check className="size-3 text-primary" />
                              )}
                            </div>
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <div className="text-sm text-muted-foreground">
                    <Loader2 className="size-4 animate-spin inline mr-2" />
                    Initializing...
                  </div>
                )}
              </div>
            </>
          )}

          <Separator />

          <div className="space-y-2">
            <Label className="flex items-center gap-2 text-base">
              <Video className="size-4" />
              Camera
            </Label>
            {isLoading ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" />
                Loading devices...
              </div>
            ) : cameraPermissionDenied ? (
              <div className="flex items-center gap-2 rounded-md border border-yellow-500/30 bg-yellow-500/5 px-3 py-2 text-sm">
                <AlertCircle className="h-4 w-4 text-yellow-600 dark:text-yellow-400 shrink-0" />
                <span className="text-yellow-700 dark:text-yellow-300">
                  Camera permission denied. Enable access in browser settings.
                </span>
              </div>
            ) : videoInputDevices.length === 0 ? (
              <div className="text-sm text-muted-foreground">
                No cameras found
              </div>
            ) : (() => {
              const { frontCameras, backCameras, otherCameras } = getGroupedCameras();
              const selectedValue = getSelectedCameraValue();
              
              return (
                <Select
                  key={`camera-select-${currentFacingMode}-${selectedVideoInputId}-${selectedValue}`}
                  value={selectedValue || undefined}
                  onValueChange={handleCameraChange}
                  disabled={isSwitching}
                >
                  <SelectTrigger className="h-12">
                    <SelectValue placeholder="Select camera" />
                  </SelectTrigger>
                  <SelectContent>
                    {frontCameras.filter(d => d.deviceId && d.deviceId !== '').length > 0 && (
                      <SelectGroup>
                        <SelectLabel>Front Camera</SelectLabel>
                        {frontCameras
                          .filter(device => device.deviceId && device.deviceId !== '')
                          .map((device) => (
                            <SelectItem key={device.deviceId} value={device.deviceId}>
                              {device.label}
                            </SelectItem>
                          ))}
                      </SelectGroup>
                    )}
                    {backCameras.filter(d => d.deviceId && d.deviceId !== '').length > 0 && (
                      <>
                        {frontCameras.filter(d => d.deviceId && d.deviceId !== '').length > 0 && <SelectSeparator />}
                        <SelectGroup>
                          <SelectLabel>Back Camera</SelectLabel>
                          {backCameras
                            .filter(device => device.deviceId && device.deviceId !== '')
                            .map((device) => (
                              <SelectItem key={device.deviceId} value={device.deviceId}>
                                {device.label}
                              </SelectItem>
                            ))}
                        </SelectGroup>
                      </>
                    )}
                    {otherCameras.filter(d => d.deviceId && d.deviceId !== '').length > 0 && (
                      <>
                        {(frontCameras.filter(d => d.deviceId && d.deviceId !== '').length > 0 || backCameras.filter(d => d.deviceId && d.deviceId !== '').length > 0) && <SelectSeparator />}
                        <SelectGroup>
                          <SelectLabel>Other Cameras</SelectLabel>
                          {otherCameras
                            .filter(device => device.deviceId && device.deviceId !== '')
                            .map((device) => (
                              <SelectItem key={device.deviceId} value={device.deviceId}>
                                {device.label}
                              </SelectItem>
                            ))}
                        </SelectGroup>
                      </>
                    )}
                  </SelectContent>
                </Select>
              );
            })()}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              size="sm"
              onClick={enumerateDevices}
              disabled={isLoading}
            >
              <RotateCw className="size-3 mr-2" />
              Refresh Devices
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

