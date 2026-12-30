import { ModuleIcon } from '../ModuleIcon';
import {
  BaseBoxShapeUtil,
  HTMLContainer,
  Rectangle2d,
  Group2d,
  T,
  type TLBaseShape,
  lerp,
  resizeBox,
} from 'tldraw';
import { getModule } from '@researchflow/shared';
import { canConnect } from '@researchflow/shared';
import { STATUS_CONFIG, getNodeColors, hexToLightTint, nodeContentStyle } from './shared';
import { useWorkflowStore } from '@/store/workflow-store';
import { parseLLMOutput, getOutputSummary } from '@researchflow/agent-runtime/output-parser';
import { ScrollableContainer } from './ScrollableContainer';
import { addConnectionIfAbsent, invalidateNodeAndDownstream } from '../graph-state';

export type FunctionNodeShape = TLBaseShape<
  'function-node',
  {
    w: number;
    h: number;
    moduleType: string;
    status: string;
    inputData: string;
    outputData: string;
    config: string;
    errorMessage: string;
  }
>;

declare module '@tldraw/tlschema' {
  interface TLGlobalShapePropsMap {
    'function-node': FunctionNodeShape['props'];
  }
}

export const functionNodeShapeProps = {
  w: T.nonZeroNumber,
  h: T.nonZeroNumber,
  moduleType: T.string,
  status: T.string,
  inputData: T.string,
  outputData: T.string,
  config: T.string,
  errorMessage: T.string,
};

export class FunctionNodeShapeUtil extends BaseBoxShapeUtil<FunctionNodeShape> {
  static override type = 'function-node' as const;
  static override props = functionNodeShapeProps;

  override canResize = () => true;
  override isAspectRatioLocked = () => false;

  getDefaultProps(): FunctionNodeShape['props'] {
    return {
      w: 240,
      h: 180,
      moduleType: 'analyze',
      status: 'idle',
      inputData: '',
      outputData: '',
      config: '',
      errorMessage: '',
    };
  }

  override getGeometry(shape: FunctionNodeShape) {
    return new Group2d({
      children: [
        new Rectangle2d({ width: shape.props.w, height: shape.props.h, isFilled: true }),
      ],
    });
  }

  override getIndicatorPath(_shape: FunctionNodeShape) {  
    return new Path2D();
  }

  override onResize(shape: FunctionNodeShape, info: Parameters<typeof resizeBox>[1]) {
    return resizeBox(shape, info);
  }

  override getInterpolatedProps(
    startShape: FunctionNodeShape,
    endShape: FunctionNodeShape,
    t: number
  ): FunctionNodeShape['props'] {
    return {
      ...startShape.props,
      w: lerp(startShape.props.w, endShape.props.w, t),
      h: lerp(startShape.props.h, endShape.props.h, t),
    };
  }

