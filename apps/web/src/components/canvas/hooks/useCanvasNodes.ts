'use client';

import { useCallback } from 'react';
import { useEditor } from 'tldraw';
import type { WorkflowNode } from '@/store/workflow-store';

function parseJsonSafe(value: string | undefined, fallback: unknown): unknown {
  if (!value) return fallback;
  try { return JSON.parse(value); } catch { return fallback; }
}

export function useCanvasNodes() {
  const editor = useEditor();

  const getNodes = useCallback((): WorkflowNode[] => {
    const shapes = editor.getCurrentPageShapes();
    const nodes: WorkflowNode[] = [];
    for (const shape of shapes) {
      if (shape.type !== 'data-node' && shape.type !== 'function-node') continue;
      const props = shape.props as Record<string, unknown>;
      nodes.push({
        id: shape.id,
        type: (props.moduleType as string) ?? 'pdf-input',
        x: shape.x,
        y: shape.y,
        w: (props.w as number) ?? 200,
        h: (props.h as number) ?? 120,
        status: ((props.status as string) || 'idle') as WorkflowNode['status'],
        inputData: parseJsonSafe(props.inputData as string, ''),
        outputData: (props.outputData as string) || '',
        config: (parseJsonSafe(props.config as string, {}) ?? {}) as Record<string, unknown>,
        errorMessage: (props.errorMessage as string) || undefined,
      });
    }
    return nodes;
  }, [editor]);

  const getNode = useCallback((id: string): WorkflowNode | undefined => {
    const shapeId = id as unknown as import('tldraw').TLShapeId;
    const shape = editor.getShape(shapeId);
    if (!shape || (shape.type !== 'data-node' && shape.type !== 'function-node')) return undefined;
    const props = shape.props as Record<string, unknown>;
    return {
      id: shape.id,
      type: (props.moduleType as string) ?? 'pdf-input',
      x: shape.x,
      y: shape.y,
      w: (props.w as number) ?? 200,
      h: (props.h as number) ?? 120,
      status: ((props.status as string) || 'idle') as WorkflowNode['status'],
      inputData: parseJsonSafe(props.inputData as string, ''),
      outputData: (props.outputData as string) || '',
      config: (parseJsonSafe(props.config as string, {}) ?? {}) as Record<string, unknown>,
      errorMessage: (props.errorMessage as string) || undefined,
    };
  }, [editor]);

  const updateNodeProps = useCallback((id: string, updates: Partial<WorkflowNode>) => {
    const shapeId = id as unknown as import('tldraw').TLShapeId;
    const shape = editor.getShape(shapeId);
    if (!shape || (shape.type !== 'data-node' && shape.type !== 'function-node')) return;

    const props: Record<string, unknown> = {};
    if ('status' in updates) props.status = updates.status;
    if ('inputData' in updates) props.inputData = JSON.stringify(updates.inputData ?? '');
    if ('outputData' in updates) props.outputData = typeof updates.outputData === 'string' ? updates.outputData : JSON.stringify(updates.outputData ?? '');
    if ('config' in updates) props.config = JSON.stringify(updates.config ?? {});
    if ('errorMessage' in updates) props.errorMessage = updates.errorMessage ?? '';

    editor.updateShape({
      id: shapeId,
      type: shape.type as 'data-node' | 'function-node',
      props,
    });
  }, [editor]);

  return { getNodes, getNode, updateNodeProps };
}
