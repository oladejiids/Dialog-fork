import { useIsMobile } from './use-mobile';

export interface DeviceDetectionInfo {
  isMobileWidth: boolean;
  isMobileOS: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  isSafari: boolean;
  supportsSinkId: boolean;
  useFacingMode: boolean;
}

export function useDeviceDetection(): DeviceDetectionInfo {
  const isMobileWidth = useIsMobile();
  
  const userAgent = navigator.userAgent;
  const isMobileOS = /iPhone|iPad|iPod|Android/i.test(userAgent);
  const isIOS = /iPhone|iPad|iPod/i.test(userAgent);
  const isAndroid = /Android/i.test(userAgent);
  const isSafari = /Safari/i.test(userAgent) && !/Chrome/i.test(userAgent);
  
  const supportsSinkId = 'setSinkId' in HTMLAudioElement.prototype && !isMobileOS;
  const useFacingMode = isMobileOS;
  
  return {
    isMobileWidth,
    isMobileOS,
    isIOS,
    isAndroid,
    isSafari,
    supportsSinkId,
    useFacingMode,
  };
}