  component(shape: FunctionNodeShape) {
    const { w, h, moduleType, status, outputData, errorMessage } = shape.props;
    let parsedConfig: Record<string, unknown> = {};
    try { parsedConfig = JSON.parse(shape.props.config || '{}'); } catch {}
    const colors = getNodeColors(moduleType);
    const statusCfg = STATUS_CONFIG[status] ?? STATUS_CONFIG.idle;

    let providerInfo = '';
    let currentSlot = '';
    try {
      if (status === 'done' && parsedConfig._provider) {
        const label = (parsedConfig._provider as string) === 'anthropic' ? 'Claude' : (parsedConfig._provider as string);
        providerInfo = typeof parsedConfig._model === 'string' ? parsedConfig._model : label;
      }
      if (parsedConfig._currentSlot) {
        currentSlot = parsedConfig._currentSlot as string;
      }
    } catch {}

    let moduleLabel = colors.label;
    let moduleDescription = '';
    let hasOutput = true;
    try {
      const mod = getModule(moduleType);
      moduleLabel = typeof parsedConfig._label === 'string' ? parsedConfig._label :
        moduleType === 'ask' && parsedConfig._previousAnswerId ? '新回答' :
        moduleType === 'ask' && parsedConfig.question ? String(parsedConfig.question) : mod.label;
      moduleDescription = mod.description;
      hasOutput = mod.outputType !== null;
    } catch {}

    let content: React.ReactNode;
    if (status === 'running' || status === 'queued') {
      const runningLabel =
        status === 'queued'
          ? '排队中'
          : currentSlot
            ? `生成中 ${currentSlot}`
            : '生成中';
      let streamPreview = moduleType === 'planner' ? '正在编排研究步骤…' : '';
      try {
        if (status === 'running' && outputData && moduleType !== 'planner') {
          const raw = typeof outputData === 'string' ? outputData : JSON.stringify(outputData);
          const parsed = parseLLMOutput(raw);
          if (parsed) {
            streamPreview = getOutputSummary(moduleType, parsed);
          }
          if (!streamPreview) {
            streamPreview = typeof parsed === 'string' ? parsed : (typeof raw === 'string' ? raw : '');
          }
        }
      } catch {}
      content = (
        <div>
          <div style={{ fontSize: 10, color: 'var(--rf-info)', fontWeight: 500, marginBottom: streamPreview ? 4 : 0 }}>
            {runningLabel}
          </div>
          {streamPreview && (
            <div style={{ color: 'var(--rf-text-muted)', wordBreak: 'break-word' }}>{streamPreview}</div>
          )}
        </div>
      );
    } else if (status === 'error' && errorMessage) {
      content = <div style={{ color: 'var(--rf-error)', fontSize: 11 }}>{errorMessage}</div>;
    } else if ((status === 'done' || status === 'stale') && outputData) {
      let previewText = '';
      try {
        const raw = typeof outputData === 'string' ? outputData : JSON.stringify(outputData);
        if (['ask', 'planner', 'refine', 'library-save'].includes(moduleType)) {
          try {
            const parsed = JSON.parse(raw);
            previewText = typeof parsed === 'string' ? parsed : (parsed.answer || parsed.content || raw);
          } catch {
            previewText = raw.startsWith('"') && raw.endsWith('"') ? raw.slice(1, -1) : raw;
          }
          // Canvas previews are read-at-a-glance — strip markdown noise so the
          // user sees clean prose. Full markdown is rendered in the side panel.
          previewText = previewText
            .replace(/^#{1,6}\s+/gm, '')
            .replace(/\*\*(.+?)\*\*/g, '$1')
            .replace(/\*(.+?)\*/g, '$1')
            .replace(/`([^`]+)`/g, '$1')
            .replace(/^\s*[-*+]\s+/gm, '')
            .replace(/^\s*\d+\.\s+/gm, '')
            .replace(/\[(.+?)\]\(.+?\)/g, '$1')
            .replace(/\n{2,}/g, '\n')
            .trim();
          if (moduleType === 'planner') previewText = previewText.split('\n').slice(0, 3).join('\n');
        } else {
          const parsed = parseLLMOutput(raw);
          if (parsed) {
            previewText = getOutputSummary(moduleType, parsed);
          }
          if (!previewText) {
            previewText = typeof parsed === 'string' ? parsed : (parsed ? JSON.stringify(parsed) : raw);
          }
        }
      } catch {
        previewText = typeof outputData === 'string' ? outputData : JSON.stringify(outputData);
      }
      content = <div style={{ wordBreak: 'break-word', color: 'var(--rf-text)', whiteSpace: 'pre-wrap' }}>{previewText}</div>;
    } else {
      content = (
        <div style={{ color: 'var(--rf-text-dim)', fontSize: 11 }}>
          {moduleDescription || '等待连线数据'}
        </div>
      );
    }

    const isSelected = this.editor.getSelectedShapeIds().includes(
      shape.id as unknown as import('tldraw').TLShapeId
    );
    const isRunning = status === 'running' || status === 'queued';
    const isError = status === 'error';

    return (
      <HTMLContainer>
        <div
          style={{
            width: w,
            height: h,
            borderRadius: 8,
            overflow: 'visible',
            backgroundColor: 'var(--rf-bg)',
            border: `1px solid ${isSelected ? colors.header : isError ? 'var(--rf-error)' : 'var(--rf-border)'}`,
            // accent left bar — keeps modules visually identifiable without tinting the body
            borderLeft: `3px solid ${isError ? 'var(--rf-error)' : colors.header}`,
            boxShadow: isSelected ? 'var(--rf-shadow-md)' : 'var(--rf-shadow-sm)',
            display: 'flex',
            flexDirection: 'column',
            fontFamily: 'var(--rf-font-sans)',
            pointerEvents: 'all',
            position: 'relative',
            transition: 'box-shadow var(--rf-duration) var(--rf-ease), border-color var(--rf-duration) var(--rf-ease)',
          }}
          onPointerDown={(e) => {
            const store = useWorkflowStore.getState();
            if (store.connecting.active) {
              e.stopPropagation();
              e.preventDefault();
              const conn = store.connecting;
              if (conn.sourceNodeId !== shape.id) {
                try {
                  const sourceMod = getModule(conn.sourceModuleType);
                  if (sourceMod.outputType !== null && canConnect(sourceMod.outputType, moduleType)) {
                    const added = addConnectionIfAbsent({
                      id: crypto.randomUUID(),
                      sourceNodeId: conn.sourceNodeId,
                      sourcePort: conn.sourcePort,
                      targetNodeId: shape.id,
                      targetPort: 'in',
                    });
                    if (added) invalidateNodeAndDownstream(this.editor, shape.id);
                  }
                } catch {}
              }
              store.cancelConnecting();
            }
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '8px 12px',
              minHeight: 36,
              flexShrink: 0,
              borderBottom: '1px solid var(--rf-border)',
              // Header gets a very soft module tint so different function nodes
              // are visually distinguishable at a glance without shouting.
              backgroundColor: hexToLightTint(colors.header, 0.93),
              borderRadius: '5px 8px 0 0',
            }}
          >
            {/* Icon chip — a slightly stronger tint behind the emoji to anchor the eye */}
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 22,
                height: 22,
                borderRadius: 5,
                backgroundColor: hexToLightTint(colors.header, 0.82),
                fontSize: 13,
                lineHeight: 1,
                flexShrink: 0,
              }}
            >
              <ModuleIcon type={moduleType} size={15} />
            </span>
            <span
              style={{
                flex: 1,
                fontSize: 12,
                fontWeight: 600,
                color: 'var(--rf-text)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              <span title={moduleLabel}>{moduleLabel}</span>
            </span>
            {status === 'done' && !!parsedConfig._reviewStatus
              ? <span style={{ color: parsedConfig._reviewStatus === 'supported' ? '#227454' : '#92560b', fontSize: 11 }}>
                {parsedConfig._reviewStatus === 'supported' ? '已复核' : parsedConfig._reviewStatus === 'insufficient' ? '证据不足' : '待复核'}
              </span>
              : status !== 'idle' && <span style={{ color: statusCfg.color, fontSize: 10 }}>{statusCfg.label}</span>}
            {providerInfo && (
              <span
                title={providerInfo}
                style={{
                  fontSize: 10,
                  color: 'var(--rf-text-dim)',
                  fontWeight: 500,
                  maxWidth: 82,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {providerInfo}
              </span>
            )}
            <span className={statusCfg.dotClass} title={statusCfg.label} />
          </div>

          {/* Model selection now lives in the NodeDetail side panel (consistent
              with idea-gen's per-slot config); the provider chip in the header
              above already shows the model a node ran with. */}
          <ScrollableContainer contentStyle={nodeContentStyle()}>
            {content}
          </ScrollableContainer>

          {isRunning && <div className="rf-progress-bar" />}

          {moduleType !== 'planner' && <div
            data-port={shape.id}
            data-side="left"
            title="输入端口"
            style={{
              position: 'absolute',
              left: -7,
              top: '50%',
              transform: 'translateY(-50%)',
              width: 12,
              height: 12,
              boxSizing: 'border-box',
              borderRadius: '50%',
              backgroundColor: 'var(--rf-bg)',
              border: `2px solid ${colors.header}`,
              cursor: 'crosshair',
              zIndex: 10,
              boxShadow: 'var(--rf-shadow-sm)',
              transition: 'transform var(--rf-duration) var(--rf-ease)',
            }}
            onPointerOver={(e) => { (e.currentTarget as HTMLElement).style.transform = 'translateY(-50%) scale(1.25)'; }}
            onPointerOut={(e) => { (e.currentTarget as HTMLElement).style.transform = 'translateY(-50%) scale(1)'; }}
            onPointerDown={(e) => {
              e.stopPropagation();
              e.preventDefault();
              const store = useWorkflowStore.getState();
              if (store.connecting.active) {
                const conn = store.connecting;
                if (conn.sourceNodeId !== shape.id) {
                  try {
                    const sourceMod = getModule(conn.sourceModuleType);
                    if (sourceMod.outputType !== null && canConnect(sourceMod.outputType, moduleType)) {
                      const added = addConnectionIfAbsent({
                        id: crypto.randomUUID(),
                        sourceNodeId: conn.sourceNodeId,
                        sourcePort: conn.sourcePort,
                        targetNodeId: shape.id,
                        targetPort: 'in',
                      });
                      if (added) invalidateNodeAndDownstream(this.editor, shape.id);
                    }
                  } catch {}
                }
                store.cancelConnecting();
              }
            }}
          />}
          {hasOutput && (
            <div
              data-port={shape.id}
              data-side="right"
              title="输出端口"
              style={{
                position: 'absolute',
                right: -7,
                top: '50%',
                transform: 'translateY(-50%)',
                width: 12,
                height: 12,
                boxSizing: 'border-box',
                borderRadius: '50%',
                backgroundColor: colors.header,
                border: '2px solid var(--rf-bg)',
                cursor: 'crosshair',
                zIndex: 10,
                boxShadow: 'var(--rf-shadow-sm)',
                transition: 'transform var(--rf-duration) var(--rf-ease)',
              }}
              onPointerOver={(e) => { (e.currentTarget as HTMLElement).style.transform = 'translateY(-50%) scale(1.25)'; }}
              onPointerOut={(e) => { (e.currentTarget as HTMLElement).style.transform = 'translateY(-50%) scale(1)'; }}
              onPointerDown={(e) => {
                e.stopPropagation();
                e.preventDefault();
                const rect = (e.target as HTMLElement).getBoundingClientRect();
                useWorkflowStore.getState().startConnecting(
                  shape.id,
                  moduleType,
                  'out',
                  rect.left + rect.width / 2,
                  rect.top + rect.height / 2,
                );
              }}
            />
          )}
        </div>
      </HTMLContainer>
    );
  }
}
