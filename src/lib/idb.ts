/** Shown beside a save the device could not store: it is still being sent, but a restart would lose it. */
export const NOT_STORED_MESSAGE = "Not saved on this device. Keep TripCast open until it is sent.";

export interface PendingSave {
  id: string;
  // Trip this save was MADE for (the trip the form was opened on) and its title for messages. Optional so records
  // written before multi-trip still load: the store keeps whole objects, so no schema or DB_VERSION change is needed.
  tripId?: string;
  tripTitle?: string;
  data: {
    title?: string;
    note?: string;
    locationLabel?: string;
    showInStory: boolean;
    lat: number;
    lon: number;
    imageSize: "compact" | "medium" | "large";
    source: string;
    missionId?: string;
    happenedAt?: number;
    // For traveler state
    moodValue?: string;
    energyLevel?: string;
    stomachLevel?: string;
    stressLevel?: string;
    schedulePressureLevel?: string;
    statusNote?: string;
    // For regressions fixed
    stagedTransactionIds?: string[];
    awardBadgeType?: string;
    prefill?: {
      completeMission?: boolean;
      mysteryReveal?: boolean;
    };
  };
  imageBlob?: Blob;
  imageType?: string;
  imageWidth?: number;
  imageHeight?: number;
  imageAlreadyCompressed?: boolean;
  // The photo once it is uploaded, so a retry sends the Story with it instead of uploading again.
  uploaded?: { imageId: string; width?: number; height?: number };
  // The server refused this save (a rejection, not a network failure): it is never retried on its own.
  rejected?: boolean;
  // In memory only: the device could not store this save, so a restart loses it.
  notStored?: boolean;
  status: "uploading" | "saving" | "failed" | "link-failed";
  progress: number; // 0 to 100
  error?: string;
  createdAt: number;
  // Crash recovery: persisted after checkpoint creation, before transaction linking
  checkpointId?: string;
  linkStatus?: "pending" | "failed" | "ok";
  // Exponential backoff
  retryCount: number;
  nextRetryAt?: number; // epoch ms; when set, auto-retry fires after this time
}

const DB_NAME = "tripcast_bg_saves";
const STORE_NAME = "saves";
const DB_VERSION = 1;

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
  });
}

export async function savePendingSave(save: PendingSave): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.put(save);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve();
  });
}

export async function deletePendingSave(id: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.delete(id);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve();
  });
}

export async function getAllPendingSaves(): Promise<PendingSave[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readonly");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.getAll();
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}
