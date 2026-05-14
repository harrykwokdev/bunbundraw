import { Hono } from "hono";
import { join } from "path";
import { getDb, files } from "@researchflow/db";
import { parsePDF } from "@researchflow/agent-runtime";
import { rateLimitMiddleware } from "../middleware/rate-limit";

const UPLOADS_DIR = join(process.cwd(), "uploads");
const MAX_FILE_SIZE = 20 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "text/plain",
  "text/markdown",
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
]);

export const uploadRouter = new Hono();

uploadRouter.use("*", rateLimitMiddleware(10, 60_000));

uploadRouter.post("/", async (c) => {
  try {
    const formData = await c.req.formData();
    const file = formData.get("file") as File | null;
    const nodeId = formData.get("nodeId") as string | null;

    if (!file) return c.json({ error: "No file provided" }, 400);

    const fileType = file.type || "application/octet-stream";
    if (!ALLOWED_MIME_TYPES.has(fileType)) {
      return c.json({ error: `File type "${fileType}" is not allowed` }, 400);
    }
    if (file.size > MAX_FILE_SIZE) {
      return c.json({ error: `File size exceeds 20MB limit` }, 400);
    }

    const id = crypto.randomUUID();
    const fileName = file.name;
    const savedName = `${id}-${fileName}`;
    const filePath = join(UPLOADS_DIR, savedName);

    await Bun.write(filePath, file);

    let extractedText: string | null = null;
    let metadata: Record<string, unknown> | null = null;

    if (
      fileType === "application/pdf" ||
      fileName.toLowerCase().endsWith(".pdf")
    ) {
      try {
        const parsed = await parsePDF(filePath);
        extractedText = parsed.text;
        metadata = parsed.metadata;
        console.log(
          `[upload] PDF parsed: fileName=${fileName} textLen=${extractedText?.length ?? 0} pages=${parsed.metadata.pages}`,
        );
      } catch (err) {
        console.error(`[upload] PDF parse failed:`, err);
        metadata = { error: "Failed to parse PDF" };
      }
    }

    const db = await getDb();
    const [record] = await db
      .insert(files)
      .values({
        id,
        nodeId: nodeId ?? null,
        fileName,
        filePath: savedName,
        fileType,
        extractedText,
        metadata: metadata ? JSON.stringify(metadata) : null,
      })
      .returning();

    return c.json(
      {
        ...record,
        textPreview: extractedText ? extractedText.slice(0, 500) : null,
        extractedText: extractedText || null,
      },
      201,
    );
  } catch {
    return c.json({ error: "Failed to upload file" }, 500);
  }
});
