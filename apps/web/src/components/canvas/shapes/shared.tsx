import { getModule } from '@researchflow/shared';

export const STATUS_CONFIG: Record<string, { label: string; color: string; bgColor: string }> = {
  idle: { label: '空闲', color: '#64748b', bgColor: '#f1f5f9' },
  uploading: { label: '上传中', color: '#8b5cf6', bgColor: '#f5f3ff' },
  queued: { label: '排队中', color: '#d97706', bgColor: '#fef3c7' },
  running: { label: '运行中', color: '#2563eb', bgColor: '#dbeafe' },
  done: { label: '完成', color: '#16a34a', bgColor: '#dcfce7' },
  error: { label: '错误', color: '#dc2626', bgColor: '#fef2f2' },
};

export function hexToLightTint(hex: string, alpha = 0.85): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const mix = (c: number) => Math.round(c + (255 - c) * alpha);
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`;
}

export function getNodeColors(moduleType: string) {
  try {
    const mod = getModule(moduleType);
    return { header: mod.color, bg: hexToLightTint(mod.color), icon: mod.icon, label: mod.label };
  } catch {
    return { header: '#6366f1', bg: '#f5f3ff', icon: '📦', label: '数据' };
  }
}

export function truncateText(text: string, maxLen: number): string {
  if (!text) return '';
  if (text.length <= maxLen) return text;
  return text.slice(0, maxLen) + '…';
}

export function nodeContentStyle(): React.CSSProperties {
  return {
    padding: '8px 10px',
    color: '#475569',
    fontSize: 10,
    lineHeight: 1.5,
  };
}

export function panelContentStyle(): React.CSSProperties {
  return {
    padding: '14px',
    color: '#1e293b',
    fontSize: 13,
    lineHeight: 1.5,
  };
}
