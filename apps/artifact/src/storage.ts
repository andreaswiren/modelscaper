import type { ApprovalCard, AssetSpec, ClipVariant, ProjectDirection } from '@modelscaper/schema';
import type { BudgetPolicy, ProviderInstanceConfig } from '@modelscaper/providers';

export interface AssetVersionSnapshot {
  versionId: string;
  assetId: string;
  version: number;
  parentVersionId: string | null;
  reason: string;
  spec: AssetSpec;
  thumbnailDataUrl?: string;
  createdAt: string;
}

const DB_NAME = 'modelscaper_studio_db_v1';
const STORE_VERSIONS = 'versions';
const STORE_KV = 'kv';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_VERSIONS)) {
        db.createObjectStore(STORE_VERSIONS, { keyPath: 'versionId' });
      }
      if (!db.objectStoreNames.contains(STORE_KV)) {
        db.createObjectStore(STORE_KV);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveVersionSnapshot(snapshot: AssetVersionSnapshot): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_VERSIONS, 'readwrite');
      tx.objectStore(STORE_VERSIONS).put(snapshot);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Graceful fallback if IndexedDB unavailable in private frame
  }
}

export async function loadAllVersionSnapshots(): Promise<AssetVersionSnapshot[]> {
  try {
    const db = await openDb();
    return await new Promise<AssetVersionSnapshot[]>((resolve, reject) => {
      const tx = db.transaction(STORE_VERSIONS, 'readonly');
      const req = tx.objectStore(STORE_VERSIONS).getAll();
      req.onsuccess = () => {
        const list = (req.result as AssetVersionSnapshot[]).sort((a, b) =>
          b.createdAt.localeCompare(a.createdAt)
        );
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveKv<T>(key: string, value: T): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_KV, 'readwrite');
      tx.objectStore(STORE_KV).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    try {
      localStorage.setItem(`ms_${key}`, JSON.stringify(value));
    } catch {
      // ignore
    }
  }
}

export async function loadKv<T>(key: string, fallback: T): Promise<T> {
  try {
    const db = await openDb();
    const res = await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_KV, 'readonly');
      const req = tx.objectStore(STORE_KV).get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => reject(req.error);
    });
    return res !== undefined ? res : fallback;
  } catch {
    try {
      const raw = localStorage.getItem(`ms_${key}`);
      return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  }
}

export interface ProjectBackupBundle {
  schemaVersion: '1.0.0';
  exportedAt: string;
  activeSpec: AssetSpec;
  versions: AssetVersionSnapshot[];
  clipVariants: ClipVariant[];
  approvalCards: ApprovalCard[];
  direction: ProjectDirection;
  budgetPolicy: BudgetPolicy;
  /** Secrets are deliberately stripped when exporting project backups */
  providersSanitized: Omit<ProviderInstanceConfig, 'secrets'>[];
}

export function buildProjectBackup(
  activeSpec: AssetSpec,
  versions: AssetVersionSnapshot[],
  clipVariants: ClipVariant[],
  approvalCards: ApprovalCard[],
  direction: ProjectDirection,
  budgetPolicy: BudgetPolicy,
  providers: ProviderInstanceConfig[]
): ProjectBackupBundle {
  return {
    schemaVersion: '1.0.0',
    exportedAt: new Date().toISOString(),
    activeSpec,
    versions,
    clipVariants,
    approvalCards,
    direction,
    budgetPolicy,
    providersSanitized: providers.map(({ secrets: _omitted, ...rest }) => rest)
  };
}
