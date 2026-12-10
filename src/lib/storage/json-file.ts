import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export function isServerlessReadOnlyEnv(): boolean {
  return Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
}

export function resolveLocalDataPath(relativeSegments: string[], envOverride?: string): string {
  if (envOverride) return envOverride;
  if (isServerlessReadOnlyEnv()) {
    return path.join(os.tmpdir(), 'cecics_data', ...relativeSegments);
  }
  return path.join(process.cwd(), ...relativeSegments);
}

/**
 * Safely reads a JSON array file. Returns [] if the file does not exist or cannot be parsed.
 */
export function readJsonArrayFile<T>(filePath: string, logTag = 'storage'): T[] {
  try {
    if (!fs.existsSync(filePath)) return [];
    const raw = fs.readFileSync(filePath, 'utf8').trim();
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch (err) {
    console.warn(`[${logTag}] Không đọc được ${path.basename(filePath)}:`, err);
    return [];
  }
}

/**
 * Atomically writes JSON to disk via temp file + rename.
 * Ensures parent directory exists and optionally soft-fails on read-only serverless filesystems.
 */
export function writeJsonFileAtomic(
  filePath: string,
  data: unknown,
  options?: { softFail?: boolean; logTag?: string }
): boolean {
  const logTag = options?.logTag || 'storage';
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tempPath, filePath);
    return true;
  } catch (err) {
    try {
      if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    } catch {
      // ignore cleanup error
    }
    if (options?.softFail) {
      console.warn(`[${logTag}] Không ghi được file cục bộ ${path.basename(filePath)}:`, err);
      return false;
    }
    throw err;
  }
}
