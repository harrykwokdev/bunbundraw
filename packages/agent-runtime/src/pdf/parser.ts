import { extractText, getDocumentProxy, getMeta } from "unpdf";

export interface ParsedPDF {
  text: string;
  metadata: {
    pages: number;
    pageOffsets: number[];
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

    if (breakPoint - start <= overlap) breakPoint = end;
    chunks.push(text.slice(start, breakPoint));
    start = breakPoint - overlap;
    if (start < 0) start = 0;
  }

  return chunks;
}

export async function parsePDF(filePath: string): Promise<ParsedPDF> {
  const dataBuffer = await Bun.file(filePath).arrayBuffer();
  const pdf = await getDocumentProxy(new Uint8Array(dataBuffer));
  const [{ text: pages, totalPages }, { info }] = await Promise.all([
    extractText(pdf, { mergePages: false }),
    getMeta(pdf),
  ]);

  let position = 0;
  const pageOffsets = pages.map((page) => {
    const start = position;
    position += page.length + 2;
    return start;
  });
  const text = pages.join("\n\n");
  return {
    text,
    metadata: {
      pages: totalPages,
      pageOffsets,
      title: typeof info?.Title === "string" ? info.Title : undefined,
      author: typeof info?.Author === "string" ? info.Author : undefined,
    },
    chunks: chunkText(text),
  };
}
