export interface InputItem {
  type: string;
  source: string;
  content: string;
}

export function aggregateInputs(
  upstreamOutputs: { nodeId: string; nodeType: string; data: unknown }[],
): InputItem[] {
  return upstreamOutputs.map((output) => {
    const content =
      typeof output.data === "string"
        ? output.data
        : JSON.stringify(output.data, null, 2);
    return {
      type: output.nodeType,
      source: output.nodeId,
      content,
    };
  });
}

export function truncateInputs(
  inputs: InputItem[],
  maxTokens = 8000,
): InputItem[] {
  const maxChars = maxTokens * 4;
  let totalChars = 0;

  const result: InputItem[] = [];
  for (const input of inputs) {
    if (totalChars + input.content.length <= maxChars) {
      result.push(input);
      totalChars += input.content.length;
    } else {
      const remaining = maxChars - totalChars;
      if (remaining > 0) {
        let safeContent = "";
        try {
          const parsed = JSON.parse(input.content);
          if (Array.isArray(parsed)) {
            let left = 0;
            let right = parsed.length;
            let bestArr: unknown[] = [];
            while (left <= right) {
              const mid = Math.floor((left + right) / 2);
              const slice = parsed.slice(0, mid);
              const str = JSON.stringify(slice, null, 2);
              if (str.length <= remaining) {
                bestArr = slice;
                left = mid + 1;
              } else {
                right = mid - 1;
              }
            }
            if (bestArr.length > 0) {
              safeContent = JSON.stringify(bestArr, null, 2);
            } else {
              safeContent = input.content.slice(0, remaining) + "\n...[truncated]";
            }
          } else {
            safeContent = input.content.slice(0, remaining) + "\n...[truncated]";
          }
        } catch {
          safeContent = input.content.slice(0, remaining) + "\n...[truncated]";
        }

        result.push({
          ...input,
          content: safeContent,
        });
        totalChars += safeContent.length;
      }
      break;
    }
  }
  return result;
}
