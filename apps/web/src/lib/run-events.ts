import type { BranchEvent, NodeEvent, ReviewEvent, RunSummary } from "@researchflow/shared";

type RunEvent = BranchEvent | ReviewEvent | NodeEvent | { type: "chunk"; nodeId: string; text: string } |
  (RunSummary & { type: "done" | "partial" | "error" | "cancelled" });

export async function* runEvents(response: Response, expectedRun?: string): AsyncGenerator<RunEvent> {
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.error || `请求失败 (HTTP ${response.status})`);
  }
  if (!response.body) throw new Error("未收到运行结果");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let last = 0;
  let appended = false;
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split("\n");
      buffer = done ? "" : lines.pop()!;
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (!data || data === "[DONE]") continue;
        const event = JSON.parse(data);
        if (expectedRun) {
          if (event.runId !== expectedRun || !Number.isSafeInteger(event.sequence) || event.sequence <= last) continue;
          last = event.sequence;
          if (event.type === "branch") {
            if (appended) continue;
            appended = true;
          }
        }
        yield event;
        if (["done", "partial", "cancelled", "error"].includes(event.type)) return;
      }
      if (done) return;
    }
  } finally {
    reader.releaseLock();
  }
}
