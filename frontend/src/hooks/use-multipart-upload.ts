"use client";

import { useState, useCallback } from "react";
import { apiUrl } from "@/lib/api";

export interface UploadProgress {
  stage:
    | "creating"
    | "initiating"
    | "uploading"
    | "completing"
    | "done"
    | "error";
  progress: number;
  message: string;
  error?: string;
}

export interface MultipartUploadOptions {
  onProgress?: (progress: UploadProgress) => void;
  chunkSize?: number;
  maxRetries?: number;
  concurrency?: number;
}

export interface MultipartUploadResult {
  videoId: string;
  success: boolean;
  error?: string;
}

const DEFAULT_CHUNK_SIZE = 5 * 1024 * 1024; // 5MB
const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_CONCURRENCY = 3;

function parseEnvConcurrency(): number | undefined {
  const raw = import.meta.env.VITE_UPLOAD_CONCURRENCY;
  if (raw == null) return undefined;
  const value = Number.parseInt(String(raw), 10);
  if (Number.isNaN(value) || value <= 0) {
    console.warn(
      "[upload] Ignoring invalid VITE_UPLOAD_CONCURRENCY value:",
      raw,
    );
    return undefined;
  }
  return value;
}

const ENV_UPLOAD_CONCURRENCY = parseEnvConcurrency();

