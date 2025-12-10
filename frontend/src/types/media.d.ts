declare module 'hls.js' {
  type HlsEventHandler = (...args: unknown[]) => void

  export interface HlsConfig {
    enableWorker?: boolean
    lowLatencyMode?: boolean
    backBufferLength?: number
    xhrSetup?: (xhr: XMLHttpRequest) => void
  }

  class Hls {
    static Events: Record<string, string>
    static isSupported(): boolean
    constructor(config?: HlsConfig)
    attachMedia(media: HTMLMediaElement): void
    loadSource(source: string): void
    on(event: string, handler: HlsEventHandler): void
    off(event: string, handler: HlsEventHandler): void
    destroy(): void
    levels?: Array<{ width?: number; height?: number; bitrate?: number }>
  }

  export default Hls
}

declare module 'dashjs' {
  export interface DashMediaPlayerSettings {
    streaming?: Record<string, unknown>
    xhr?: Record<string, unknown>
  }

  export interface MediaPlayerClass {
    initialize(element: HTMLMediaElement, source?: string, autoPlay?: boolean): void
    updateSettings(settings: DashMediaPlayerSettings): void
    on(event: string, handler: (...args: unknown[]) => void): void
    off(event: string, handler: (...args: unknown[]) => void): void
    reset(): void
    getBitrateInfoListFor?(type: string): Array<{ width?: number; height?: number; bitrate?: number }>
  }

  export interface MediaPlayerFactory {
    create(): MediaPlayerClass
  }

  export interface MediaPlayerConstructor {
    events: Record<string, string>
    (): MediaPlayerFactory
  }

  export interface DashJsNamespace {
    MediaPlayer: MediaPlayerConstructor
  }

  const dashjs: DashJsNamespace
  export default dashjs
}
