import { useState } from 'react';
import { useEditor, useValue } from 'tldraw';
import { ChevronLeft, Blocks } from 'lucide-react';
import { getModulesByCategory } from '@researchflow/shared';
import { useWorkflowStore } from '@/store/workflow-store';
import { ModuleIcon } from './ModuleIcon';

interface ToolbarProps {
  onAddNode: (moduleType: string, shapeType: string) => void;
}

export function Toolbar({ onAddNode }: ToolbarProps) {
  const editor = useEditor();
  const narrow = useValue('compact toolbar', () => editor.getViewportScreenBounds().w <= 950, [editor]);
  const [override, setCompact] = useState<boolean | null>(null);
  const compact = override ?? narrow;
  const running = useWorkflowStore((s) => s.run?.status === 'running');
  return (
    <aside data-toolbar className="rf-palette" data-compact={compact} aria-label="节点库"
      onPointerDown={(event) => event.stopPropagation()}>
      <button className="rf-palette-head" aria-expanded={!compact} aria-label={compact ? '展开节点库' : '收起节点库'}
        onClick={() => setCompact(!compact)} title={compact ? '展开节点库' : '收起节点库'}>
        <Blocks size={16} /><span>节点库</span><ChevronLeft className="rf-collapse" size={14} />
      </button>
      {(['data', 'function'] as const).map((category) => (
        <div className="rf-modules" key={category}>
          <div>{category === 'data' ? '数据源' : '研究工具'}</div>
          {getModulesByCategory(category).map((mod) => {
            const shapeType = category === 'data' ? 'data-node' : 'function-node';
            return (
              <button key={mod.type} draggable={!running} disabled={running} aria-label={`添加${mod.label}节点`}
                onClick={() => onAddNode(mod.type, shapeType)}
                onDragStart={(e) => {
                  e.dataTransfer.setData('application/researchflow-module', JSON.stringify({
                    moduleType: mod.type, shapeType, color: mod.color,
                  }));
                  e.dataTransfer.effectAllowed = 'copy';
                }}
                title={`${mod.label} · ${mod.description}`}>
                <ModuleIcon type={mod.type} /><span>{mod.label}</span>
              </button>
            );
          })}
        </div>
      ))}
    </aside>
  );
}