function resolveConcurrency(optionValue?: number): number {
  const candidate =
    optionValue ?? ENV_UPLOAD_CONCURRENCY ?? DEFAULT_CONCURRENCY;
  if (candidate == null || Number.isNaN(candidate) || candidate <= 0) {
    return DEFAULT_CONCURRENCY;
  }
  return Math.max(1, Math.floor(candidate));
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function readTeamID(payload: unknown): string | undefined {
  const record = asRecord(payload);
  if (!record) return undefined;
  const teamID =
    record.teamId ?? record.teamID ?? record.team_id ?? record.team;
  return typeof teamID === "string" && teamID.trim() ? teamID.trim() : undefined;
}

async function ensureReflectionsScopeForActiveTeam(
  projectSlug: string,
): Promise<string | undefined> {
  if (projectSlug !== "reflections") {
    return undefined;
  }

  const [meRes, infoRes] = await Promise.all([
    fetch(apiUrl("auth/me"), { credentials: "include", cache: "no-store" }),
    fetch(apiUrl("projects/reflections/info"), {
      credentials: "include",
      cache: "no-store",
    }),
  ]);

  if (infoRes.status === 404) {
    throw new Error(
      "Reflections project is not ready for this team yet. Refresh team context and retry.",
    );
  }
  if (!infoRes.ok) {
    throw new Error(
      "Unable to verify the reflections project for this team. Please retry.",
    );
  }

  const projectInfo = await infoRes.json().catch(() => ({}));
  const projectTeamID = readTeamID(projectInfo);

  if (!meRes.ok) {
    return undefined;
  }

  const mePayload = await meRes.json().catch(() => ({}));
  const meRecord = asRecord(mePayload);
  const activeTeamID = readTeamID(meRecord?.team);

  if (activeTeamID && projectTeamID && activeTeamID !== projectTeamID) {
    throw new Error(
      "Reflections project mismatch detected for the active team. Switch to the correct team and retry.",
    );
  }

  return activeTeamID;
}

export function useMultipartUpload() {
  const [isUploading, setIsUploading] = useState(false);

  const uploadVideo = useCallback(
    async (
      file: File,
      projectSlug: string,
      title: string,
      options: MultipartUploadOptions & {
        duration?: number;
        isScreenRecording?: boolean;
      } = {},
    ): Promise<MultipartUploadResult> => {
      const {
        onProgress,
        chunkSize: optionChunkSize,
        maxRetries: optionMaxRetries,
        concurrency: optionConcurrency,
        duration,
        // isScreenRecording is metadata only - duration handling differs between recordings (timer) and uploads (metadata)
      } = options;

      const chunkSize = optionChunkSize ?? DEFAULT_CHUNK_SIZE;
      const maxRetries = optionMaxRetries ?? DEFAULT_MAX_RETRIES;
      const concurrency = resolveConcurrency(optionConcurrency);

      setIsUploading(true);

      try {
        const expectedTeamID =
          await ensureReflectionsScopeForActiveTeam(projectSlug);

        // Stage 1: Create video
        onProgress?.({
          stage: "creating",
          progress: 0,
          message: "Creating video record...",
        });

        const createResponse = await fetch(apiUrl("videos"), {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            projectSlug,
            title,
            filename: file.name,
            size: file.size,
            duration: duration, // Send duration if available
          }),
        });

        if (!createResponse.ok) {
          const error = await createResponse
            .json()
            .catch(() => ({ error: "Failed to create video" }));
          throw new Error(error.error || "Failed to create video");
        }

        const createData = await createResponse.json();
        const videoId = createData.id;
        const initiateUrl = createData.upload?.initiateUrl;
        const createdTeamID = readTeamID(createData);
        const createdProjectSlug =
          typeof createData?.projectSlug === "string"
            ? createData.projectSlug
            : undefined;

        if (
          projectSlug === "reflections" &&
          expectedTeamID &&
          createdTeamID &&
          expectedTeamID !== createdTeamID
        ) {
          throw new Error(
            "Reflection upload was created under a different team. Refresh and retry from the correct team.",
          );
        }
        if (
          projectSlug === "reflections" &&
          createdProjectSlug &&
          createdProjectSlug !== "reflections"
        ) {
          throw new Error(
            "Reflection upload resolved to an unexpected project. Refresh team context and retry.",
          );
        }

        if (!initiateUrl) {
          throw new Error("No upload URL provided");
        }

        // Stage 2: Initiate multipart upload
        onProgress?.({
          stage: "initiating",
          progress: 5,
          message: "Initiating upload...",
        });

        const initiateResponse = await fetch(
          apiUrl(`videos/${videoId}/uploads/multipart/initiate`),
          {
            method: "POST",
            credentials: "include",
          },
        );

        if (!initiateResponse.ok) {
          const error = await initiateResponse
            .json()
            .catch(() => ({ error: "Failed to initiate upload" }));
          throw new Error(error.error || "Failed to initiate upload");
        }

        const initiateData = await initiateResponse.json();
        const uploadId = initiateData.uploadId;

        // Stage 3: Split file into chunks and upload
        onProgress?.({
          stage: "uploading",
          progress: 10,
          message: "Preparing file chunks...",
        });

        const totalChunks = Math.ceil(file.size / chunkSize);
        const chunks: Array<{ number: number; data: Blob; etag?: string }> = [];

        for (let i = 0; i < totalChunks; i++) {
          const start = i * chunkSize;
          const end = Math.min(start + chunkSize, file.size);
          chunks.push({
            number: i + 1,
            data: file.slice(start, end),
          });
        }

        // Upload chunks with concurrency control
        const uploadedParts: Array<{ PartNumber: number; ETag: string }> = [];
        let completedChunks = 0;

        const uploadChunk = async (
          chunk: (typeof chunks)[0],
          retryCount = 0,
        ): Promise<void> => {
          try {
            // Get signed URL for this chunk
            const partsResponse = await fetch(
              apiUrl(`videos/${videoId}/uploads/multipart/parts`),
              {
                method: "POST",
                credentials: "include",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  uploadId,
                  parts: [chunk.number],
                }),
              },
            );

            if (!partsResponse.ok) {
              throw new Error(
                `Failed to get upload URL for part ${chunk.number}`,
              );
            }

            const partsData = await partsResponse.json();
            const partInfo = partsData.parts[0];

            if (!partInfo?.url) {
              throw new Error(`No upload URL for part ${chunk.number}`);
            }

            // Upload the chunk
            const uploadResponse = await fetch(partInfo.url, {
              method: "PUT",
              body: chunk.data,
              headers: partInfo.headers || {},
            });

            if (!uploadResponse.ok) {
              throw new Error(`Failed to upload part ${chunk.number}`);
            }

            const etag =
              uploadResponse.headers.get("etag") ||
              uploadResponse.headers.get("ETag");
            if (!etag) {
              throw new Error(`No ETag received for part ${chunk.number}`);
            }

            uploadedParts.push({
              PartNumber: chunk.number,
              ETag: etag.replace(/"/g, ""), // Remove quotes if present
            });

            completedChunks++;
            const uploadProgress = 10 + (completedChunks / totalChunks) * 80;
            onProgress?.({
              stage: "uploading",
              progress: uploadProgress,
              message: `Uploading... ${completedChunks}/${totalChunks} parts`,
            });
          } catch (error) {
            if (retryCount < maxRetries) {
              // Retry with exponential backoff
              const delay = Math.pow(2, retryCount) * 1000;
              await new Promise((resolve) => setTimeout(resolve, delay));
              return uploadChunk(chunk, retryCount + 1);
            }
            throw error;
          }
        };

        const workerCount = Math.max(1, Math.min(concurrency, chunks.length));
        let nextIndex = 0;

        const workers = Array.from({ length: workerCount }, async () => {
          while (nextIndex < chunks.length) {
            const currentIndex = nextIndex;
            nextIndex += 1;
            const chunk = chunks[currentIndex];
            if (!chunk) {
              return;
            }
            await uploadChunk(chunk);
          }
        });

        await Promise.all(workers);

        // Stage 4: Complete multipart upload
        onProgress?.({
          stage: "completing",
          progress: 90,
          message: "Finalizing upload...",
        });

        const sortedParts = [...uploadedParts].sort(
          (a, b) => a.PartNumber - b.PartNumber,
        );

        const completeResponse = await fetch(
          apiUrl(`videos/${videoId}/uploads/multipart/complete`),
          {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              uploadId,
              parts: sortedParts,
            }),
          },
        );

        if (!completeResponse.ok) {
          const error = await completeResponse
            .json()
            .catch(() => ({ error: "Failed to complete upload" }));
          throw new Error(error.error || "Failed to complete upload");
        }

        onProgress?.({
          stage: "done",
          progress: 100,
          message: "Upload completed successfully!",
        });

        return { videoId, success: true };
      } catch (error) {
        const errorMessage =
          error instanceof Error ? error.message : "Upload failed";
        onProgress?.({
          stage: "error",
          progress: 0,
          message: "Upload failed",
          error: errorMessage,
        });
        return { videoId: "", success: false, error: errorMessage };
      } finally {
        setIsUploading(false);
      }
    },
    [],
  );

  const abortUpload = useCallback(
    async (videoId: string, uploadId: string): Promise<boolean> => {
      try {
        const response = await fetch(
          apiUrl(`videos/${videoId}/uploads/multipart/abort`),
          {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ uploadId }),
          },
        );
        return response.ok;
      } catch {
        return false;
      }
    },
    [],
  );

  return {
    uploadVideo,
    abortUpload,
    isUploading,
  };
}
