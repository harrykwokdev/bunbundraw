import { useEffect } from 'react';
import { useEditor, useValue } from 'tldraw';
import { BookOpen, Plus } from 'lucide-react';
import type { Diagnosis } from '@researchflow/shared';
import type { WorkflowNode } from '@/store/workflow-store';
import { fitBoxes } from './apply-graph';

interface OverlayProps {
  nodes: WorkflowNode[];
  answer: WorkflowNode;
  sources: WorkflowNode[];
  result?: Diagnosis;
}

export function DiagnosisOverlay({ answer, sources, result }: OverlayProps) {
  const editor = useEditor();
  const camera = useValue('review viewport', () => editor.getCamera(), [editor]);
  const viewport = useValue('review area', () => editor.getViewportScreenBounds(), [editor]);
  const proposal = result?.proposal;
  const ghosts = proposal ? [{ ...proposal.answer, w: 240, h: 108 },
    ...(proposal.search ? [{ ...proposal.search, w: 200, h: 108 }] : [])] : [];
  const [target, search] = ghosts;
  const visible = [answer, ...sources];
  const bounds = [...visible, ...ghosts].map(n => ({
    minX: n.x, minY: n.y - 30, maxX: n.x + n.w, maxY: n.y + n.h,
  }));
  const layout = JSON.stringify(bounds);
  useEffect(() => {
    const frame = requestAnimationFrame(() => fitBoxes(editor, bounds, viewport.w >= 760));
    return () => cancelAnimationFrame(frame);
  }, [editor, layout, viewport.w, viewport.h]);

  return <div className="rf-review-overlay" aria-hidden="true">
    <div style={{ transform: 'scale(' + camera.z + ') translate(' + camera.x + 'px,' + camera.y + 'px)', transformOrigin: '0 0' }}>
      {target && <svg width="1" height="1" style={{ overflow: 'visible', position: 'absolute' }}>
        {[...sources, ...(search ? [search] : [])].map((node, i) => {
          const x = node.x + node.w, y = node.y + node.h / 2, end = target.y + target.h / 2;
          const bend = Math.max(34, Math.abs(target.x - x) * .48);
          return <path key={i} d={`M${x},${y} C${x + bend},${y} ${target.x - bend},${end} ${target.x},${end}`}
            stroke="#7356d5" strokeWidth="2.5" strokeDasharray="6 5" fill="none" />;
        })}
        <circle cx={target.x} cy={target.y + target.h / 2} r="5" fill="#7356d5" />
      </svg>}
      {visible.map((n, i) => <div className="rf-review-ring" key={n.id} data-origin={!i}
        style={{ left: n.x - 5, top: n.y - 5, width: n.w + 10, height: n.h + 10 }}>
        <span>{i === 0 ? '原回答 · 保留' : (target ? '复用材料 ' : '核对材料 ') + i}</span>
      </div>)}
      {ghosts.map((box, i) => <div className="rf-ghost" key={i}
        style={{ left: box.x, top: box.y, width: box.w, height: box.h }}>
        <strong><Plus size={15} />{i === 0 ? '新回答' : 'arXiv 摘要'}<small>预览</small></strong>
        {i === 0 ? <span>基于 {sources.length + (search ? 1 : 0)} 份材料重新作答</span>
          : <span><BookOpen size={14} />{result?.paper}</span>}
      </div>)}
    </div>
  </div>;
}
