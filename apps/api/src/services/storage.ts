import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { env } from "../config.js";
import { AppError, notFound } from "../errors.js";

const root = path.resolve(env.STORAGE_ROOT);

function resolveKey(key: string): string {
  const resolved = path.resolve(root, key);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new AppError(400, "invalid_path", "Storage key is outside the storage root");
  }
  return resolved;
}

function isR2(): boolean {
  return env.STORAGE_DRIVER === "r2";
}

let client: S3Client | null = null;

function r2(): S3Client {
  if (client) {
    return client;
  }
  if (!env.R2_ACCOUNT_ID || !env.R2_ACCESS_KEY_ID || !env.R2_SECRET_ACCESS_KEY || !env.R2_BUCKET) {
    throw new AppError(
      500,
      "storage_not_configured",
      "STORAGE_DRIVER=r2 but the R2 credentials or bucket are missing",
    );
  }
  client = new S3Client({
    region: "auto",
    endpoint: env.R2_ENDPOINT ?? `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: env.R2_ACCESS_KEY_ID,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY,
    },
  });
  return client;
}

function bucket(): string {
  r2();
  return env.R2_BUCKET as string;
}

export function storageKeyFor(ownerId: string, documentId: string): string {
  return path.posix.join(ownerId, `${documentId}.pdf`);
}

export async function savePdf(ownerId: string, documentId: string, data: Buffer): Promise<string> {
  const key = storageKeyFor(ownerId, documentId);
  if (isR2()) {
    await r2().send(
      new PutObjectCommand({
        Bucket: bucket(),
        Key: key,
        Body: data,
        ContentType: "application/pdf",
      }),
    );
    return key;
  }
  const target = resolveKey(key);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, data);
  return key;
}

export async function readPdf(key: string): Promise<Buffer> {
  if (isR2()) {
    const result = await r2().send(
      new GetObjectCommand({ Bucket: bucket(), Key: key }),
    );
    if (!result.Body) {
      throw notFound("The PDF for this document is no longer stored");
    }
    return Buffer.from(await result.Body.transformToByteArray());
  }
  return readFile(resolveKey(key));
}

export async function deletePdf(key: string): Promise<void> {
  if (!key) {
    return;
  }
  if (isR2()) {
    // S3 delete is idempotent: deleting a missing key succeeds.
    await r2().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
    return;
  }
  await rm(resolveKey(key), { force: true });
}

export interface MaterializedPdf {
  path: string;
  cleanup: () => Promise<void>;
}

/**
 * The engine reads a PDF from the local filesystem. Local storage already is a file; R2
 * has to be copied to a temporary file that the caller removes afterwards.
 */
export async function materializePdf(key: string): Promise<MaterializedPdf> {
  if (!isR2()) {
    return { path: resolveKey(key), cleanup: async () => {} };
  }
  const buffer = await readPdf(key);
  const directory = path.join(os.tmpdir(), "documind-ingest");
  await mkdir(directory, { recursive: true });
  const target = path.join(directory, `${randomUUID()}.pdf`);
  await writeFile(target, buffer);
  return {
    path: target,
    cleanup: async () => {
      await rm(target, { force: true });
    },
  };
}

export { root as storageRoot };
