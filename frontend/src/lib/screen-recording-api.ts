import { apiUrl } from './api'
import type { RecordingMetadata } from '@/types/screen-recording'
import { RECORDING_FILENAME_PREFIX, RECORDING_FILE_EXTENSION } from '@/constants/recording'

export interface SaveRecordingResponse {
  id: string
  success: boolean
  message?: string
}

export interface GetRecordingResponse {
  id: string
  url: string
  metadata: RecordingMetadata
}

export interface DeleteRecordingResponse {
  success: boolean
  message?: string
}

export function saveRecordingLocally(blob: Blob): string {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
  const filename = `${RECORDING_FILENAME_PREFIX}${timestamp}${RECORDING_FILE_EXTENSION}`
  
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
  
  return filename
}

export async function saveRecording(
  blob: Blob,
  metadata: Partial<RecordingMetadata>
): Promise<SaveRecordingResponse> {
  try {
    const filename = saveRecordingLocally(blob)
    const recordingLabel = metadata?.title ? ` "${metadata.title}"` : ''
    
    return {
      id: `${RECORDING_FILENAME_PREFIX}${Date.now()}`,
      success: true,
      message: `Recording${recordingLabel} saved locally as ${filename}`
    }
  } catch (error) {
    return {
      id: '',
      success: false,
      message: error instanceof Error ? error.message : 'Failed to save recording'
    }
  }
}

export async function getRecording(recordingId: string): Promise<GetRecordingResponse | null> {
  try {
    const response = await fetch(apiUrl(`screen-recordings/${recordingId}`), {
      method: 'GET',
      credentials: 'include'
    })

    if (!response.ok) {
      if (response.status === 404) {
        return null
      }
      const error = await response.json().catch(() => ({ error: 'Failed to get recording' }))
      throw new Error(error.error || 'Failed to get recording')
    }

    const data = await response.json()
    return {
      id: data.id || recordingId,
      url: data.url || data.blobUrl || '',
      metadata: data.metadata || {
        title: data.title || 'Untitled Recording',
        duration: data.duration || 0,
        source: data.source || 'screen',
        cameraEnabled: data.cameraEnabled || false,
        microphoneEnabled: data.microphoneEnabled || false,
        timestamp: data.timestamp ? new Date(data.timestamp) : new Date(),
        fileSize: data.fileSize,
        mimeType: data.mimeType
      }
    }
  } catch {
    return null
  }
}

export async function deleteRecording(recordingId: string): Promise<DeleteRecordingResponse> {
  try {
    const response = await fetch(apiUrl(`screen-recordings/${recordingId}`), {
      method: 'DELETE',
      credentials: 'include'
    })

    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: 'Failed to delete recording' }))
      throw new Error(error.error || 'Failed to delete recording')
    }

    const data = await response.json()
    return {
      success: true,
      message: data.message || 'Recording deleted successfully'
    }
  } catch (error) {
    return {
      success: false,
      message: error instanceof Error ? error.message : 'Failed to delete recording'
    }
  }
}

