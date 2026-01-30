"use client"

import { useState, useEffect, useCallback, useRef } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import Progress from "@/components/ui/progress"
import { AlertCircle, X, RotateCcw } from "lucide-react"
import { useMultipartUpload, type UploadProgress } from "@/hooks/use-multipart-upload"
import { apiUrl } from "@/lib/api"
import {
  MAX_RECORDING_SIZE,
  MAX_UPLOAD_RETRIES,
  RECORDING_FILENAME_PREFIX,
  RECORDING_FILE_EXTENSION
} from "@/constants/recording"
import { videoStorage } from "@/lib/video-storage"
import { toast } from "sonner"

interface RecordedVideoUploadModalProps {
  open: boolean
  onClose: () => void
  videoBlob: Blob
  defaultProjectSlug?: string
  onUploadComplete?: (videoId: string) => void
}

type ProjectListResponse = {
  slug: string
  name: string
}

type QuotaResponse = {
  storageBytesUsed: number
  storageBytesLimit: number
  videosCount: number
  videosLimit: number
}

export function RecordedVideoUploadModal({
  open,
  onClose,
  videoBlob,
  defaultProjectSlug,
  onUploadComplete
}: RecordedVideoUploadModalProps) {
  const { uploadVideo, isUploading } = useMultipartUpload()
  const [title, setTitle] = useState("")
  const [projectSlug, setProjectSlug] = useState(defaultProjectSlug || "")
  const [projects, setProjects] = useState<Array<{slug: string, name: string}>>([])
  const [loadingProjects, setLoadingProjects] = useState(false)
  const [uploadProgress, setUploadProgress] = useState<UploadProgress | null>(null)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null)
  const [retryCount, setRetryCount] = useState(0)
  const [canRetry, setCanRetry] = useState(false)
  const [quotaError, setQuotaError] = useState<string | null>(null)
  const [showConfirmClose, setShowConfirmClose] = useState(false)
  const [showCancelConfirm, setShowCancelConfirm] = useState(false)
  const recordedBlob = videoBlob
  const videoRef = useRef<HTMLVideoElement>(null)
  const [videoDuration, setVideoDuration] = useState<number | null>(null)

  useEffect(() => {
    if (recordedBlob && open) {
      const url = URL.createObjectURL(recordedBlob)
      setVideoPreviewUrl(url)
      
      // Extract duration from video blob
      const video = document.createElement('video')
      video.preload = 'metadata'
      video.onloadedmetadata = () => {
        if (Number.isFinite(video.duration) && video.duration > 0) {
          setVideoDuration(video.duration)
        }
        URL.revokeObjectURL(video.src)
      }
      video.onerror = () => {
        URL.revokeObjectURL(video.src)
      }
      video.src = url
      
      return () => {
        URL.revokeObjectURL(url)
        setVideoPreviewUrl(null)
      }
    }
  }, [recordedBlob, open])

  useEffect(() => {
    if (open) {
      setTitle("")
      setProjectSlug(defaultProjectSlug || "")
      setUploadProgress(null)
      setUploadError(null)
      setQuotaError(null)
      setRetryCount(0)
      setCanRetry(false)
    }
  }, [open, defaultProjectSlug])

  useEffect(() => {
    if (!open) return

    const fetchProjects = async () => {
      setLoadingProjects(true)
      try {
        const response = await fetch(apiUrl('/me/projects'), { credentials: 'include' })
        if (response.ok) {
          const data: ProjectListResponse[] = await response.json()
          setProjects(data)
        }
      } catch {
        // Failed to fetch projects
      } finally {
        setLoadingProjects(false)
      }
    }

    fetchProjects()
  }, [open])

  const checkQuota = useCallback(async (blobSize: number): Promise<{ canUpload: boolean; error?: string }> => {
    try {
      const response = await fetch(apiUrl('/me/quota'), { credentials: 'include' })
      if (!response.ok) {
        return { canUpload: true }
      }
      
      const data: QuotaResponse = await response.json()
      
      if (data.videosCount >= data.videosLimit) {
        return {
          canUpload: false,
          error: `Video quota exceeded. You have ${data.videosCount}/${data.videosLimit} videos. Please delete some videos or upgrade your plan.`
        }
      }
      
      const estimatedStorage = (data.storageBytesUsed || 0) + blobSize
      if (estimatedStorage > data.storageBytesLimit) {
        return {
          canUpload: false,
          error: `Storage quota exceeded. This recording (${(blobSize / 1024 / 1024).toFixed(1)}MB) would exceed your ${(data.storageBytesLimit / 1024 / 1024 / 1024).toFixed(1)}GB limit. Please delete some videos or upgrade your plan.`
        }
      }
      
      return { canUpload: true }
    } catch {
      return { canUpload: true }
    }
  }, [])

  const validateFileSize = useCallback((blob: Blob): { valid: boolean; error?: string } => {
    const sizeMB = blob.size / (1024 * 1024)
    
    if (blob.size > MAX_RECORDING_SIZE) {
      return {
        valid: false,
        error: `Recording is too large (${sizeMB.toFixed(1)}MB). Maximum size is 2GB. Please record a shorter video.`
      }
    }
    
    return { valid: true }
  }, [])

  const getErrorMessage = useCallback((error: string): string => {
    if (error.includes('quota exceeded')) {
      return 'Storage or video quota exceeded. Please delete some videos or upgrade your plan.'
    }
    if (error.includes('network') || error.includes('fetch')) {
      return 'Network error. Please check your connection and try again.'
    }
    if (error.includes('timeout')) {
      return 'Upload timed out. Please try again with a smaller file or better connection.'
    }
    return error || 'Upload failed. Please try again.'
  }, [])

  const cleanupBlob = useCallback(() => {
    if (videoPreviewUrl) {
      URL.revokeObjectURL(videoPreviewUrl)
      setVideoPreviewUrl(null)
    }
  }, [videoPreviewUrl])

  const handleUpload = useCallback(async () => {
    if (!title.trim() || !projectSlug || !recordedBlob) return
    
    setUploadError(null)
    setQuotaError(null)
    setCanRetry(false)
    
    const quotaCheck = await checkQuota(recordedBlob.size)
    if (!quotaCheck.canUpload) {
      setQuotaError(quotaCheck.error || 'Quota check failed')
      return
    }
    
    const sizeValidation = validateFileSize(recordedBlob)
    if (!sizeValidation.valid) {
      setUploadError(sizeValidation.error || 'File size validation failed')
      return
    }
    
    setUploadProgress(null)
    
    const file = new File([recordedBlob], `${RECORDING_FILENAME_PREFIX}${Date.now()}${RECORDING_FILE_EXTENSION}`, {
      type: recordedBlob.type || 'video/webm'
    })
    
    try {
      const result = await uploadVideo(file, projectSlug, title.trim(), {
        duration: videoDuration ?? undefined,
        onProgress: (progress) => {
          setUploadProgress(progress)
          if (progress.stage === 'error') {
            setUploadError(progress.error || 'Upload failed')
            if (retryCount < MAX_UPLOAD_RETRIES) {
              setCanRetry(true)
            }
          }
        }
      })
      
      if (result.success) {
        cleanupBlob()
        await videoStorage.clearVideo()
        onUploadComplete?.(result.videoId)
      } else if (retryCount < MAX_UPLOAD_RETRIES) {
        setUploadError(result.error || 'Upload failed')
        setCanRetry(true)
      } else {
        setUploadError(result.error || 'Upload failed')
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Upload failed'
      setUploadError(errorMessage)
      if (retryCount < MAX_UPLOAD_RETRIES) {
        setCanRetry(true)
      }
    }
  }, [title, projectSlug, recordedBlob, checkQuota, validateFileSize, uploadVideo, retryCount, cleanupBlob, onUploadComplete, videoDuration])

  const handleSaveForLater = async () => {
    if (!recordedBlob) return
    try {
      await videoStorage.saveVideo(recordedBlob, {
        title: title || "Untitled Recording",
        duration: videoDuration || 0,
        recordedAt: new Date().toISOString(),
        type: recordedBlob.type,
        projectSlug: projectSlug || undefined,
      })
      toast.success("Recording saved locally. You can load it next time.")
      cleanupBlob()
      onClose()
    } catch (err) {
      console.error("Failed to save for later:", err)
      toast.error("Failed to save recording locally.")
    }
  }

  const handleRetry = useCallback(() => {
    if (retryCount >= MAX_UPLOAD_RETRIES) {
      setUploadError('Maximum retry attempts reached. Please try again later.')
      return
    }
    
    setRetryCount(prev => prev + 1)
    setUploadError(null)
    setCanRetry(false)
    handleUpload()
  }, [retryCount, handleUpload])

  const handleClose = useCallback(() => {
    // Show confirmation if upload failed and can retry
    if (canRetry && uploadError) {
      setShowConfirmClose(true)
      return
    }
    
    // Show confirmation if upload is in progress or video is ready to upload
    if (isUploading || (recordedBlob && !uploadProgress?.stage)) {
      setShowCancelConfirm(true)
      return
    }
    
    cleanupBlob()
    onClose()
  }, [canRetry, uploadError, isUploading, recordedBlob, uploadProgress, cleanupBlob, onClose])

  const handleConfirmClose = useCallback(() => {
    setShowConfirmClose(false)
    cleanupBlob()
    onClose()
  }, [cleanupBlob, onClose])

  const handleCancelClose = useCallback(() => {
    setShowConfirmClose(false)
  }, [])

  const handleConfirmCancel = useCallback(() => {
    setShowCancelConfirm(false)
    cleanupBlob()
    onClose()
  }, [cleanupBlob, onClose])

  const handleCancelCancel = useCallback(() => {
    setShowCancelConfirm(false)
  }, [])

  if (!open) {
    return null
  }

  const canUpload = Boolean(title.trim() && projectSlug && recordedBlob && !quotaError)
  const videoSizeMB = recordedBlob ? (recordedBlob.size / (1024 * 1024)).toFixed(1) : '0'

  return (
    <div className="fixed inset-0 z-[70]">
      <div className="absolute inset-0 bg-black/50" onClick={handleClose} />
      <div className="relative z-10 flex h-full items-center justify-center px-4 py-6 sm:px-6 sm:py-10">
        <div
          className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-lg border bg-background p-4 shadow-lg sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="recorded-video-upload-modal-title"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="mb-3 flex items-center justify-between">
            <div id="recorded-video-upload-modal-title" className="text-base font-medium">
              Upload Recording
            </div>
            <Button variant="ghost" size="sm" onClick={handleClose} aria-label="Close upload modal" disabled={isUploading}>
              <X className="size-4" />
            </Button>
          </div>

          {/* Video Preview */}
          {videoPreviewUrl && (
            <div className="mb-4 rounded-md border overflow-hidden bg-muted">
              <video
                ref={videoRef}
                src={videoPreviewUrl}
                controls
                className="w-full max-h-64 object-contain"
                preload="metadata"
              />
              <div className="px-3 py-2 text-xs text-muted-foreground bg-muted/50">
                Size: {videoSizeMB}MB • Duration: {videoRef.current?.duration ? `${Math.round(videoRef.current.duration)}s` : 'Loading...'}
              </div>
            </div>
          )}

          {/* Quota Error */}
          {quotaError && (
            <div className="mb-3 rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              <div className="flex items-center gap-2">
                <AlertCircle className="size-4" />
                {quotaError}
              </div>
            </div>
          )}

          {/* Upload Error */}
          {uploadError && (
            <div className="mb-3 rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              <div className="flex items-center gap-2 mb-2">
                <AlertCircle className="size-4" />
                {getErrorMessage(uploadError)}
              </div>
              {canRetry && (
                <Button
                  onClick={handleRetry}
                  variant="outline"
                  size="sm"
                  className="mt-2"
                >
                  <RotateCcw className="mr-2 size-4" />
                  Retry ({retryCount}/{MAX_UPLOAD_RETRIES})
                </Button>
              )}
            </div>
          )}

          {/* Form Fields */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="title">Title</Label>
              <Input
                id="title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && canUpload && !isUploading) {
                    e.preventDefault()
                    handleUpload()
                  }
                }}
                placeholder="Enter a title for your recording"
                disabled={isUploading}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="project">Project</Label>
              <select
                id="project"
                className="h-9 w-full rounded-md border bg-background px-2 text-sm disabled:opacity-70"
                value={projectSlug}
                onChange={(e) => setProjectSlug(e.target.value)}
                disabled={Boolean(defaultProjectSlug) || loadingProjects || isUploading}
              >
                <option value="">
                  {loadingProjects ? 'Loading projects...' : 'Select a project'}
                </option>
                {projects.map((project) => (
                  <option key={project.slug} value={project.slug}>
                    {project.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Upload Progress */}
          {(isUploading || uploadProgress) && (
            <div className="mt-4">
              <Progress value={uploadProgress?.progress || 0} />
              <div className="mt-1 text-xs text-muted-foreground">
                {uploadProgress?.message || 'Preparing upload...'}
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div className="mt-4 flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={handleClose}
              disabled={isUploading}
            >
              Cancel
            </Button>
            <Button
              onClick={handleUpload}
              disabled={!canUpload || isUploading || uploadProgress?.stage === 'done'}
            >
              {isUploading ? 'Uploading…' : uploadProgress?.stage === 'done' ? 'Done' : 'Upload'}
            </Button>
          </div>
        </div>
      </div>

      {/* Confirmation Modal for Discarding Failed Upload */}
      {showConfirmClose && (
        <div className="fixed inset-0 z-[80]">
          <div className="absolute inset-0 bg-black/50" onClick={handleCancelClose} />
          <div className="relative z-10 flex h-full items-center justify-center px-4 py-6 sm:px-6 sm:py-10">
            <div
              className="w-full max-w-sm rounded-lg border bg-background p-4 shadow-lg"
              role="dialog"
              aria-modal="true"
              aria-labelledby="confirm-close-modal-title"
              onClick={(e) => e.stopPropagation()}
            >
              <div id="confirm-close-modal-title" className="text-base font-medium mb-2">
                Discard Recording?
              </div>
              <div className="text-sm text-muted-foreground mb-4">
                Upload failed. Closing will discard the recording. This action cannot be undone.
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={handleCancelClose}>
                  Keep Recording
                </Button>
                <Button
                  variant="secondary"
                  onClick={handleSaveForLater}
                  className="bg-blue-600 hover:bg-blue-700 text-white border-none"
                >
                  Save and Close
                </Button>
                <Button variant="destructive" onClick={handleConfirmClose}>
                  Discard
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal for Cancel Upload */}
      {showCancelConfirm && (
        <div className="fixed inset-0 z-[80]">
          <div className="absolute inset-0 bg-black/50" onClick={handleCancelCancel} />
          <div className="relative z-10 flex h-full items-center justify-center px-4 py-6 sm:px-6 sm:py-10">
            <div
              className="w-full max-w-sm rounded-lg border bg-background p-4 shadow-lg"
              role="dialog"
              aria-modal="true"
              aria-labelledby="cancel-confirm-modal-title"
              onClick={(e) => e.stopPropagation()}
            >
              <div id="cancel-confirm-modal-title" className="text-base font-medium mb-2">
                Cancel Upload?
              </div>
              <div className="text-sm text-muted-foreground mb-4">
                {isUploading 
                  ? 'Your upload is in progress. Canceling will discard the recording and stop the upload.'
                  : 'Are you sure you want to cancel? Your recording will be discarded.'}
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={handleCancelCancel}>
                  Keep Recording
                </Button>
                <Button
                  variant="secondary"
                  onClick={handleSaveForLater}
                  className="bg-blue-600 hover:bg-blue-700 text-white border-none"
                >
                  Save and Close
                </Button>
                <Button variant="destructive" onClick={handleConfirmCancel}>
                  Yes, Cancel
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

