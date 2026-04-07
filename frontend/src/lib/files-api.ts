import { apiUrl } from "@/lib/api";
import { throwApiError } from "@/lib/error-handler";

export const MAX_ATTACHMENT_SIZE_BYTES = 25 * 1024 * 1024;
export const MAX_ATTACHMENTS_PER_ACTION = 5;

export type FileContextType =
  | "project"
  | "project_spec"
  | "task"
  | "task_comment"
  | "broadcast"
  | "broadcast_reply"
  | "call"
  | "meeting"
  | "call_chat"
  | "video";

export type FileAsset = {
  id: string;
  teamId?: string;
  projectSlug?: string | null;
  name: string;
  mimeType: string;
  sizeBytes: number;
  storageKey?: string;
  checksum?: string | null;
  state?: "pending" | "ready" | "failed";
  previewable: boolean;
  uploadedBy?: string | null;
  createdAt?: string;
  updatedAt?: string;
};

export type ContextFileItem = {
  id: string;
  fileId: string;
  contextType: FileContextType;
  contextId: string;
  attachedBy?: string | null;
  caption?: string | null;
  createdAt?: string;
  file: FileAsset;
};

export type FileOriginLink = {
  id: string;
  contextType: FileContextType;
  contextId: string;
  caption?: string | null;
  createdAt: string;
  viewPath?: string;
  viewLabel?: string;
  projectSlug?: string | null;
};

type MultipartPartRequest = {
  uploadId: string;
  parts: number[];
};

type MultipartPartResponse = {
  parts: Array<{
    partNumber: number;
    url: string;
    headers?: Record<string, string>;
  }>;
};

type CreateFileResponse = {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  state: string;
  previewable: boolean;
  upload: {
    type: "multipart";
    initiateUrl: string;
  };
};

export type UploadProgress = {
  stage: "creating" | "initiating" | "uploading" | "completing" | "done";
  progress: number;
  message: string;
};

export type FileListFilters = {
  project?: string;
  contextType?: FileContextType;
  contextId?: string;
  uploader?: string;
  mime?: string;
  q?: string;
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
  offset?: number;
};

export type ProjectSpecContent = {
  goals: string;
  features: string;
  systems: string;
  assets: string;
  testing: string;
  releaseNotes: string;
  [key: string]: string;
};

export type ProjectSpec = {
  id: string;
  teamId?: string;
  projectSlug: string;
  content: ProjectSpecContent;
  lastVersion: number;
  lastUpdatedBy?: string | null;
  lastSummary?: string | null;
  createdAt?: string;
  updatedAt?: string;
};

export type ProjectSpecVersion = {
  id: string;
  specId: string;
  version: number;
  content: ProjectSpecContent;
  summary?: string | null;
  changedBy?: string | null;
  createdAt: string;
};

const DEFAULT_CHUNK_SIZE = 5 * 1024 * 1024;
const DEFAULT_RETRIES = 3;

function ensureAttachmentConstraints(file: File) {
  if (file.size <= 0) {
    throw new Error(`"${file.name}" is empty.`);
  }
  if (file.size > MAX_ATTACHMENT_SIZE_BYTES) {
    throw new Error(`"${file.name}" exceeds 25MB.`);
  }
}

async function readJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  if (!text) return {} as T;
  return JSON.parse(text) as T;
}

export async function createFileAsset(params: {
  file: File;
  projectSlug?: string;
  checksum?: string;
}): Promise<CreateFileResponse> {
  const response = await fetch(apiUrl("files"), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: params.file.name,
      mimeType: params.file.type || "application/octet-stream",
      sizeBytes: params.file.size,
      projectSlug: params.projectSlug,
      checksum: params.checksum,
    }),
  });
  if (!response.ok) {
    await throwApiError(response, "Failed to create file");
  }
  return readJson<CreateFileResponse>(response);
}

export function getFileDownloadUrl(fileId: string): string {
  return apiUrl(`files/${fileId}/download`);
}

export function getFilePreviewUrl(fileId: string): string {
  return apiUrl(`files/${fileId}/preview`);
}

export async function deleteFileAsset(fileId: string): Promise<void> {
  const response = await fetch(apiUrl(`files/${fileId}`), {
    method: "DELETE",
    credentials: "include",
  });
  if (!response.ok) {
    await throwApiError(response, "Failed to delete file");
  }
}

export async function listFileOrigins(fileId: string): Promise<FileOriginLink[]> {
  const response = await fetch(apiUrl(`files/${fileId}/links`), {
    credentials: "include",
    cache: "no-store",
  });
  if (!response.ok) {
    await throwApiError(response, "Failed to load file origins");
  }
  const data = await readJson<{ items?: FileOriginLink[] }>(response);
  return Array.isArray(data.items) ? data.items : [];
}

