import { useEffect } from 'react'

type VideoMetaData = {
  title: string
  description?: string
  summary?: string | null
  thumbnailUrl: string
  sources: {
    streamUrl: string
    hlsManifestUrl?: string
    dashManifestUrl?: string
  }
}

/**
 * Custom hook to manage Open Graph and Twitter Card meta tags for video sharing.
 * Updates document title and social media meta tags when video data changes.
 */
export function useVideoMetaTags(video: VideoMetaData | null) {
  useEffect(() => {
    if (!video) return

    const manifestUrl = video.sources.hlsManifestUrl || video.sources.dashManifestUrl || video.sources.streamUrl
    const manifestMime = video.sources.hlsManifestUrl
      ? 'application/vnd.apple.mpegurl'
      : video.sources.dashManifestUrl
        ? 'application/dash+xml'
        : 'video/mp4'

    const updateMetaTag = (property: string, content: string) => {
      let element = document.querySelector(`meta[property="${property}"]`) as HTMLMetaElement
      if (!element) {
        element = document.createElement('meta')
        element.setAttribute('property', property)
        document.head.appendChild(element)
      }
      element.setAttribute('content', content)
    }

    const updateMetaName = (name: string, content: string) => {
      let element = document.querySelector(`meta[name="${name}"]`) as HTMLMetaElement
      if (!element) {
        element = document.createElement('meta')
        element.setAttribute('name', name)
        document.head.appendChild(element)
      }
      element.setAttribute('content', content)
    }

    // Update document title
    document.title = `${video.title} - Ascents Dialog`

    // Open Graph tags
    updateMetaTag('og:title', video.title)
    updateMetaTag('og:type', 'video.other')
    updateMetaTag('og:url', window.location.href)
    updateMetaTag('og:image', video.thumbnailUrl || '')
    updateMetaTag('og:video', manifestUrl)
    updateMetaTag('og:video:secure_url', manifestUrl)
    updateMetaTag('og:video:type', manifestMime)
    updateMetaTag('og:site_name', 'Ascents Dialog')
    
    if (video.description) {
      updateMetaTag('og:description', video.description)
    } else if (video.summary) {
      // Use first 200 chars of summary if no description
      const summaryText = video.summary.slice(0, 200) + (video.summary.length > 200 ? '...' : '')
      updateMetaTag('og:description', summaryText)
    }

    // Twitter Card tags
    updateMetaName('twitter:card', 'player')
    updateMetaName('twitter:title', video.title)
    updateMetaName('twitter:image', video.thumbnailUrl || '')
    updateMetaName('twitter:player', manifestUrl)
    updateMetaName('twitter:player:width', '1280')
    updateMetaName('twitter:player:height', '720')
    
    if (video.description) {
      updateMetaName('twitter:description', video.description)
    } else if (video.summary) {
      const summaryText = video.summary.slice(0, 200) + (video.summary.length > 200 ? '...' : '')
      updateMetaName('twitter:description', summaryText)
    }

    // Cleanup function to reset title on unmount
    return () => {
      document.title = 'Ascents Dialog'
    }
  }, [video])
}
