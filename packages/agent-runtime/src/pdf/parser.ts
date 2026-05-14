import { extractText, getDocumentProxy, getMeta } from "unpdf";

export interface ParsedPDF {
  text: string;
  metadata: {
    pages: number;
    title?: string;
    author?: string;
  };
  chunks: string[];
}

function chunkText(text: string, maxChunkSize = 2000, overlap = 200): string[] {
  if (text.length <= maxChunkSize) return [text];

  const chunks: string[] = [];
  let start = 0;

  while (start < text.length) {
    const end = start + maxChunkSize;
    if (end >= text.length) {
      chunks.push(text.slice(start));
      break;
    }

    let breakPoint = text.lastIndexOf("\n", end);
    if (breakPoint <= start) breakPoint = text.lastIndexOf(" ", end);
    if (breakPoint <= start) breakPoint = end;

    chunks.push(text.slice(start, breakPoint));
    start = breakPoint - overlap;
    if (start < 0) start = 0;
  }

  return chunks;
}

export async function parsePDF(filePath: string): Promise<ParsedPDF> {
  const dataBuffer = await Bun.file(filePath).arrayBuffer();
  const pdf = await getDocumentProxy(new Uint8Array(dataBuffer));
  const [{ text, totalPages }, { info }] = await Promise.all([
    extractText(pdf, { mergePages: true }),
    getMeta(pdf),
  ]);

  return {
    text,
    metadata: {
      pages: totalPages,
      title: typeof info?.Title === "string" ? info.Title : undefined,
      author: typeof info?.Author === "string" ? info.Author : undefined,
    },
    chunks: chunkText(text),
  };
}
