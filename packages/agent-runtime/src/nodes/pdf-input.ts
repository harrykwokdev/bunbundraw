import { eq } from "drizzle-orm";
import { getDb, files } from "@researchflow/db";
import { defineNode } from "../contracts";
import { parsePDF } from "../pdf/parser";
import { getStoredFilePath } from "../services/files";

export const pdfInputNode = defineNode({
  type: "pdf-input",
  category: "data",
  requiresLLM: false,
  async execute({ node }) {
    const db = await getDb();
    let output = "";

    try {
      const fileRows = await db
        .select()
        .from(files)
        .where(eq(files.nodeId, node.id));
      const extractedText = fileRows[0]?.extractedText;
      if (extractedText && extractedText.trim()) {
        output = JSON.stringify({
          fileName: fileRows[0]?.fileName,
          content: extractedText,
          pageOffsets: JSON.parse(fileRows[0].metadata || "{}")?.pageOffsets,
        });
      }
    } catch (err) {
      console.error(`[pdf-input] db query failed:`, err);
    }

    if (!output) {
      try {
        const parsed = JSON.parse(node.inputData ?? "{}");
        const content = parsed?.content ?? parsed?.textPreview ?? "";
        if (typeof content === "string" && content.trim().length > 50) {
          output = JSON.stringify({ fileName: parsed.fileName, content });
        }
      } catch {}
    }

    if (!output) {
      try {
        const parsed = JSON.parse(node.inputData ?? "{}");
        const savedName = parsed?.filePath;
        if (typeof savedName === "string" && savedName) {
          const fullPath = getStoredFilePath(savedName);
          if (await Bun.file(fullPath).exists()) {
            const pdfResult = await parsePDF(fullPath);
            if (pdfResult.text && pdfResult.text.trim()) {
              output = JSON.stringify({
                fileName: parsed.fileName,
                content: pdfResult.text,
                pageOffsets: pdfResult.metadata.pageOffsets,
              });
            }
          }
        }
      } catch (err) {
        console.error(`[pdf-input] re-parse failed:`, err);
      }
    }

    if (!output) throw new Error("未提取到 PDF 正文，请上传可读取的 PDF");
    return { output };
  },
});
