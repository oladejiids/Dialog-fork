import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { Room, Track, createLocalVideoTrack, createLocalAudioTrack } from 'livekit-client';
import { useDeviceDetection } from './use-device-detection';

export interface MediaDevice {
  deviceId: string;
  label: string;
  kind: MediaDeviceKind;
  facingMode?: string;
}

export interface DeviceManagerState {
  audioInputDevices: MediaDevice[];
  audioOutputDevices: MediaDevice[];
  videoInputDevices: MediaDevice[];
  selectedAudioInputId: string | null;
  selectedAudioOutputId: string | null;
  selectedVideoInputId: string | null;
  currentFacingMode: 'user' | 'environment';
  isLoading: boolean;
  error: string | null;
  cameraPermissionDenied: boolean;
  microphonePermissionDenied: boolean;
}

export interface UseDeviceManagerOptions {
  room: Room | null;
  autoSelectDefault?: boolean;
}

export function useDeviceManager({ 
  room, 
  autoSelectDefault = true 
}: UseDeviceManagerOptions) {
  const { useFacingMode, supportsSinkId } = useDeviceDetection();
  
  const [state, setState] = useState<DeviceManagerState>({
    audioInputDevices: [],
    audioOutputDevices: [],
    videoInputDevices: [],
    selectedAudioInputId: null,
    selectedAudioOutputId: null,
    selectedVideoInputId: null,
    currentFacingMode: 'user',
    isLoading: true,
    error: null,
    cameraPermissionDenied: false,
    microphonePermissionDenied: false,
  });

  const permissionRequested = useRef(false);
  const enumerateTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const isEnumeratingRef = useRef(false);
  const switchingDeviceRef = useRef<{ type: 'audio' | 'video' | null; deviceId: string | null }>({ type: null, deviceId: null });

  const enumerateDevices = useCallback(async () => {
    if (isEnumeratingRef.current) return;
    
    try {
      isEnumeratingRef.current = true;
      setState(prev => ({ ...prev, isLoading: true, error: null }));

      let cameraPermissionDenied = false;
      let microphonePermissionDenied = false;

      // Check permission states
      try {
        if ('permissions' in navigator) {
          try {
            const cameraPermission = await navigator.permissions.query({ name: 'camera' as PermissionName });
            cameraPermissionDenied = cameraPermission.state === 'denied';
            console.log('[useDeviceManager] Camera permission state:', cameraPermission.state);
          } catch (err) {
            console.warn('[useDeviceManager] Could not query camera permission:', err);
          }

          try {
            const micPermission = await navigator.permissions.query({ name: 'microphone' as PermissionName });
            microphonePermissionDenied = micPermission.state === 'denied';
            console.log('[useDeviceManager] Microphone permission state:', micPermission.state);
          } catch (err) {
            console.warn('[useDeviceManager] Could not query microphone permission:', err);
          }
        }
      } catch (permQueryErr) {
        console.warn('[useDeviceManager] Permission query failed:', permQueryErr);
      }

      if (!permissionRequested.current) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ 
            audio: true, 
            video: true 
          });
          stream.getTracks().forEach(track => track.stop());
          permissionRequested.current = true;
        } catch (permErr) {
          permissionRequested.current = true;
          if (permErr instanceof Error) {
            const errorName = permErr.name;
            const errorMessage = permErr.message.toLowerCase();
            const isPermissionError = 
              errorName === 'NotAllowedError' ||
              errorName === 'PermissionDeniedError' ||
              errorMessage.includes('permission') ||
              errorMessage.includes('not allowed') ||
              errorMessage.includes('denied');
            
            if (isPermissionError) {
              // Try to determine which permission was denied
              try {
                const videoStream = await navigator.mediaDevices.getUserMedia({ video: true });
                videoStream.getTracks().forEach(track => track.stop());
              } catch (videoErr) {
                if (videoErr instanceof Error && 
                    (videoErr.name === 'NotAllowedError' || videoErr.name === 'PermissionDeniedError')) {
                  cameraPermissionDenied = true;
                }
              }
              
              try {
                const audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
                audioStream.getTracks().forEach(track => track.stop());
              } catch (audioErr) {
                if (audioErr instanceof Error && 
                    (audioErr.name === 'NotAllowedError' || audioErr.name === 'PermissionDeniedError')) {
                  microphonePermissionDenied = true;
                }
              }
            }
            
            if (!isPermissionError) {
              console.warn('[useDeviceManager] Permission request failed:', permErr);
            }
          }
        }
      }

      await new Promise(resolve => setTimeout(resolve, 100));
      
      const devices = await navigator.mediaDevices.enumerateDevices();

      const audioInputDevices: MediaDevice[] = devices
        .filter(d => d.kind === 'audioinput' && d.deviceId && d.deviceId !== '')
        .map(d => ({
          deviceId: d.deviceId,
          label: d.label || `Microphone ${d.deviceId.slice(0, 8)}`,
          kind: d.kind,
        }));

      const audioOutputDevices: MediaDevice[] = supportsSinkId
        ? devices
            .filter(d => d.kind === 'audiooutput' && d.deviceId && d.deviceId !== '')
            .map(d => ({
              deviceId: d.deviceId,
              label: d.label || `Speaker ${d.deviceId.slice(0, 8)}`,
              kind: d.kind,
            }))
        : [];

      const allVideoDevices = devices
        .filter(d => d.kind === 'videoinput' && d.deviceId && d.deviceId !== '')
        .map(d => ({
          deviceId: d.deviceId,
          label: d.label || `Camera ${d.deviceId.slice(0, 8)}`,
          kind: d.kind,
        }));

      const videoInputDevices: MediaDevice[] = (() => {
        if (useFacingMode) {
          return allVideoDevices;
        }

        const frontCameras = allVideoDevices.filter(d => {
          const label = d.label.toLowerCase();
          return label.includes('front') || label.includes('user');
        });
        
        const backCameras = allVideoDevices.filter(d => {
          const label = d.label.toLowerCase();
          return label.includes('back') || label.includes('environment') || label.includes('rear');
        });
        
        const otherCameras = allVideoDevices.filter(d => 
          !frontCameras.includes(d) && !backCameras.includes(d)
        );

        const prioritizedBackCameras = backCameras.sort((a, b) => {
          const aLabel = a.label.toLowerCase();
          const bLabel = b.label.toLowerCase();
          
          const getPriority = (label: string) => {
            if (label.includes('ultra wide')) return 1;
            if (label.includes('wide') && !label.includes('dual')) return 2;
            if (label.includes('telephoto')) return 3;
            if (label.includes('triple')) return 4;
            if (label.includes('dual')) return 5;
            if (label.includes('back') && !label.includes('ultra') && !label.includes('wide') && !label.includes('telephoto') && !label.includes('triple') && !label.includes('dual')) return 0;
            return 6;
          };
          
          return getPriority(aLabel) - getPriority(bLabel);
        });

        return [...frontCameras, ...prioritizedBackCameras, ...otherCameras];
      })();

      const persistedAudioInput = sessionStorage.getItem('selectedAudioInputId');
      const persistedAudioOutput = sessionStorage.getItem('selectedAudioOutputId');
      const persistedVideoInput = sessionStorage.getItem('selectedVideoInputId');
      const persistedFacingMode = sessionStorage.getItem('facingMode') as 'user' | 'environment' | null;

      const selectedAudioInputId = autoSelectDefault
        ? (persistedAudioInput && audioInputDevices.find(d => d.deviceId === persistedAudioInput)?.deviceId) ||
          audioInputDevices[0]?.deviceId ||
          null
        : null;

      const selectedAudioOutputId = autoSelectDefault && supportsSinkId
        ? (persistedAudioOutput && audioOutputDevices.find(d => d.deviceId === persistedAudioOutput)?.deviceId) ||
          audioOutputDevices[0]?.deviceId ||
          null
        : null;

      const selectedVideoInputId = autoSelectDefault && !useFacingMode
        ? (persistedVideoInput && videoInputDevices.find(d => d.deviceId === persistedVideoInput)?.deviceId) ||
          (() => {
            const backCameras = videoInputDevices.filter(d => {
              const label = d.label.toLowerCase();
              return label.includes('back') || label.includes('environment') || label.includes('rear');
            });
            const frontCameras = videoInputDevices.filter(d => {
              const label = d.label.toLowerCase();
              return label.includes('front') || label.includes('user');
            });
            
            if (backCameras.length > 0) {
              return backCameras[0].deviceId;
            }
            if (frontCameras.length > 0) {
              return frontCameras[0].deviceId;
            }
            return videoInputDevices[0]?.deviceId || null;
          })()
        : null;

      setState({
        audioInputDevices,
        audioOutputDevices,
        videoInputDevices,
        selectedAudioInputId,
        selectedAudioOutputId,
        selectedVideoInputId,
        currentFacingMode: persistedFacingMode || 'user',
        isLoading: false,
        error: null,
        cameraPermissionDenied,
        microphonePermissionDenied,
      });
    } catch (err) {
      console.error('Failed to enumerate devices:', err);
      setState(prev => ({
        ...prev,
        isLoading: false,
        error: err instanceof Error ? err.message : 'Failed to enumerate devices',
      }));
    } finally {
      isEnumeratingRef.current = false;
    }
  }, [autoSelectDefault, supportsSinkId, useFacingMode]);

  const switchAudioInput = useCallback(async (deviceId: string, retryCount = 0) => {
    if (switchingDeviceRef.current.type === 'audio' && switchingDeviceRef.current.deviceId === deviceId) {
      return;
    }

    if (switchingDeviceRef.current.type !== null) {
      throw new Error('Another device switch is in progress');
    }

    switchingDeviceRef.current = { type: 'audio', deviceId };
    setState(prev => ({ ...prev, isLoading: true, error: null }));

    try {
      if (!room) {
        setState(prev => ({ ...prev, selectedAudioInputId: deviceId, isLoading: false }));
        sessionStorage.setItem('selectedAudioInputId', deviceId);
        switchingDeviceRef.current = { type: null, deviceId: null };
        return;
      }

      const localParticipant = room.localParticipant;
      if (!localParticipant) {
        throw new Error('Local participant not found');
      }

      const micPublication = localParticipant.getTrackPublication(Track.Source.Microphone);
      const currentTrack = micPublication?.track;
      const wasMicEnabled = localParticipant.isMicrophoneEnabled;

      if (currentTrack) {
        currentTrack.stop();
        await localParticipant.unpublishTrack(currentTrack);
      }

      await new Promise(resolve => setTimeout(resolve, 150));

      const localAudioTrack = await createLocalAudioTrack({
        deviceId,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      });

      if (localAudioTrack.mediaStreamTrack) {
        localAudioTrack.mediaStreamTrack.enabled = wasMicEnabled;
      }

      await localParticipant.publishTrack(localAudioTrack, {
        source: Track.Source.Microphone,
      });

      await new Promise(resolve => setTimeout(resolve, 100));

      const newMicPublication = localParticipant.getTrackPublication(Track.Source.Microphone);
      const isTrackPublished = !!newMicPublication?.track;
      
      if (!isTrackPublished) {
        throw new Error('Failed to publish audio track');
      }

      if (wasMicEnabled) {
        await localParticipant.setMicrophoneEnabled(true);
        
        await new Promise(resolve => setTimeout(resolve, 50));
        
        const finalMicPublication = localParticipant.getTrackPublication(Track.Source.Microphone);
        if (finalMicPublication && finalMicPublication.isMuted) {
          console.warn('[DeviceManager] Track published but still muted, attempting to unmute again');
          await localParticipant.setMicrophoneEnabled(true);
        }
        
        if (localAudioTrack.mediaStreamTrack && !localAudioTrack.mediaStreamTrack.enabled) {
          localAudioTrack.mediaStreamTrack.enabled = true;
        }
      }

      setState(prev => ({ ...prev, selectedAudioInputId: deviceId, isLoading: false }));
      sessionStorage.setItem('selectedAudioInputId', deviceId);
    } catch (err) {
      console.error('Failed to switch audio input:', err);
      
      if (retryCount < 2 && err instanceof Error && 
          (err.name === 'NotReadableError' || err.name === 'NotFoundError' || err.message.includes('device'))) {
        await new Promise(resolve => setTimeout(resolve, 500));
        switchingDeviceRef.current = { type: null, deviceId: null };
        return switchAudioInput(deviceId, retryCount + 1);
      }

      setState(prev => ({
        ...prev,
        isLoading: false,
        error: err instanceof Error ? err.message : 'Failed to switch audio input',
      }));
      throw err;
    } finally {
      switchingDeviceRef.current = { type: null, deviceId: null };
    }
  }, [room]);

  const switchAudioOutput = useCallback(async (deviceId: string) => {
    if (!supportsSinkId) {
      setState(prev => ({ ...prev, error: 'Audio output switching not supported on this device' }));
      return;
    }

    try {
      const setSinkIdOnElement = async (element: HTMLAudioElement) => {
        if ('setSinkId' in element) {
          try {
            await (element as HTMLAudioElement & { 
              setSinkId: (id: string) => Promise<void> 
            }).setSinkId(deviceId);
          } catch (err) {
            console.warn('Failed to set sink ID on audio element:', err);
          }
        }
      };

      const audioElements = document.querySelectorAll('audio');
      await Promise.all(Array.from(audioElements).map(setSinkIdOnElement));

      setState(prev => ({ ...prev, selectedAudioOutputId: deviceId }));
      sessionStorage.setItem('selectedAudioOutputId', deviceId);
    } catch (err) {
      console.error('Failed to switch audio output:', err);
      setState(prev => ({
        ...prev,
        error: err instanceof Error ? err.message : 'Failed to switch audio output',
      }));
      throw err;
    }
  }, [supportsSinkId]);

  const switchVideoInput = useCallback(async (deviceId: string, retryCount = 0) => {
    if (switchingDeviceRef.current.type === 'video' && switchingDeviceRef.current.deviceId === deviceId) {
      return;
    }

    if (switchingDeviceRef.current.type !== null) {
      throw new Error('Another device switch is in progress');
    }

    switchingDeviceRef.current = { type: 'video', deviceId };
    setState(prev => ({ ...prev, isLoading: true, error: null }));

    try {
      if (!room) {
        setState(prev => ({ ...prev, selectedVideoInputId: deviceId, isLoading: false }));
        sessionStorage.setItem('selectedVideoInputId', deviceId);
        switchingDeviceRef.current = { type: null, deviceId: null };
        return;
      }

      const localParticipant = room.localParticipant;
      if (!localParticipant) {
        throw new Error('Local participant not found');
      }

      const cameraPublication = localParticipant.getTrackPublication(Track.Source.Camera);
      const currentTrack = cameraPublication?.track;

      if (currentTrack) {
        currentTrack.stop();
        await localParticipant.unpublishTrack(currentTrack);
      }

      await new Promise(resolve => setTimeout(resolve, 150));

      const localVideoTrack = await createLocalVideoTrack({
        deviceId,
        resolution: {
          width: 1280,
          height: 720,
          frameRate: 30
        }
      });

      await localParticipant.publishTrack(localVideoTrack, {
        source: Track.Source.Camera,
      });

      setState(prev => ({ ...prev, selectedVideoInputId: deviceId, isLoading: false }));
      sessionStorage.setItem('selectedVideoInputId', deviceId);
    } catch (err) {
      console.error('Failed to switch video input:', err);
      
      if (retryCount < 2 && err instanceof Error && 
          (err.name === 'NotReadableError' || err.name === 'NotFoundError' || err.message.includes('device'))) {
        await new Promise(resolve => setTimeout(resolve, 500));
        switchingDeviceRef.current = { type: null, deviceId: null };
        return switchVideoInput(deviceId, retryCount + 1);
      }

      setState(prev => ({
        ...prev,
        isLoading: false,
        error: err instanceof Error ? err.message : 'Failed to switch video input',
      }));
      throw err;
    } finally {
      switchingDeviceRef.current = { type: null, deviceId: null };
    }
  }, [room]);

  const switchCameraFacingMode = useCallback(async (facingMode: 'user' | 'environment', retryCount = 0) => {
    if (!useFacingMode) {
      return;
    }

    if (switchingDeviceRef.current.type === 'video' && switchingDeviceRef.current.deviceId === facingMode) {
      return;
    }

    if (switchingDeviceRef.current.type !== null) {
      throw new Error('Another device switch is in progress');
    }

    switchingDeviceRef.current = { type: 'video', deviceId: facingMode };
    setState(prev => ({ ...prev, isLoading: true, error: null }));

    try {
      if (!room) {
        setState(prev => ({ ...prev, currentFacingMode: facingMode, isLoading: false }));
        sessionStorage.setItem('facingMode', facingMode);
        switchingDeviceRef.current = { type: null, deviceId: null };
        return;
      }

      const localParticipant = room.localParticipant;
      if (!localParticipant) {
        throw new Error('Local participant not found');
      }

      const cameraPublication = localParticipant.getTrackPublication(Track.Source.Camera);
      const currentTrack = cameraPublication?.track;
      const wasVideoEnabled = localParticipant.isCameraEnabled;

      if (currentTrack) {
        try {
          if (currentTrack.mediaStreamTrack) {
            currentTrack.mediaStreamTrack.stop();
          }
          currentTrack.stop();
          await localParticipant.unpublishTrack(currentTrack);
        } catch (cleanupErr) {
          console.warn('[DeviceManager] Error during track cleanup:', cleanupErr);
        }
      }

      await new Promise(resolve => setTimeout(resolve, 150));

      const localVideoTrack = await createLocalVideoTrack({
        facingMode,
        resolution: {
          width: 1280,
          height: 720,
          frameRate: 30
        }
      });

      if (localVideoTrack.mediaStreamTrack) {
        localVideoTrack.mediaStreamTrack.enabled = wasVideoEnabled;
      }

      await localParticipant.publishTrack(localVideoTrack, {
        source: Track.Source.Camera,
      });

      await new Promise(resolve => setTimeout(resolve, 100));

      const newCameraPublication = localParticipant.getTrackPublication(Track.Source.Camera);
      const isTrackPublished = !!newCameraPublication?.track;
      
      if (!isTrackPublished) {
        throw new Error('Failed to publish video track');
      }

      if (wasVideoEnabled) {
        await localParticipant.setCameraEnabled(true);
        
        await new Promise(resolve => setTimeout(resolve, 50));
        
        const finalCameraPublication = localParticipant.getTrackPublication(Track.Source.Camera);
        if (finalCameraPublication && finalCameraPublication.isMuted) {
          console.warn('[DeviceManager] Track published but still muted, attempting to unmute again');
          await localParticipant.setCameraEnabled(true);
        }
        
        if (localVideoTrack.mediaStreamTrack && !localVideoTrack.mediaStreamTrack.enabled) {
          localVideoTrack.mediaStreamTrack.enabled = true;
        }
      }

      const finalState = facingMode;
      setState(prev => ({ ...prev, currentFacingMode: finalState, isLoading: false }));
      sessionStorage.setItem('facingMode', facingMode);
      
      await new Promise(resolve => setTimeout(resolve, 50));
      
      const verifyState = localParticipant.getTrackPublication(Track.Source.Camera);
      if (!verifyState?.track) {
        console.error('[DeviceManager] Camera track not found after switch');
        throw new Error('Camera track not available after switch');
      }
    } catch (err) {
      console.error('Failed to switch camera facing mode:', err);
      
      if (retryCount < 2 && err instanceof Error && 
          (err.name === 'NotReadableError' || err.name === 'NotFoundError' || err.message.includes('device'))) {
        await new Promise(resolve => setTimeout(resolve, 500));
        switchingDeviceRef.current = { type: null, deviceId: null };
        return switchCameraFacingMode(facingMode, retryCount + 1);
      }

      setState(prev => ({
        ...prev,
        isLoading: false,
        error: err instanceof Error ? err.message : 'Failed to switch camera',
      }));
      throw err;
    } finally {
      switchingDeviceRef.current = { type: null, deviceId: null };
    }
  }, [room, useFacingMode]);

  useEffect(() => {
    let isMounted = true;
    
    const handleDeviceChange = () => {
      if (enumerateTimeoutRef.current) {
        clearTimeout(enumerateTimeoutRef.current);
        enumerateTimeoutRef.current = null;
      }
      
      enumerateTimeoutRef.current = setTimeout(() => {
        if (isMounted && !isEnumeratingRef.current) {
          enumerateDevices();
        }
      }, 500);
    };

    if (navigator.mediaDevices && 'addEventListener' in navigator.mediaDevices) {
      navigator.mediaDevices.addEventListener('devicechange', handleDeviceChange);
    }

    return () => {
      isMounted = false;
      if (enumerateTimeoutRef.current) {
        clearTimeout(enumerateTimeoutRef.current);
        enumerateTimeoutRef.current = null;
      }
      if (navigator.mediaDevices && 'removeEventListener' in navigator.mediaDevices) {
        navigator.mediaDevices.removeEventListener('devicechange', handleDeviceChange);
      }
    };
  }, [enumerateDevices]);

  useEffect(() => {
    let isMounted = true;
    
    const initDevices = async () => {
      if (isMounted) {
        await enumerateDevices();
      }
    };
    
    initDevices();
    
    return () => {
      isMounted = false;
      if (enumerateTimeoutRef.current) {
        clearTimeout(enumerateTimeoutRef.current);
        enumerateTimeoutRef.current = null;
      }
    };
  }, [enumerateDevices]);

  return useMemo(() => ({
    ...state,
    enumerateDevices,
    switchAudioInput,
    switchAudioOutput,
    switchVideoInput,
    switchCameraFacingMode,
    useFacingMode,
    supportsSinkId,
  }), [
    state,
    enumerateDevices,
    switchAudioInput,
    switchAudioOutput,
    switchVideoInput,
    switchCameraFacingMode,
    useFacingMode,
    supportsSinkId,
  ]);
}

