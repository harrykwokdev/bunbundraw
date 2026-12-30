import { useWorkflowStore } from '@/store/workflow-store';

const labels = {
  running: '运行中', success: '运行完成', partial: '部分完成', failed: '运行失败', cancelled: '已取消',
};

export function RunStatus({ onFocus, onCancel, onFit }: {
  onFit: () => void;
  onFocus: (id: string) => void;
  onCancel: () => void;
}) {
  const run = useWorkflowStore((s) => s.run);
  if (!run) return null;
  const { status, total, completed, blocked, failed, cached, message, focusId } = run;
  const running = status === 'running';
  const ready = status === 'success' && run.generatedPlan;
  const progress = total ? (completed + failed + blocked) / total : 0;
  return (
    <section className="rf-run" data-status={status} aria-live="polite" aria-label="本次运行"
      onPointerDown={(event) => event.stopPropagation()}>
      <div className="rf-run-row">
        <strong><span className="rf-dot" />{run.declinedBeforeStart ? '未执行' : ready ? '计划已生成' : labels[status]}</strong>
        {ready && run.startId && <button onClick={() => onFocus(run.startId!)}>审阅计划</button>}
        {!ready && total > 0 && <span>{completed} / {total} 完成</span>}
        {cached > 0 && <span>复用 {cached}</span>}
        {!running && failed > 0 && <span>失败 {failed}</span>}
        {blocked > 0 && <span>受阻 {blocked}</span>}
        {running && run.activeId && <button className="rf-active-step" title="查看当前步骤"
          onClick={() => onFocus(run.activeId!)}>{run.activeLabel}</button>}
        {running ? <button onClick={onCancel}>取消</button> : (
          <>
            {!focusId && <button onClick={onFit}>查看全图</button>}
            {focusId && <button onClick={() => onFocus(focusId)}>{run.declinedBeforeStart ? '查看原回答' :
              status === 'success' ? '查看新回答' : '定位节点'}</button>}
            <button aria-label="收起运行结果" onClick={() => useWorkflowStore.getState().setRun(null)}>×</button>
          </>
        )}
      </div>
      {!running && status !== 'cancelled' && message && <div className="rf-run-message">{message}</div>}
      {running && <div className="rf-run-progress"><div style={{ width: `${progress * 100}%` }}/></div>}
    </section>
  );
}
