import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { env } from "../config.js";
import { AppError } from "../errors.js";

const root = path.resolve(env.STORAGE_ROOT);

function resolveKey(key: string): string {
  const resolved = path.resolve(root, key);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new AppError(400, "invalid_path", "Storage key is outside the storage root");
  }
  return resolved;
}

function assertLocalDriver(): void {
  if (env.STORAGE_DRIVER !== "local") {
    throw new AppError(
      500,
      "storage_not_configured",
      "The R2 storage driver is selected but not configured in this build",
    );
  }
}

export function storageKeyFor(ownerId: string, documentId: string): string {
  return path.posix.join(ownerId, `${documentId}.pdf`);
}

export async function savePdf(ownerId: string, documentId: string, data: Buffer): Promise<string> {
  assertLocalDriver();
  const key = storageKeyFor(ownerId, documentId);
  const target = resolveKey(key);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, data);
  return key;
}

export async function readPdf(key: string): Promise<Buffer> {
  assertLocalDriver();
  return readFile(resolveKey(key));
}

export function absolutePdfPath(key: string): string {
  assertLocalDriver();
  return resolveKey(key);
}

export async function deletePdf(key: string): Promise<void> {
  assertLocalDriver();
  if (!key) {
    return;
  }
  await rm(resolveKey(key), { force: true });
}

export { root as storageRoot };
