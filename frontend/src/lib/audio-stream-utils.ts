export async function getSystemAudioStream(
  systemAudioEnabled: boolean
): Promise<MediaStream | null> {
  if (!systemAudioEnabled) {
    return null
  }

  try {
    const screenStream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: true,
    })

    const audioTracks = screenStream.getAudioTracks()

    if (audioTracks.length === 0) {
      screenStream.getTracks().forEach((track) => track.stop())
      return null
    }

    const audioStream = new MediaStream(audioTracks)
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
    return null
  }

  try {
    const micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    })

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
  if (tracks.length === 0) {
    return new MediaStream()
  }

  if (tracks.length === 1) {
    const item = tracks[0]
    const track = 'track' in item ? item.track : item
    return new MediaStream([track])
  }

  try {
    const audioContext = new AudioContext({ sampleRate: 48000 })
    
    if (audioContext.state === 'suspended') {
      await audioContext.resume()
    }
    
    const destination = audioContext.createMediaStreamDestination()
    const gainNodes: GainNode[] = []
    const compressor = audioContext.createDynamicsCompressor()
    const masterGain = audioContext.createGain()
    
    compressor.threshold.value = -18
    compressor.knee.value = 30
    compressor.ratio.value = 5
    compressor.attack.value = 0.003
    compressor.release.value = 0.25
    masterGain.gain.value = 0.85

    const systemAudioTracks: MediaStreamTrack[] = []
    const microphoneTracks: MediaStreamTrack[] = []

    for (const item of tracks) {
      const track = 'track' in item ? item.track : item
      const isSystemAudio = 'isSystemAudio' in item ? item.isSystemAudio : false
      
      if (isSystemAudio) {
        systemAudioTracks.push(track)
      } else {
        microphoneTracks.push(track)
      }
    }

    for (const track of systemAudioTracks) {
      const source = audioContext.createMediaStreamSource(new MediaStream([track]))
      const gainNode = audioContext.createGain()
      gainNode.gain.value = 0.25
      source.connect(gainNode)
      gainNode.connect(compressor)
      gainNodes.push(gainNode)
    }

    for (const track of microphoneTracks) {
      const source = audioContext.createMediaStreamSource(new MediaStream([track]))
      const gainNode = audioContext.createGain()
      gainNode.gain.value = 1.8
      source.connect(gainNode)
      gainNode.connect(compressor)
      gainNodes.push(gainNode)
    }

    compressor.connect(masterGain)
    masterGain.connect(destination)

    return destination.stream
  } catch (error) {
    console.error('[AudioUtils] Failed to mix audio tracks with Web Audio API, falling back to simple combination:', error)
    const trackArray = tracks.map(item => 'track' in item ? item.track : item)
    return new MediaStream(trackArray)
  }
}

export function combineVideoAndAudio(
  videoStream: MediaStream,
  audioStream: MediaStream | null
): MediaStream {
  const combinedStream = new MediaStream()

  videoStream.getVideoTracks().forEach((track) => {
    combinedStream.addTrack(track)
  })

  if (audioStream) {
    audioStream.getAudioTracks().forEach((track) => {
      combinedStream.addTrack(track)
    })
  }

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

