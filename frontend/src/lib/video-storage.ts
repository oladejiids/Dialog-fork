/**
 * Utility for storing video/audio blobs locally using IndexedDB.
 * This is used to save recordings when a user cancels an upload.
 */

const DB_NAME = 'video_recordings_db';
const STORE_NAME = 'last_recording';
const DB_VERSION = 1;

export interface SavedVideoMetadata {
  title: string;
  duration: number;
  recordedAt: string;
  type: string;
  projectSlug?: string;
}

export interface SavedVideo {
  blob: Blob;
  metadata: SavedVideoMetadata;
}

class VideoStorage {
  private db: IDBDatabase | null = null;

  private async getDB(): Promise<IDBDatabase> {
    if (this.db) return this.db;

    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onerror = () => reject(new Error('Failed to open database'));

      request.onsuccess = () => {
        this.db = request.result;
        resolve(request.result);
      };

      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
    });
  }

  /**
   * Saves a video blob and its metadata.
   * Overwrites any existing saved video.
   */
  async saveVideo(blob: Blob, metadata: SavedVideoMetadata): Promise<void> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction([STORE_NAME], 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      
      const request = store.put({ blob, metadata }, 'current');

      request.onsuccess = () => resolve();
      request.onerror = () => reject(new Error('Failed to save video'));
    });
  }

  /**
   * Retrieves the last saved video.
   */
  async getLastVideo(): Promise<SavedVideo | null> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction([STORE_NAME], 'readonly');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.get('current');

      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(new Error('Failed to retrieve video'));
    });
  }

  /**
   * Clears the last saved video.
   */
  async clearVideo(): Promise<void> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction([STORE_NAME], 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.delete('current');

      request.onsuccess = () => resolve();
      request.onerror = () => reject(new Error('Failed to clear video'));
    });
  }

  /**
   * Checks if a video is currently saved.
   */
  async hasSavedVideo(): Promise<boolean> {
    const video = await this.getLastVideo();
    return !!video;
  }
}

export const videoStorage = new VideoStorage();
