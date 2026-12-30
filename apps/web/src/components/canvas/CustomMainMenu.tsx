import { useCallback, useEffect, useState } from "react";
import {
  DefaultMainMenu,
  EditMenuSubmenu,
  TldrawUiMenuGroup,
  TldrawUiMenuItem,
  TldrawUiMenuSubmenu,
} from "tldraw";
import {
  createWorkflow,
  flushActiveWorkflow,
  listWorkflows,
  loadWorkflow,
  type WorkflowBundle,
  type WorkflowSummary,
} from "@/lib/workflows";
import { useWorkflowStore } from "@/store/workflow-store";

export function CustomMainMenu() {
  const workflowId = useWorkflowStore((state) => state.workflowId);
  const activateWorkflow = useWorkflowStore((state) => state.activateWorkflow);
  const clearWorkflow = useWorkflowStore((state) => state.clearWorkflow);

  const [workflows, setWorkflows] = useState<WorkflowSummary[]>([]);
  const [operating, setBusy] = useState(false);
  const running = useWorkflowStore((s) => s.run?.status === "running");
  const busy = operating || running;
  const [operationError, setOperationError] = useState<string | null>(null);

  const refreshWorkflows = useCallback(async () => {
    const next = await listWorkflows();
    setWorkflows(next);
    return next;
  }, []);

  useEffect(() => {
    let cancelled = false;
    listWorkflows()
      .then((items) => {
        if (!cancelled) setWorkflows(items);
      })
      .catch((error) => {
        if (!cancelled) {
          setOperationError(error instanceof Error ? error.message : "加载工作流列表失败");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [workflowId]);

  const runOperation = useCallback(async (operation: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setOperationError(null);
    try {
      await operation();
    } catch (error) {
      setOperationError(error instanceof Error ? error.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }, [busy]);

  const activate = useCallback((bundle: WorkflowBundle) => {
    activateWorkflow(bundle);
  }, [activateWorkflow]);

  const handleSelect = useCallback((id: string) => {
    void runOperation(async () => {
      if (id === workflowId) return;
      await flushActiveWorkflow();
      const bundle = await loadWorkflow(id);
      activate(bundle);
    });
  }, [activate, runOperation, workflowId]);

  const handleNew = useCallback(() => {
    void runOperation(async () => {
      await flushActiveWorkflow();
      const bundle = await createWorkflow();
      activate(bundle);
      await refreshWorkflows();
    });
  }, [activate, refreshWorkflows, runOperation]);

  const handleDelete = useCallback(() => {
    if (!workflowId || !window.confirm("确定删除当前工作流吗？此操作无法撤销。")) return;
    void runOperation(async () => {
      const response = await fetch(`/api/workflows/${workflowId}`, { method: "DELETE" });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.error || "删除工作流失败");
      }

      clearWorkflow();
      const remaining = await refreshWorkflows();
      const bundle = remaining.length > 0
        ? await loadWorkflow(remaining[0].id)
        : await createWorkflow("我的工作流");
      activate(bundle);
      await refreshWorkflows();
    });
  }, [activate, clearWorkflow, refreshWorkflows, runOperation, workflowId]);

  const handleExport = useCallback(() => {
    if (!workflowId) return;
    void runOperation(async () => {
      await flushActiveWorkflow();
      const response = await fetch(`/api/export?workflowId=${encodeURIComponent(workflowId)}`);
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error || "导出工作流失败");

      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${data.workflow?.name ?? "workflow"}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
    });
  }, [runOperation, workflowId]);

  const handleImport = useCallback(() => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
      void runOperation(async () => {
        await flushActiveWorkflow();
        const data = JSON.parse(await file.text());
        const response = await fetch("/api/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        });
        const result = await response.json().catch(() => null);
        if (!response.ok) throw new Error(result?.error || "导入工作流失败");
        activate(await loadWorkflow(result.id));
        await refreshWorkflows();
      });
    };
    input.click();
  }, [activate, refreshWorkflows, runOperation]);

  return (
    <DefaultMainMenu>
      <TldrawUiMenuGroup id="workflow">
        <TldrawUiMenuItem
          id="new-workflow"
          label={busy ? "正在处理…" : "新建工作流"}
          icon="file"
          disabled={busy}
          onSelect={handleNew}
        />
        <TldrawUiMenuSubmenu id="open-workflow" label="打开工作流" size="small">
          {workflows.map((workflow) => (
            <TldrawUiMenuItem
              key={workflow.id}
              id={`wf-${workflow.id}`}
              label={workflow.name}
              icon={workflow.id === workflowId ? "check" : undefined}
              disabled={busy}
              onSelect={() => handleSelect(workflow.id)}
            />
          ))}
          {workflows.length === 0 && (
            <TldrawUiMenuItem
              id="no-workflows"
              label="暂无工作流"
              disabled
              onSelect={() => undefined}
            />
          )}
        </TldrawUiMenuSubmenu>
        <TldrawUiMenuItem
          id="export-workflow"
          label="导出工作流"
          icon="export"
          onSelect={handleExport}
          disabled={!workflowId || busy}
        />
        <TldrawUiMenuItem
          id="import-workflow"
          label="导入工作流"
          icon="import"
          onSelect={handleImport}
          disabled={busy}
        />
        <TldrawUiMenuItem
          id="delete-workflow"
          label="删除当前工作流"
          onSelect={handleDelete}
          disabled={!workflowId || busy}
        />
        {operationError && (
          <TldrawUiMenuItem
            id="workflow-error"
            label={`操作失败：${operationError}`}
            disabled
            onSelect={() => undefined}
          />
        )}
      </TldrawUiMenuGroup>
      <EditMenuSubmenu />
    </DefaultMainMenu>
  );
}
