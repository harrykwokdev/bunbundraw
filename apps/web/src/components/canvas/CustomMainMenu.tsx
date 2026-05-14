'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  DefaultMainMenu,
  EditMenuSubmenu,
  TldrawUiMenuGroup,
  TldrawUiMenuItem,
  TldrawUiMenuSubmenu,
} from 'tldraw';
import { useWorkflowStore } from '@/store/workflow-store';

interface WorkflowInfo {
  id: string;
  name: string;
  updatedAt: number;
}

export function CustomMainMenu() {
  const workflowId = useWorkflowStore((s) => s.workflowId);
  const setWorkflowId = useWorkflowStore((s) => s.setWorkflowId);
  const setConnections = useWorkflowStore((s) => s.setConnections);
  const setPendingSnapshot = useWorkflowStore((s) => s.setPendingSnapshot);

  const [workflows, setWorkflows] = useState<WorkflowInfo[]>([]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/workflows')
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled) setWorkflows(data);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [workflowId]);

  const refreshWorkflows = useCallback(async () => {
    try {
      const res = await fetch('/api/workflows');
      if (res.ok) setWorkflows(await res.json());
    } catch { /* ignore */ }
  }, []);

  const handleSelect = useCallback(async (id: string) => {
    setWorkflowId(id);
    setConnections([]);
    setPendingSnapshot(null);

    try {
      const [wfRes, connsRes] = await Promise.all([
        fetch(`/api/workflows/${id}`),
        fetch(`/api/connections?workflowId=${id}`),
      ]);

      if (wfRes.ok) {
        const wf = await wfRes.json();
        if (wf.canvasState) {
          let snapshot: unknown;
          try {
            snapshot = typeof wf.canvasState === 'string'
              ? JSON.parse(wf.canvasState)
              : wf.canvasState;
          } catch { /* invalid snapshot */ }

          if (snapshot) {
            setPendingSnapshot(snapshot);
            if (connsRes.ok) {
              const dbConns = await connsRes.json();
              setConnections(
                dbConns.map((c: Record<string, unknown>) => ({
                  id: c.id as string,
                  sourceNodeId: c.sourceNodeId as string,
                  sourcePort: c.sourcePort as string,
                  targetNodeId: c.targetNodeId as string,
                  targetPort: c.targetPort as string,
                }))
              );
            }
            return;
          }
        }
      }

      if (connsRes.ok) {
        const dbConns = await connsRes.json();
        setConnections(
          dbConns.map((c: Record<string, unknown>) => ({
            id: c.id as string,
            sourceNodeId: c.sourceNodeId as string,
            sourcePort: c.sourcePort as string,
            targetNodeId: c.targetNodeId as string,
            targetPort: c.targetPort as string,
          }))
        );
      }
    } catch { /* ignore */ }
  }, [setWorkflowId, setConnections, setPendingSnapshot]);

  const handleNew = useCallback(async () => {
    try {
      const res = await fetch('/api/workflows', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'New Workflow' }),
      });
      if (res.ok) {
        const created = await res.json();
        await refreshWorkflows();
        handleSelect(created.id);
      }
    } catch { /* ignore */ }
  }, [refreshWorkflows, handleSelect]);

  const handleDelete = useCallback(async () => {
    if (!workflowId) return;
    try {
      const res = await fetch(`/api/workflows/${workflowId}`, { method: 'DELETE' });
      if (res.ok) {
        setWorkflowId('');
        setConnections([]);
        setPendingSnapshot(null);
        await refreshWorkflows();
      }
    } catch { /* ignore */ }
  }, [workflowId, setWorkflowId, setConnections, setPendingSnapshot, refreshWorkflows]);

  const handleExport = useCallback(async () => {
    if (!workflowId) return;
    try {
      const res = await fetch(`/api/export?workflowId=${workflowId}`);
      if (!res.ok) return;
      const data = await res.json();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${data.workflow?.name ?? 'workflow'}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch { /* ignore */ }
  }, [workflowId]);

  const handleImport = useCallback(async () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const data = JSON.parse(text);
        const res = await fetch('/api/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        });
        if (res.ok) {
          const { id } = await res.json();
          await refreshWorkflows();
          handleSelect(id);
        }
      } catch { /* ignore */ }
    };
    input.click();
  }, [refreshWorkflows, handleSelect]);

  return (
    <DefaultMainMenu>
      <TldrawUiMenuGroup id="workflow">
        <TldrawUiMenuItem
          id="new-workflow"
          label="New Workflow"
          icon="file"
          onSelect={handleNew}
        />
        <TldrawUiMenuSubmenu id="open-workflow" label="Open Workflow" size="small">
          {workflows.map((w) => (
            <TldrawUiMenuItem
              key={w.id}
              id={`wf-${w.id}`}
              label={w.name}
              icon={w.id === workflowId ? 'check' : undefined}
              onSelect={() => handleSelect(w.id)}
            />
          ))}
          {workflows.length === 0 && (
            <TldrawUiMenuItem
              id="no-workflows"
              label="No workflows yet"
              disabled
              onSelect={() => {}}
            />
          )}
        </TldrawUiMenuSubmenu>
        <TldrawUiMenuItem
          id="export-workflow"
          label="Export"
          icon="export"
          onSelect={handleExport}
          disabled={!workflowId}
        />
        <TldrawUiMenuItem
          id="import-workflow"
          label="Import"
          icon="import"
          onSelect={handleImport}
        />
        <TldrawUiMenuItem
          id="delete-workflow"
          label="Delete Workflow"
          onSelect={handleDelete}
          disabled={!workflowId}
        />
      </TldrawUiMenuGroup>
      <EditMenuSubmenu />
    </DefaultMainMenu>
  );
}