export async function listFilesHub(filters: FileListFilters = {}): Promise<{
  items: FileAsset[];
  total: number;
}> {
  const query = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      query.set(key, String(value));
    }
  });
  const url = query.toString() ? `files?${query.toString()}` : "files";
  const response = await fetch(apiUrl(url), {
    credentials: "include",
    cache: "no-store",
  });
  if (!response.ok) {
    await throwApiError(response, "Failed to load files");
  }
  return readJson<{ items: FileAsset[]; total: number }>(response);
}

export async function listContextFiles(
  contextType: FileContextType,
  contextId: string,
): Promise<ContextFileItem[]> {
  const response = await fetch(apiUrl(`contexts/${contextType}/${contextId}/files`), {
    credentials: "include",
    cache: "no-store",
  });
  if (!response.ok) {
    await throwApiError(response, "Failed to load attachments");
  }
  const data = await readJson<{ items?: ContextFileItem[] }>(response);
  return Array.isArray(data.items) ? data.items : [];
}

export async function attachFilesToContext(params: {
  contextType: FileContextType;
  contextId: string;
  fileIds: string[];
  caption?: string;
}): Promise<ContextFileItem[]> {
  const response = await fetch(
    apiUrl(`contexts/${params.contextType}/${params.contextId}/files`),
    {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fileIds: params.fileIds,
        caption: params.caption,
      }),
    },
  );
  if (!response.ok) {
    await throwApiError(response, "Failed to attach files");
  }
  const data = await readJson<{ items?: ContextFileItem[] }>(response);
  return Array.isArray(data.items) ? data.items : [];
}

export async function removeContextFile(params: {
  contextType: FileContextType;
  contextId: string;
  fileId: string;
}): Promise<void> {
  const response = await fetch(
    apiUrl(
      `contexts/${params.contextType}/${params.contextId}/files/${params.fileId}`,
    ),
    {
      method: "DELETE",
      credentials: "include",
    },
  );
  if (!response.ok) {
    await throwApiError(response, "Failed to remove file");
  }
}

export async function uploadFileAsset(params: {
  file: File;
  projectSlug?: string;
  chunkSize?: number;
  onProgress?: (progress: UploadProgress) => void;
}): Promise<FileAsset> {
  const chunkSize = params.chunkSize ?? DEFAULT_CHUNK_SIZE;
  ensureAttachmentConstraints(params.file);

  params.onProgress?.({
    stage: "creating",
    progress: 0,
    message: "Creating file record",
  });

  const created = await createFileAsset({
    file: params.file,
    projectSlug: params.projectSlug,
  });
  const fileId = created.id;

  params.onProgress?.({
    stage: "initiating",
    progress: 5,
    message: "Initiating multipart upload",
  });

  const initResponse = await fetch(
    apiUrl(`files/${fileId}/uploads/multipart/initiate`),
    {
      method: "POST",
      credentials: "include",
    },
  );
  if (!initResponse.ok) {
    await throwApiError(initResponse, "Failed to initiate upload");
  }
  const initData = await readJson<{ uploadId: string }>(initResponse);
  const uploadId = initData.uploadId;

  const totalChunks = Math.ceil(params.file.size / chunkSize);
  const partsUploaded: Array<{ PartNumber: number; ETag: string }> = [];

  for (let i = 0; i < totalChunks; i += 1) {
    const partNumber = i + 1;
    const start = i * chunkSize;
    const end = Math.min(start + chunkSize, params.file.size);
    const blob = params.file.slice(start, end);

    let retries = 0;
    let uploaded = false;
    while (!uploaded && retries <= DEFAULT_RETRIES) {
      try {
        const partsResponse = await fetch(
          apiUrl(`files/${fileId}/uploads/multipart/parts`),
          {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              uploadId,
              parts: [partNumber],
            } satisfies MultipartPartRequest),
          },
        );
        if (!partsResponse.ok) {
          await throwApiError(partsResponse, "Failed to request upload part");
        }
        const partData = await readJson<MultipartPartResponse>(partsResponse);
        const signed = partData.parts[0];
        if (!signed?.url) {
          throw new Error("Missing upload URL");
        }

        const putRes = await fetch(signed.url, {
          method: "PUT",
          body: blob,
          headers: signed.headers || {},
        });
        if (!putRes.ok) {
          throw new Error(`Part ${partNumber} upload failed`);
        }
        const etag = putRes.headers.get("etag") || putRes.headers.get("ETag");
        if (!etag) {
          throw new Error(`Part ${partNumber} missing ETag`);
        }
        partsUploaded.push({
          PartNumber: partNumber,
          ETag: etag.replace(/"/g, ""),
        });

        const progress = 5 + Math.floor(((i + 1) / totalChunks) * 85);
        params.onProgress?.({
          stage: "uploading",
          progress,
          message: `Uploading ${i + 1}/${totalChunks}`,
        });
        uploaded = true;
      } catch (error) {
        retries += 1;
        if (retries > DEFAULT_RETRIES) {
          try {
            await fetch(apiUrl(`files/${fileId}/uploads/multipart/abort`), {
              method: "POST",
              credentials: "include",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ uploadId }),
            });
          } catch {
            // Ignore abort errors.
          }
          throw error;
        }
        await new Promise((resolve) =>
          setTimeout(resolve, Math.pow(2, retries - 1) * 500),
        );
      }
    }
  }

  params.onProgress?.({
    stage: "completing",
    progress: 95,
    message: "Finalizing upload",
  });

  const completeResponse = await fetch(
    apiUrl(`files/${fileId}/uploads/multipart/complete`),
    {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uploadId,
        parts: [...partsUploaded].sort((a, b) => a.PartNumber - b.PartNumber),
      }),
    },
  );
  if (!completeResponse.ok) {
    await throwApiError(completeResponse, "Failed to complete upload");
  }

  params.onProgress?.({
    stage: "done",
    progress: 100,
    message: "Upload complete",
  });

  const fileResponse = await fetch(apiUrl(`files/${fileId}`), {
    credentials: "include",
    cache: "no-store",
  });
  if (!fileResponse.ok) {
    await throwApiError(fileResponse, "Failed to load uploaded file");
  }
  return readJson<FileAsset>(fileResponse);
}

