import { Hono } from "hono";
import { join } from "path";

const UPLOADS_DIR = join(process.cwd(), "uploads");

export const filesRouter = new Hono();

filesRouter.get("/:path", async (c) => {
  const filePath = c.req.param("path");
  if (
    filePath.includes("..") ||
    filePath.includes("/") ||
    filePath.includes("\\")
  ) {
    return c.json({ error: "Invalid path" }, 400);
  }

  const file = Bun.file(join(UPLOADS_DIR, filePath));
  if (!(await file.exists())) {
    return c.json({ error: "File not found" }, 404);
  }

  c.header("Cache-Control", "public, max-age=31536000");
  return c.body(file.stream() as ReadableStream, 200, {
    "Content-Type": file.type || "application/octet-stream",
  });
});
