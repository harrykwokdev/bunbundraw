'use client';

import { getModulesByCategory } from '@researchflow/shared';
import type { ModuleDefinition } from '@researchflow/shared';

interface ToolbarProps {
  onAddNode: (moduleType: string, shapeType: string) => void;
}

function ModuleButton({ mod, shapeType }: { mod: ModuleDefinition; shapeType: string }) {
  const tooltip = `${mod.label} — ${mod.description}`;

  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(
          'application/researchflow-module',
          JSON.stringify({
            moduleType: mod.type,
            shapeType,
            color: mod.color,
          }),
        );
        e.dataTransfer.effectAllowed = 'copy';
      }}
      title={tooltip}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 9,
        padding: '6px 10px',
        borderRadius: 6,
        cursor: 'grab',
        fontSize: 12,
        fontWeight: 500,
        fontFamily: 'var(--rf-font-sans)',
        color: 'var(--rf-text)',
        userSelect: 'none',
        backgroundColor: 'transparent',
        transition: 'background-color var(--rf-duration) var(--rf-ease)',
      }}
      onMouseEnter={(e) => {
        (e.currentTarget as HTMLDivElement).style.backgroundColor = 'var(--rf-surface)';
      }}
      onMouseLeave={(e) => {
        (e.currentTarget as HTMLDivElement).style.backgroundColor = 'transparent';
      }}
    >
      {/* Accent dot — communicates module identity without tinting the row */}
      <span
        style={{
          width: 8,
          height: 8,
          borderRadius: '50%',
          backgroundColor: mod.color,
          flexShrink: 0,
        }}
      />
      <span style={{ fontSize: 13, lineHeight: 1, flexShrink: 0 }}>{mod.icon}</span>
      <span style={{ flex: 1 }}>{mod.label}</span>
    </div>
  );
}

function CategoryLabel({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        fontSize: 10,
        fontWeight: 600,
        color: 'var(--rf-text-dim)',
        letterSpacing: '0.06em',
        textTransform: 'uppercase',
        padding: '2px 10px 6px',
      }}
    >
      {children}
    </div>
  );
}

export function Toolbar({ onAddNode }: ToolbarProps) { // eslint-disable-line @typescript-eslint/no-unused-vars
  const dataModules = getModulesByCategory('data');
  const functionModules = getModulesByCategory('function');

  return (
    <div
      data-toolbar
      style={{
        position: 'absolute',
        top: 70,
        left: 12,
        zIndex: 1000,
        backgroundColor: 'var(--rf-bg)',
        borderRadius: 10,
        boxShadow: 'var(--rf-shadow-md)',
        border: '1px solid var(--rf-border)',
        padding: '8px 4px',
        display: 'flex',
        flexDirection: 'column',
        gap: 1,
        fontFamily: 'var(--rf-font-sans)',
        minWidth: 156,
      }}
    >
      <CategoryLabel>数据 · Data</CategoryLabel>
      {dataModules.map((mod) => (
        <ModuleButton key={mod.type} mod={mod} shapeType="data-node" />
      ))}

      <div style={{ height: 1, backgroundColor: 'var(--rf-border)', margin: '6px 8px' }} />

      <CategoryLabel>功能 · Function</CategoryLabel>
      {functionModules.map((mod) => (
        <ModuleButton key={mod.type} mod={mod} shapeType="function-node" />
      ))}
    </div>
  );
}
