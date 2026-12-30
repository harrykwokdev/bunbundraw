import { getModule } from '@researchflow/shared';

/**
 * Status configuration.
 *
 * - `label`: human-readable Chinese label
 * - `color` / `bg`: panel pill colors (aligned with --rf-* tokens)
 * - `dotClass`: class for the small status indicator dot in node headers
 */
export const STATUS_CONFIG: Record<
  string,
  { label: string; color: string; bg: string; dotClass: string }
> = {
  idle:      { label: '空闲',   color: 'var(--rf-text-muted)', bg: 'var(--rf-surface-2)',  dotClass: 'rf-dot rf-dot--idle' },
  uploading: { label: '上传中', color: 'var(--rf-warning)',    bg: 'var(--rf-warning-bg)', dotClass: 'rf-dot rf-dot--uploading' },
  queued:    { label: '排队中', color: 'var(--rf-warning)',    bg: 'var(--rf-warning-bg)', dotClass: 'rf-dot rf-dot--queued' },
  running:   { label: '运行中', color: 'var(--rf-info)',       bg: 'var(--rf-info-bg)',    dotClass: 'rf-dot rf-dot--running' },
  stale:     { label: '待更新', color: '#a16207', bg: 'var(--rf-warning-bg)', dotClass: 'rf-dot rf-dot--queued' },
  done:      { label: '完成',   color: 'var(--rf-success)',    bg: 'var(--rf-success-bg)', dotClass: 'rf-dot rf-dot--done' },
  error:     { label: '错误',   color: 'var(--rf-error)',      bg: 'var(--rf-error-bg)',   dotClass: 'rf-dot rf-dot--error' },
  cancelled: { label: '已取消', color: 'var(--rf-text-muted)', bg: 'var(--rf-surface-2)',  dotClass: 'rf-dot rf-dot--cancelled' },
};

/** Mix a hex color toward white. Kept for any caller that needs a tint. */
export function hexToLightTint(hex: string, alpha = 0.92): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const mix = (c: number) => Math.round(c + (255 - c) * alpha);
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`;
}

export function getNodeColors(moduleType: string) {
  try {
    const mod = getModule(moduleType);
    return {
      header: mod.color,         // accent — used as left border and pill background
      bg: 'var(--rf-bg)',        // node body neutral; accent is delivered via border
      icon: mod.icon,
      label: mod.label,
    };
  } catch {
    return { header: '#6366f1', bg: 'var(--rf-bg)', icon: '📦', label: '数据' };
  }
}

export function truncateText(text: string, maxLen: number): string {
  if (!text) return '';
  if (text.length <= maxLen) return text;
  return text.slice(0, maxLen) + '…';
}

export function nodeContentStyle(): React.CSSProperties {
  return {
    padding: '10px 12px',
    color: 'var(--rf-text-muted)',
    fontSize: 11,
    lineHeight: 1.55,
  };
}

export function panelContentStyle(): React.CSSProperties {
  return {
    padding: '16px 18px 24px',
    color: 'var(--rf-text)',
    fontSize: 13,
    lineHeight: 1.55,
  };
}
