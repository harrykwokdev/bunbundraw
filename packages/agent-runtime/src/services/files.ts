import { mkdir } from "node:fs/promises";
import { eq, inArray } from "drizzle-orm";
import { files, getDb, nodes } from "@researchflow/db";
import { parsePDF } from "../pdf/parser";

export const MAX_UPLOAD_SIZE = 20 * 1024 * 1024;

const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "text/plain",
  "text/markdown",
  "text/csv",
]);

const EXTENSION_MIME_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  txt: "text/plain",
  md: "text/markdown",
  markdown: "text/markdown",
  csv: "text/csv",
};

export class FileUploadError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = "FileUploadError";
  }
}

export interface StoreFileInput {
  file: File;
  nodeId: string;
  workflowId: string;
  nodeType: string;
}

export function getUploadsDirectory() {
  return (process.env.UPLOAD_DIR || `${process.cwd()}/uploads`).replace(/\/$/, "");
}

export function getStoredFilePath(storedName: string) {
  if (!storedName || storedName.includes("/") || storedName.includes("\\")) {
    throw new FileUploadError("Invalid stored file name");
  }
  return `${getUploadsDirectory()}/${storedName}`;
}

export function resolveFileType(rawType: string, fileName: string): string {
  const normalizedType = rawType.split(";", 1)[0].trim().toLowerCase();
  if (normalizedType && normalizedType !== "application/octet-stream") {
    return normalizedType;
  }
  const extension = fileName.split(".").pop()?.toLowerCase() ?? "";
  return EXTENSION_MIME_TYPES[extension] || normalizedType || "application/octet-stream";
}

function sanitizeFileName(fileName: string) {
  const sanitized = fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
  return sanitized || "upload";
}

export async function storeUploadedFile(input: StoreFileInput) {
  const { file, nodeId, workflowId, nodeType } = input;
  const fileType = resolveFileType(file.type, file.name);
  if (!ALLOWED_MIME_TYPES.has(fileType)) {
    throw new FileUploadError(`File type "${fileType}" is not allowed`);
  }
  const acceptsType = nodeType === "pdf-input" && fileType === "application/pdf";
  if (!acceptsType) {
    throw new FileUploadError(`节点 ${nodeType} 不接受 ${fileType} 文件`);
  }
  if (file.size > MAX_UPLOAD_SIZE) {
    throw new FileUploadError("File size exceeds 20MB limit");
  }

  await mkdir(getUploadsDirectory(), { recursive: true });
  const id = crypto.randomUUID();
  const storedName = `${id}-${sanitizeFileName(file.name)}`;
  const storagePath = getStoredFilePath(storedName);
  await Bun.write(storagePath, file);

  try {
    let extractedText: string | null = null;
    let metadata: Record<string, unknown> | null = null;
    if (fileType === "application/pdf") {
      try {
        const parsed = await parsePDF(storagePath);
        extractedText = parsed.text;
        metadata = parsed.metadata;
      } catch {
        metadata = { error: "Failed to parse PDF" };
      }
    }

    const db = await getDb();
    const [existingNode] = await db
      .select()
      .from(nodes)
      .where(eq(nodes.id, nodeId));

    if (existingNode) {
      if (existingNode.workflowId !== workflowId) {
        throw new FileUploadError("Upload node does not belong to the workflow");
      }
      if (existingNode.type !== nodeType) {
        throw new FileUploadError("Upload node type does not match the stored node");
      }
    } else {
      await db.insert(nodes).values({
        id: nodeId,
        workflowId,
        type: nodeType,
        positionX: 0,
        positionY: 0,
        status: "idle",
      });
    }

    const oldFiles = await db.select().from(files).where(eq(files.nodeId, nodeId));
    const [record] = await db
      .insert(files)
      .values({
        id,
        nodeId,
        fileName: file.name,
        filePath: storedName,
        fileType,
        extractedText,
        metadata: metadata ? JSON.stringify(metadata) : null,
      })
      .returning();

    if (oldFiles.length > 0) {
      await db.delete(files).where(inArray(files.id, oldFiles.map((oldFile) => oldFile.id)));
      await Promise.all(
        oldFiles.map((oldFile) =>
          Bun.file(getStoredFilePath(oldFile.filePath)).delete().catch(() => undefined),
        ),
      );
    }

    return { record, extractedText };
  } catch (error) {
    await Bun.file(storagePath).delete().catch(() => undefined);
    throw error;
  }
}
