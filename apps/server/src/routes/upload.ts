import { Hono } from "hono";
import { join } from "path";
import { eq } from "drizzle-orm";
import { getDb, files, nodes } from "@researchflow/db";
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
    const rawNodeId = formData.get("nodeId") as string | null;
    const workflowId = (formData.get("workflowId") as string | null) || null;
    const nodeType = (formData.get("nodeType") as string | null) || null;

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

    // Ensure `nodes` row exists for FK integrity. The frontend creates shapes
    // in tldraw's store and persists them as canvasState; server-side `nodes`
    // rows are normally synced on /api/nodes/batch. But the user can drop a
    // PDF node and immediately upload before any sync happens — in that
    // window the FK would fail. Upsert here.
    let safeNodeId: string | null = null;
    if (rawNodeId && workflowId && nodeType) {
      const existing = await db
        .select({ id: nodes.id })
        .from(nodes)
        .where(eq(nodes.id, rawNodeId));
      if (existing.length === 0) {
        await db.insert(nodes).values({
          id: rawNodeId,
          workflowId,
          type: nodeType,
          positionX: 0,
          positionY: 0,
          status: "idle",
        });
      }
      safeNodeId = rawNodeId;
    } else if (rawNodeId) {
      // Backward-compatible: caller didn't tell us workflowId/nodeType, fall
      // back to storing the file without a node link rather than 500-ing.
      const existing = await db
        .select({ id: nodes.id })
        .from(nodes)
        .where(eq(nodes.id, rawNodeId));
      safeNodeId = existing.length > 0 ? rawNodeId : null;
    }

    const [record] = await db
      .insert(files)
      .values({
        id,
        nodeId: safeNodeId,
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
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[upload] failed:", message, err);
    return c.json({ error: message || "Failed to upload file" }, 500);
  }
});
