export async function getSystemAudioStream(
  systemAudioEnabled: boolean
): Promise<MediaStream | null> {
  if (!systemAudioEnabled) {
    console.log('[AudioUtils] System audio disabled, skipping')
    return null
  }

  try {
    console.log('[AudioUtils] Requesting system audio stream...')
    const screenStream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: true,
    })

    const audioTracks = screenStream.getAudioTracks()
    console.log('[AudioUtils] System audio tracks found:', audioTracks.length)
    
    audioTracks.forEach((track, index) => {
      console.log(`[AudioUtils] System audio track ${index}:`, {
        id: track.id,
        label: track.label,
        enabled: track.enabled,
        muted: track.muted,
        readyState: track.readyState,
        settings: track.getSettings(),
      })
    })

    if (audioTracks.length === 0) {
      console.warn('[AudioUtils] No system audio tracks found, stopping screen stream')
      screenStream.getTracks().forEach((track) => track.stop())
      return null
    }

    const audioStream = new MediaStream(audioTracks)
    console.log('[AudioUtils] System audio stream created successfully')
    return audioStream
  } catch (error) {
    console.error('[AudioUtils] Failed to get system audio stream:', error)
    return null
  }
}

export async function getMicrophoneAudioStream(
  microphoneEnabled: boolean
): Promise<MediaStream | null> {
  if (!microphoneEnabled) {
    console.log('[AudioUtils] Microphone disabled, skipping')
    return null
  }

  try {
    console.log('[AudioUtils] Requesting microphone audio stream...')
    const micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    })

    const audioTracks = micStream.getAudioTracks()
    console.log('[AudioUtils] Microphone audio tracks found:', audioTracks.length)
    
    audioTracks.forEach((track, index) => {
      console.log(`[AudioUtils] Microphone audio track ${index}:`, {
        id: track.id,
        label: track.label,
        enabled: track.enabled,
        muted: track.muted,
        readyState: track.readyState,
        settings: track.getSettings(),
      })
    })

    console.log('[AudioUtils] Microphone audio stream created successfully')
    return micStream
  } catch (error) {
    console.error('[AudioUtils] Failed to get microphone audio stream:', error)
    throw error
  }
}

export interface AudioTrackInfo {
  track: MediaStreamTrack
  isSystemAudio?: boolean
}

