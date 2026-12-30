// A canvas sync replaces the whole workflow. Keep streamed, transient edits
// from overwriting an active execution in this Bun server process.
type Finalize = (signal: AbortSignal) => Promise<void>;
type ActiveRun = { runId?: string; controller: AbortController; finalize?: Finalize };
const active = new Map<string, ActiveRun>();

// A continuation may register one read-only review after its answer is committed.
// Both phases share cancellation and hold the same workflow lock.
export function finalizeRun(workflowId: string, runId: string, finalize: Finalize) {
  const current = active.get(workflowId);
  if (!current || current.runId !== runId || current.finalize) throw new Error("本轮无法再次复核");
  current.finalize = finalize;
}

export function cancelRun(workflowId: string, runId: string) {
  const current = active.get(workflowId);
  if (current?.runId !== runId) return false;
  current.controller.abort();
  return true;
}

export function workflowIsRunning(id: string) {
  return active.has(id);
}

export async function withWorkflowRun<T>(
  workflowId: string, runId: string | undefined, run: (signal: AbortSignal) => Promise<T>,
) {
  if (active.has(workflowId)) throw new Error("此工作流正在运行，请等待完成或先取消");
  const controller = new AbortController();
  const current: ActiveRun = { runId, controller };
  active.set(workflowId, current);
  try {
    const result = await run(controller.signal);
    if (current.finalize) await current.finalize(controller.signal);
    return result;
  } finally {
    active.delete(workflowId);
  }
}
