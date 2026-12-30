/** Use the same material order and excerpts for the model and the inspector. */
export interface InputItem {
  type: string;
  source: string;
  content: string;
}

export function aggregateInputs(
  upstreamOutputs: { nodeId: string; nodeType: string; data: unknown }[],
): InputItem[] {
  return upstreamOutputs.map(({ nodeId, nodeType, data }) => {
    let content = typeof data === "string" ? data : JSON.stringify(data, null, 2);
    if (nodeType === "pdf-input") {
      try {
        const pdf = JSON.parse(content);
        if (typeof pdf?.content === "string") content = [pdf.fileName, pdf.content].filter(Boolean).join("\n\n");
      } catch { /* Raw text from older uploads. */ }
    }
    return { type: nodeType, source: nodeId, content };
  });
}

function excerpt(content: string, limit: number) {
  if (content.length <= limit) return content;
  if (content.trimStart().startsWith("[")) {
    try {
      const items = JSON.parse(content);
      if (Array.isArray(items)) {
        let low = 1, high = items.length, best = "";
        while (low <= high) {
          const mid = Math.floor((low + high) / 2);
          const text = JSON.stringify(items.slice(0, mid));
          if (text.length > limit) high = mid - 1;
          else { best = text; low = mid + 1; }
        }
        if (best) return best;
      }
    } catch { /* Not a JSON array. */ }
  }
  const suffix = limit >= 8 ? "\n…（已节选）" : "";
  const prefix = content.slice(0, limit - suffix.length).replace(/[\uD800-\uDBFF]$/, "");
  return prefix + suffix;
}

// Short sources return unused space to longer ones. A single long PDF must
// never silently crowd out other documents or the user's written constraints.
export function truncateInputs(inputs: InputItem[], maxTokens = 8000): InputItem[] {
  let remaining = Math.max(0, Math.floor(maxTokens * 4));
  const result = [...inputs];
  const ranked = inputs.map((input, index) => ({ input, index }))
    .sort((a, b) => a.input.content.length - b.input.content.length);
  ranked.forEach(({ input, index }, i) => {
    const content = excerpt(input.content, Math.floor(remaining / (ranked.length - i)));
    result[index] = { ...input, content };
    remaining -= content.length;
  });
  return result;
}
