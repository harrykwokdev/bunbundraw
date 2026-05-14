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
import { STATUS_CONFIG, getNodeColors, nodeContentStyle } from './shared';
import { useWorkflowStore } from '@/store/workflow-store';
import { useSettingsStore } from '@/store/settings-store';
import { parseLLMOutput, getOutputSummary } from '@researchflow/agent-runtime/output-parser';
import { ScrollableContainer } from './ScrollableContainer';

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
    const editor = this.editor;
    const colors = getNodeColors(moduleType);
    const statusCfg = STATUS_CONFIG[status] ?? STATUS_CONFIG.idle;

    let providerInfo = '';
    let currentSlot = '';
    try {
      if (parsedConfig._provider) {
        const label = (parsedConfig._provider as string) === 'anthropic' ? 'Claude' : (parsedConfig._provider as string);
        providerInfo = parsedConfig._model ? `${label}/${parsedConfig._model as string}` : label;
      }
      if (parsedConfig._currentSlot) {
        currentSlot = parsedConfig._currentSlot as string;
      }
    } catch {}

    let moduleIcon = colors.icon;
    let moduleLabel = colors.label;
    let moduleDescription = '';
    let hasOutput = true;
    try {
      const mod = getModule(moduleType);
      moduleIcon = mod.icon;
      moduleLabel = mod.label;
      moduleDescription = mod.description;
      hasOutput = mod.outputType !== null;
    } catch {}

    let content: React.ReactNode;
    if (status === 'running' || status === 'queued') {
      let runningLabel = status === 'queued' ? '排队中...' : '运行中...';
      if (status === 'running' && currentSlot) {
        runningLabel = `生成中 ${currentSlot}...`;
      }
      let streamPreview = '';
      try {
        if (status === 'running' && outputData) {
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
      content = streamPreview ? (
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginBottom: 4, color: '#2563eb' }}>
            <span style={{ fontSize: 10 }}>⏳</span> <span style={{ fontSize: 10 }}>{runningLabel}</span>
          </div>
          <div style={{ wordBreak: 'break-all', color: '#475569' }}>{streamPreview}</div>
        </div>
      ) : (
        <div style={{ color: '#2563eb', display: 'flex', alignItems: 'center', gap: 4 }}>
          <span>⏳</span> {runningLabel}
        </div>
      );
    } else if (status === 'error' && errorMessage) {
      content = <div style={{ color: '#dc2626' }}>{errorMessage}</div>;
    } else if (status === 'done' && outputData) {
      let previewText = '';
      try {
        const raw = typeof outputData === 'string' ? outputData : JSON.stringify(outputData);
        if (moduleType === 'ask') {
          try {
            const parsed = JSON.parse(raw);
            previewText = typeof parsed === 'string' ? parsed : (parsed.answer || parsed.content || raw);
          } catch {
            previewText = raw.startsWith('"') && raw.endsWith('"') ? raw.slice(1, -1) : raw;
          }
        } else {
          const parsed = parseLLMOutput(raw);
          if (parsed) {
            previewText = getOutputSummary(moduleType, parsed);
          }
          if (!previewText) {
            previewText = typeof parsed === 'string' ? parsed : JSON.stringify(parsed);
          }
        }
      } catch {
        previewText = typeof outputData === 'string' ? outputData : JSON.stringify(outputData);
      }
      content = <div style={{ wordBreak: 'break-all' }}>{previewText}</div>;
    } else {
      content = <div style={{ color: '#94a3b8', fontStyle: 'italic' }}>{moduleDescription || '等待连线数据'}</div>;
    }

    const isSelected = this.editor.getSelectedShapeIds().includes(
      shape.id as unknown as import('tldraw').TLShapeId
    );

    return (
      <HTMLContainer>
        <div
          style={{
            width: w,
            height: h,
            borderRadius: 10,
            overflow: 'visible',
            backgroundColor: colors.bg,
            border: `1.5px solid ${isSelected ? '#3b82f6' : '#e2e8f0'}`,
            display: 'flex',
            flexDirection: 'column',
            fontFamily: 'system-ui, -apple-system, sans-serif',
            pointerEvents: 'all',
            position: 'relative',
            boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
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
                    store.addConnection({
                      id: crypto.randomUUID(),
                      sourceNodeId: conn.sourceNodeId,
                      sourcePort: conn.sourcePort,
                      targetNodeId: shape.id,
                      targetPort: 'in',
                    });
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
              gap: 6,
              padding: '6px 10px',
              borderBottom: `2px solid ${colors.header}`,
              color: '#1e293b',
              fontSize: 12,
              fontWeight: 600,
              minHeight: 30,
              flexShrink: 0,
            }}
          >
            <span style={{ fontSize: 14 }}>{moduleIcon}</span>
            <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {moduleLabel}
            </span>
            <span
              style={{
                fontSize: 9,
                padding: '1px 6px',
                borderRadius: 4,
                backgroundColor: '#f1f5f9',
                color: '#64748b',
                fontWeight: 500,
                maxWidth: 100,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {providerInfo || 'Fn'}
            </span>
            {status !== 'idle' && (
              <span
                style={{
                  fontSize: 9,
                  padding: '1px 6px',
                  borderRadius: 4,
                  backgroundColor: statusCfg.bgColor,
                  color: statusCfg.color,
                  fontWeight: 600,
                }}
              >
                {statusCfg.label}
              </span>
            )}
          </div>

          {(() => {
            if (moduleType === 'idea-gen') return null;
            const configs = useSettingsStore.getState().settings.configs.filter((c) => c.apiKey);
            const nodeConfig = parsedConfig;
            const selectedId = nodeConfig._llmConfigId as string | undefined;

            if (configs.length === 0) {
              return (
                <div style={{ padding: '4px 10px', flexShrink: 0, fontSize: 10, color: '#f59e0b', fontStyle: 'italic' }}>
                  请先在设置中添加模型配置
                </div>
              );
            }

            return (
              <div
                style={{ padding: '3px 10px', flexShrink: 0 }}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <select
                  value={selectedId || ''}
                  onChange={(e) => {
                    e.stopPropagation();
                    const val = e.target.value;
                    const newConfig = { ...nodeConfig, _llmConfigId: val || undefined };
                    editor.updateShape({
                      id: shape.id,
                      type: 'function-node',
                      props: { config: JSON.stringify(newConfig) },
                    });
                  }}
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    width: '100%',
                    padding: '3px 6px',
                    borderRadius: 4,
                    border: `1px solid ${selectedId ? colors.header + '30' : '#fbbf2460'}`,
                    backgroundColor: selectedId ? colors.bg : '#fffbeb',
                    color: selectedId ? '#475569' : '#b45309',
                    fontSize: 10,
                    fontFamily: 'system-ui, -apple-system, sans-serif',
                    outline: 'none',
                    cursor: 'pointer',
                    appearance: 'none',
                    WebkitAppearance: 'none',
                    backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M0 0l5 6 5-6z' fill='${selectedId ? encodeURIComponent(colors.header) : '%23b45309'}'/%3E%3C/svg%3E")`,
                    backgroundRepeat: 'no-repeat',
                    backgroundPosition: 'right 6px center',
                    paddingRight: 20,
                    boxSizing: 'border-box',
                    fontWeight: 500,
                  }}
                >
                  <option value="">选择模型...</option>
                  {configs.map((c) => {
                    const label = c.provider === 'anthropic' ? 'Claude' : c.provider;
                    return <option key={c.id} value={c.id}>{label}/{c.model}</option>;
                  })}
                </select>
              </div>
            );
          })()}

          <ScrollableContainer
            contentStyle={nodeContentStyle()}
          >
            {content}
          </ScrollableContainer>

          <div
            data-port={shape.id}
            data-side="left"
            style={{
              position: 'absolute',
              left: -8.75,
              top: '50%',
              transform: 'translateY(-50%)',
              width: 16,
              height: 16,
              boxSizing: 'border-box',
              borderRadius: '50%',
              backgroundColor: colors.header,
              border: '2px solid #ffffff',
              cursor: 'crosshair',
              zIndex: 10,
              boxShadow: '0 1px 3px rgba(0,0,0,0.15)',
            }}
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
                      store.addConnection({
                        id: crypto.randomUUID(),
                        sourceNodeId: conn.sourceNodeId,
                        sourcePort: conn.sourcePort,
                        targetNodeId: shape.id,
                        targetPort: 'in',
                      });
                    }
                  } catch {}
                }
                store.cancelConnecting();
              }
            }}
          />
          {hasOutput && (
            <div
              data-port={shape.id}
              data-side="right"
              style={{
                position: 'absolute',
                right: -8.75,
                top: '50%',
                transform: 'translateY(-50%)',
                width: 16,
                height: 16,
                boxSizing: 'border-box',
                borderRadius: '50%',
                backgroundColor: colors.header,
                border: '2px solid #ffffff',
                cursor: 'crosshair',
                zIndex: 10,
                boxShadow: '0 1px 3px rgba(0,0,0,0.15)',
              }}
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
