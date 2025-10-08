"use client"

import { useState, useCallback } from 'react'

export interface UploadProgress {
  stage: 'creating' | 'initiating' | 'uploading' | 'completing' | 'done' | 'error'
  progress: number
  message: string
  error?: string
}

export interface MultipartUploadOptions {
  onProgress?: (progress: UploadProgress) => void
  chunkSize?: number
  maxRetries?: number
  concurrency?: number
}

export interface MultipartUploadResult {
  videoId: string
  success: boolean
  error?: string
}

const DEFAULT_CHUNK_SIZE = 5 * 1024 * 1024 // 5MB
const DEFAULT_MAX_RETRIES = 3
const DEFAULT_CONCURRENCY = 3

export function useMultipartUpload() {
  const [isUploading, setIsUploading] = useState(false)

  const uploadVideo = useCallback(async (
    file: File,
    projectSlug: string,
    title: string,
    options: MultipartUploadOptions = {}
  ): Promise<MultipartUploadResult> => {
    const {
      onProgress,
      chunkSize = DEFAULT_CHUNK_SIZE,
      maxRetries = DEFAULT_MAX_RETRIES,
      concurrency = DEFAULT_CONCURRENCY
    } = options

    setIsUploading(true)

    try {
      const apiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api/'

      // Stage 1: Create video
      onProgress?.({
        stage: 'creating',
        progress: 0,
        message: 'Creating video record...'
      })

      const createResponse = await fetch(`${apiBase}videos`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectSlug,
          title,
          filename: file.name,
          size: file.size
        })
      })

      if (!createResponse.ok) {
        const error = await createResponse.json().catch(() => ({ error: 'Failed to create video' }))
        throw new Error(error.error || 'Failed to create video')
      }

      const createData = await createResponse.json()
      const videoId = createData.id
      const initiateUrl = createData.upload?.initiateUrl

      if (!initiateUrl) {
        throw new Error('No upload URL provided')
      }

      // Stage 2: Initiate multipart upload
      onProgress?.({
        stage: 'initiating',
        progress: 5,
        message: 'Initiating upload...'
      })

      const initiateResponse = await fetch(`${apiBase}videos/${videoId}/uploads/multipart/initiate`, {
        method: 'POST',
        credentials: 'include'
      })

      if (!initiateResponse.ok) {
        const error = await initiateResponse.json().catch(() => ({ error: 'Failed to initiate upload' }))
        throw new Error(error.error || 'Failed to initiate upload')
      }

      const initiateData = await initiateResponse.json()
      const uploadId = initiateData.uploadId

      // Stage 3: Split file into chunks and upload
      onProgress?.({
        stage: 'uploading',
        progress: 10,
        message: 'Preparing file chunks...'
      })

      const totalChunks = Math.ceil(file.size / chunkSize)
      const chunks: Array<{ number: number, data: Blob, etag?: string }> = []

      for (let i = 0; i < totalChunks; i++) {
        const start = i * chunkSize
        const end = Math.min(start + chunkSize, file.size)
        chunks.push({
          number: i + 1,
          data: file.slice(start, end)
        })
      }

      // Upload chunks with concurrency control
      const uploadedParts: Array<{ PartNumber: number, ETag: string }> = []
      let completedChunks = 0

      const uploadChunk = async (chunk: typeof chunks[0], retryCount = 0): Promise<void> => {
        try {
          // Get signed URL for this chunk
          const partsResponse = await fetch(`${apiBase}videos/${videoId}/uploads/multipart/parts`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              uploadId,
              parts: [chunk.number]
            })
          })

          if (!partsResponse.ok) {
            throw new Error(`Failed to get upload URL for part ${chunk.number}`)
          }

          const partsData = await partsResponse.json()
          const partInfo = partsData.parts[0]

          if (!partInfo?.url) {
            throw new Error(`No upload URL for part ${chunk.number}`)
          }

          // Upload the chunk
          const uploadResponse = await fetch(partInfo.url, {
            method: 'PUT',
            body: chunk.data,
            headers: partInfo.headers || {}
          })

          if (!uploadResponse.ok) {
            throw new Error(`Failed to upload part ${chunk.number}`)
          }

          const etag = uploadResponse.headers.get('etag') || uploadResponse.headers.get('ETag')
          if (!etag) {
            throw new Error(`No ETag received for part ${chunk.number}`)
          }

          uploadedParts.push({
            PartNumber: chunk.number,
            ETag: etag.replace(/"/g, '') // Remove quotes if present
          })

          completedChunks++
          const uploadProgress = 10 + (completedChunks / totalChunks) * 80
          onProgress?.({
            stage: 'uploading',
            progress: uploadProgress,
            message: `Uploading... ${completedChunks}/${totalChunks} parts`
          })

        } catch (error) {
          if (retryCount < maxRetries) {
            // Retry with exponential backoff
            const delay = Math.pow(2, retryCount) * 1000
            await new Promise(resolve => setTimeout(resolve, delay))
            return uploadChunk(chunk, retryCount + 1)
          }
          throw error
        }
      }

      // Upload chunks with concurrency
      const uploadPromises: Promise<void>[] = []
      for (let i = 0; i < chunks.length; i += concurrency) {
        const batch = chunks.slice(i, i + concurrency)
        uploadPromises.push(...batch.map(chunk => uploadChunk(chunk)))
      }

      await Promise.all(uploadPromises)

      // Stage 4: Complete multipart upload
      onProgress?.({
        stage: 'completing',
        progress: 90,
        message: 'Finalizing upload...'
      })

      const completeResponse = await fetch(`${apiBase}videos/${videoId}/uploads/multipart/complete`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uploadId,
          parts: uploadedParts
        })
      })

      if (!completeResponse.ok) {
        const error = await completeResponse.json().catch(() => ({ error: 'Failed to complete upload' }))
        throw new Error(error.error || 'Failed to complete upload')
      }

      onProgress?.({
        stage: 'done',
        progress: 100,
        message: 'Upload completed successfully!'
      })

      return { videoId, success: true }

    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Upload failed'
      onProgress?.({
        stage: 'error',
        progress: 0,
        message: 'Upload failed',
        error: errorMessage
      })
      return { videoId: '', success: false, error: errorMessage }
    } finally {
      setIsUploading(false)
    }
  }, [])

  const abortUpload = useCallback(async (videoId: string, uploadId: string): Promise<boolean> => {
    try {
      const apiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api/'
      const response = await fetch(`${apiBase}videos/${videoId}/uploads/multipart/abort`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uploadId })
      })
      return response.ok
    } catch {
      return false
    }
  }, [])

  return {
    uploadVideo,
    abortUpload,
    isUploading
  }
}