export async function mixAudioTracks(
  tracks: MediaStreamTrack[] | AudioTrackInfo[]
): Promise<MediaStream> {
  console.log('[AudioUtils] mixAudioTracks called with', tracks.length, 'tracks')
  
  if (tracks.length === 0) {
    console.log('[AudioUtils] No tracks to mix, returning empty stream')
    return new MediaStream()
  }

  if (tracks.length === 1) {
    const item = tracks[0]
    const track = 'track' in item ? item.track : item
    console.log('[AudioUtils] Single track, returning without mixing:', {
      id: track.id,
      label: track.label,
      enabled: track.enabled,
      muted: track.muted,
    })
    return new MediaStream([track])
  }

  try {
    console.log('[AudioUtils] Creating AudioContext for mixing...')
    const audioContext = new AudioContext({ sampleRate: 48000 })
    console.log('[AudioUtils] AudioContext state:', audioContext.state, 'sampleRate:', audioContext.sampleRate)
    
    if (audioContext.state === 'suspended') {
      console.log('[AudioUtils] Resuming suspended AudioContext...')
      await audioContext.resume()
      console.log('[AudioUtils] AudioContext state after resume:', audioContext.state)
    }
    
    const destination = audioContext.createMediaStreamDestination()
    const gainNodes: GainNode[] = []
    const compressor = audioContext.createDynamicsCompressor()
    const masterGain = audioContext.createGain()
    
    compressor.threshold.value = -18
    compressor.knee.value = 30
    compressor.ratio.value = 6
    compressor.attack.value = 0.003
    compressor.release.value = 0.25
    masterGain.gain.value = 0.95

    console.log('[AudioUtils] Compressor settings:', {
      threshold: compressor.threshold.value,
      ratio: compressor.ratio.value,
      attack: compressor.attack.value,
      release: compressor.release.value,
    })
    console.log('[AudioUtils] Master gain:', masterGain.gain.value)

    const systemAudioTracks: MediaStreamTrack[] = []
    const microphoneTracks: MediaStreamTrack[] = []

    console.log('[AudioUtils] Analyzing input tracks...')
    for (const item of tracks) {
      const track = 'track' in item ? item.track : item
      const isSystemAudio = 'isSystemAudio' in item ? item.isSystemAudio : false
      
      console.log('[AudioUtils] Track analysis:', {
        id: track.id,
        label: track.label,
        isSystemAudio,
        enabled: track.enabled,
        muted: track.muted,
        readyState: track.readyState,
        settings: track.getSettings(),
      })
      
      if (isSystemAudio) {
        systemAudioTracks.push(track)
      } else {
        microphoneTracks.push(track)
      }
    }

    console.log('[AudioUtils] Track categorization:', {
      systemAudio: systemAudioTracks.length,
      microphone: microphoneTracks.length,
    })

    for (const track of systemAudioTracks) {
      console.log('[AudioUtils] Processing system audio track:', track.id)
      const source = audioContext.createMediaStreamSource(new MediaStream([track]))
      const gainNode = audioContext.createGain()
      gainNode.gain.value = 0.25
      console.log('[AudioUtils] System audio gain set to:', gainNode.gain.value)
      source.connect(gainNode)
      gainNode.connect(compressor)
      gainNodes.push(gainNode)
    }

    for (const track of microphoneTracks) {
      console.log('[AudioUtils] Processing microphone track:', track.id)
      const source = audioContext.createMediaStreamSource(new MediaStream([track]))
      const gainNode = audioContext.createGain()
      gainNode.gain.value = 1.8
      console.log('[AudioUtils] Microphone gain set to:', gainNode.gain.value)
      source.connect(gainNode)
      gainNode.connect(compressor)
      gainNodes.push(gainNode)
    }

    compressor.connect(masterGain)
    masterGain.connect(destination)

    const outputTracks = destination.stream.getAudioTracks()
    console.log('[AudioUtils] Mixed audio stream created:', {
      trackCount: outputTracks.length,
      tracks: outputTracks.map(t => ({
        id: t.id,
        label: t.label,
        enabled: t.enabled,
        muted: t.muted,
        readyState: t.readyState,
      })),
    })

    return destination.stream
  } catch (error) {
    console.error('[AudioUtils] Failed to mix audio tracks with Web Audio API, falling back to simple combination:', error)
    const trackArray = tracks.map(item => 'track' in item ? item.track : item)
    console.log('[AudioUtils] Fallback: returning simple combined stream with', trackArray.length, 'tracks')
    return new MediaStream(trackArray)
  }
}

export function combineVideoAndAudio(
  videoStream: MediaStream,
  audioStream: MediaStream | null
): MediaStream {
  console.log('[AudioUtils] Combining video and audio streams...')
  const combinedStream = new MediaStream()

  const videoTracks = videoStream.getVideoTracks()
  console.log('[AudioUtils] Video tracks:', videoTracks.length)
  videoTracks.forEach((track) => {
    combinedStream.addTrack(track)
  })

  if (audioStream) {
    const audioTracks = audioStream.getAudioTracks()
    console.log('[AudioUtils] Audio tracks to combine:', audioTracks.length)
    audioTracks.forEach((track) => {
      console.log('[AudioUtils] Adding audio track to combined stream:', {
        id: track.id,
        label: track.label,
        enabled: track.enabled,
        muted: track.muted,
      })
      combinedStream.addTrack(track)
    })
  } else {
    console.log('[AudioUtils] No audio stream provided')
  }

  const finalTracks = combinedStream.getTracks()
  console.log('[AudioUtils] Combined stream created with', finalTracks.length, 'total tracks')
  return combinedStream
}

export function supportsSystemAudio(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false
  }

  if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
    return false
  }

  const userAgent = navigator.userAgent || ''
  const isMobile = /android|webos|iphone|ipad|ipod|blackberry|iemobile|opera mini/i.test(userAgent)
  if (isMobile) {
    return false
  }

  const isSafari = /^((?!chrome|android).)*safari/i.test(userAgent)
  if (isSafari) {
    return false
  }

  return true
}

export function stopStream(stream: MediaStream | null): void {
  if (!stream) {
    return
  }

  stream.getTracks().forEach((track) => {
    track.stop()
  })
}

export function stopStreams(streams: (MediaStream | null)[]): void {
  streams.forEach((stream) => {
    stopStream(stream)
  })
}

