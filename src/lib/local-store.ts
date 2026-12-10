import fs from 'fs';
import { createMemoryDataStore, type DataStore } from '@/core/mutations';
import type { DatabaseSnapshot } from '@/core/types';
import { buildCleanDb } from './mock-seed';
import { hydrateSnapshot, resolveLocalDataPath, writeJsonFileAtomic } from './storage';

function getDbPath(): string {
  return resolveLocalDataPath(['.data', 'db.json'], process.env.DATA_PATH);
}

// Bộ nhớ đệm in-memory để đảm bảo ứng dụng không bao giờ bị crash kể cả khi môi trường cấm ghi đĩa
let inMemoryDb: DatabaseSnapshot | null = null;

function ensureFile(): DatabaseSnapshot {
  if (inMemoryDb) {
    return inMemoryDb;
  }

  const dbPath = getDbPath();
  try {
    if (fs.existsSync(dbPath)) {
      const raw = fs.readFileSync(dbPath, 'utf8');
      inMemoryDb = hydrateSnapshot(JSON.parse(raw) as DatabaseSnapshot);
      return inMemoryDb;
    }
  } catch (readErr) {
    console.warn('[local-store] Cảnh báo đọc tệp db.json, chuyển sang nạp cơ sở dữ liệu sạch:', readErr);
  }

  const seed = hydrateSnapshot(buildCleanDb());
  inMemoryDb = seed;
  writeJsonFileAtomic(dbPath, seed, { softFail: true, logTag: 'local-store' });

  return inMemoryDb;
}

export function resetLocalDb(): DatabaseSnapshot {
  const seed = hydrateSnapshot(buildCleanDb());
  inMemoryDb = seed;
  writeJsonFileAtomic(getDbPath(), seed, { softFail: true, logTag: 'local-store' });
  return seed;
}

// Khóa tuần tự trong tiến trình để mô phỏng LockService ở chế độ Local
let writeQueue: Promise<unknown> = Promise.resolve();

export function withLocalLock<T>(fn: (store: DataStore) => T): Promise<T> {
  const task = writeQueue.then(() => {
    const db = ensureFile();
    const store = createMemoryDataStore(db);
    const result = fn(store);
    writeJsonFileAtomic(getDbPath(), db, { softFail: true, logTag: 'local-store' });
    return result;
  });
  writeQueue = task.catch(() => undefined);
  return task;
}

export function readLocalDb(): DatabaseSnapshot {
  return ensureFile();
}
