'use client';

import { getModulesByCategory } from '@researchflow/shared';
import type { ModuleDefinition } from '@researchflow/shared';
import { hexToLightTint } from './shapes/shared';

interface ToolbarProps {
  onAddNode: (moduleType: string, shapeType: string) => void;
}

function ModuleButton({ mod, shapeType }: { mod: ModuleDefinition; shapeType: string }) {
  const lightBg = hexToLightTint(mod.color, 0.90);

  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('application/researchflow-module', JSON.stringify({
          moduleType: mod.type,
          shapeType,
          color: mod.color,
        }));
        e.dataTransfer.effectAllowed = 'copy';
      }}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '6px 10px',
        borderRadius: 6,
        cursor: 'grab',
        fontSize: 12,
        fontWeight: 600,
        fontFamily: 'system-ui, -apple-system, sans-serif',
        userSelect: 'none',
        transition: 'background-color 0.12s',
        backgroundColor: lightBg,
        borderLeft: `3px solid ${mod.color}`,
        color: mod.color,
      }}
      onMouseEnter={(e) => {
        (e.currentTarget as HTMLDivElement).style.filter = 'brightness(0.97)';
      }}
      onMouseLeave={(e) => {
        (e.currentTarget as HTMLDivElement).style.filter = 'none';
      }}
    >
      <span style={{ fontSize: 13, flexShrink: 0 }}>{mod.icon}</span>
      <span>{mod.label}</span>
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
        backgroundColor: '#ffffff',
        borderRadius: 10,
        boxShadow: '0 1px 3px rgba(0,0,0,0.08), 0 4px 12px rgba(0,0,0,0.04)',
        border: '1px solid #e2e8f0',
        padding: '8px 6px',
        display: 'flex',
        flexDirection: 'column',
        gap: 2,
        fontFamily: 'system-ui, -apple-system, sans-serif',
        minWidth: 150,
      }}
    >
      <div style={{ fontSize: 10, fontWeight: 600, color: '#94a3b8', letterSpacing: '0.5px', padding: '2px 10px 4px' }}>
        DATA
      </div>
      {dataModules.map((mod) => (
        <ModuleButton key={mod.type} mod={mod} shapeType="data-node" />
      ))}

      <div style={{ height: 1, backgroundColor: '#f1f5f9', margin: '4px 6px' }} />

      <div style={{ fontSize: 10, fontWeight: 600, color: '#94a3b8', letterSpacing: '0.5px', padding: '2px 10px 4px' }}>
        FUNCTION
      </div>
      {functionModules.map((mod) => (
        <ModuleButton key={mod.type} mod={mod} shapeType="function-node" />
      ))}
    </div>
  );
}
