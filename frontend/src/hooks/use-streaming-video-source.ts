import { useEffect, useState } from "react"

export interface StreamingVideoSourceResult {
  src: string | undefined
  usingMediaSource: boolean
}

/**
 * Hook to provide a video source URL for streaming.
 * 
 * The browser's native video element handles byte-range requests automatically,
 * so we just pass through the URL directly. The backend supports Range headers
 * which allows the browser to seek efficiently without downloading the entire file.
 */
export function useStreamingVideoSource(streamUrl?: string | null): StreamingVideoSourceResult {
  const [result, setResult] = useState<StreamingVideoSourceResult>({ 
    src: streamUrl ?? undefined, 
    usingMediaSource: false 
  })

  useEffect(() => {
    if (!streamUrl) {
      setResult({ src: undefined, usingMediaSource: false })
      return
    }

    // Just use the direct URL - the browser's video element
    // will handle byte-range requests automatically when seeking
    console.log('[video-stream] Using native video streaming for', streamUrl)
    setResult({ src: streamUrl, usingMediaSource: false })
  }, [streamUrl])

  return result
}
