import { Hono } from "hono";
import {
  FileUploadError,
  storeUploadedFile,
} from "@researchflow/agent-runtime";
import { rateLimitMiddleware } from "../middleware/rate-limit";

export const uploadRouter = new Hono();

uploadRouter.use("*", rateLimitMiddleware(10, 60_000));

uploadRouter.post("/", async (c) => {
  try {
    const formData = await c.req.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return c.json({ error: "No file provided" }, 400);
    }
    const nodeId = formData.get("nodeId");
    const workflowId = formData.get("workflowId");
    const nodeType = formData.get("nodeType");
    if (
      typeof nodeId !== "string" ||
      typeof workflowId !== "string" ||
      typeof nodeType !== "string" ||
      !nodeId ||
      !workflowId ||
      !nodeType
    ) {
      return c.json(
        { error: "nodeId, workflowId and nodeType are required" },
        400,
      );
    }

    const { record, extractedText } = await storeUploadedFile({
      file,
      nodeId,
      workflowId,
      nodeType,
    });

    return c.json(
      {
        ...record,
        textPreview: extractedText?.slice(0, 500) ?? null,
        extractedText,
      },
      201,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof FileUploadError) {
      return c.json({ error: message }, 400);
    }
    console.error("[upload] failed:", message, error);
    return c.json({ error: "Failed to upload file" }, 500);
  }
});