export async function uploadAndAttachFiles(params: {
  files: File[];
  contextType: FileContextType;
  contextId: string;
  projectSlug?: string;
  onProgress?: (fileName: string, progress: UploadProgress) => void;
}): Promise<ContextFileItem[]> {
  if (params.files.length > MAX_ATTACHMENTS_PER_ACTION) {
    throw new Error("You can attach up to 5 files at a time.");
  }
  const uploaded: FileAsset[] = [];
  for (const file of params.files) {
    const uploadedFile = await uploadFileAsset({
      file,
      projectSlug: params.projectSlug,
      onProgress: (progress) => params.onProgress?.(file.name, progress),
    });
    uploaded.push(uploadedFile);
  }
  return attachFilesToContext({
    contextType: params.contextType,
    contextId: params.contextId,
    fileIds: uploaded.map((item) => item.id),
  });
}

export async function getProjectSpec(projectSlug: string): Promise<ProjectSpec> {
  const response = await fetch(apiUrl(`projects/${projectSlug}/spec`), {
    credentials: "include",
    cache: "no-store",
  });
  if (!response.ok) {
    await throwApiError(response, "Failed to load project spec");
  }
  return readJson<ProjectSpec>(response);
}

export async function updateProjectSpec(params: {
  projectSlug: string;
  content: ProjectSpecContent;
  summary?: string;
}): Promise<ProjectSpec> {
  const response = await fetch(apiUrl(`projects/${params.projectSlug}/spec`), {
    method: "PUT",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      content: params.content,
      summary: params.summary,
    }),
  });
  if (!response.ok) {
    await throwApiError(response, "Failed to save project spec");
  }
  return readJson<ProjectSpec>(response);
}

export async function listProjectSpecVersions(
  projectSlug: string,
): Promise<ProjectSpecVersion[]> {
  const response = await fetch(apiUrl(`projects/${projectSlug}/spec/versions`), {
    credentials: "include",
    cache: "no-store",
  });
  if (!response.ok) {
    await throwApiError(response, "Failed to load spec versions");
  }
  const data = await readJson<{ items?: ProjectSpecVersion[] }>(response);
  return Array.isArray(data.items) ? data.items : [];
}

export async function restoreProjectSpecVersion(params: {
  projectSlug: string;
  versionId: string;
}): Promise<ProjectSpec> {
  const response = await fetch(
    apiUrl(
      `projects/${params.projectSlug}/spec/versions/${params.versionId}/restore`,
    ),
    {
      method: "POST",
      credentials: "include",
    },
  );
  if (!response.ok) {
    await throwApiError(response, "Failed to restore spec version");
  }
  return readJson<ProjectSpec>(response);
}
