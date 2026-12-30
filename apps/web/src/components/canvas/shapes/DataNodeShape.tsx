import { ModuleIcon } from '../ModuleIcon';
import { DEMO_MODE } from '@/lib/demo';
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
import { STATUS_CONFIG, getNodeColors, hexToLightTint, nodeContentStyle } from './shared';
import { useWorkflowStore } from '@/store/workflow-store';
import { ScrollableContainer } from './ScrollableContainer';
import { invalidateDownstreamNodes } from '../graph-state';

// The side panel retains the full document and citations. Keep the card
// scannable even when the first match includes a long source ID or abstract.
function toolPreview(type: string, output: string) {
  if (!output.startsWith('# ')) return output;
  const lines = output.split('\n').filter(Boolean);
  const title = lines[0].slice(2);
  if (type === 'web-fetch') return [title, ...lines.slice(2, 5)].join('\n');
  const matches = lines.filter((line) => /^## \d+\. /.test(line)).slice(0, 3)
    .map((line) => line.slice(3).replace(/ · #{1,6} /g, ' · '));
  return [title, lines[1], ...matches].filter(Boolean).join('\n');
}

export type DataNodeShape = TLBaseShape<
  'data-node',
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
    'data-node': DataNodeShape['props'];
  }
}

export const dataNodeShapeProps = {
  w: T.nonZeroNumber,
  h: T.nonZeroNumber,
  moduleType: T.string,
  status: T.string,
  inputData: T.string,
  outputData: T.string,
  config: T.string,
  errorMessage: T.string,
};

export class DataNodeShapeUtil extends BaseBoxShapeUtil<DataNodeShape> {
  static override type = 'data-node' as const;
  static override props = dataNodeShapeProps;

  override canResize = () => true;
  override isAspectRatioLocked = () => false;

  getDefaultProps(): DataNodeShape['props'] {
    return {
      w: 200,
      h: 120,
      moduleType: 'pdf-input',
      status: 'idle',
      inputData: '',
      outputData: '',
      config: '',
      errorMessage: '',
    };
  }

  override getGeometry(shape: DataNodeShape) {
    return new Group2d({
      children: [
        new Rectangle2d({ width: shape.props.w, height: shape.props.h, isFilled: true }),
      ],
    });
  }

  override getIndicatorPath(_shape: DataNodeShape) {  
    return new Path2D();
  }

  override onResize(shape: DataNodeShape, info: Parameters<typeof resizeBox>[1]) {
    return resizeBox(shape, info);
  }

  override getInterpolatedProps(
    startShape: DataNodeShape,
    endShape: DataNodeShape,
    t: number
  ): DataNodeShape['props'] {
    return {
      ...startShape.props,
      w: lerp(startShape.props.w, endShape.props.w, t),
      h: lerp(startShape.props.h, endShape.props.h, t),
    };
  }

  component(shape: DataNodeShape) {
    const { w, h, moduleType, status, inputData, outputData, errorMessage } = shape.props;
    let parsedInput: Record<string, unknown> | string = '';
    try { parsedInput = inputData ? JSON.parse(inputData) : ''; } catch {}
    let parsedOutput: Record<string, unknown> | string = outputData;
    try { parsedOutput = outputData ? JSON.parse(outputData) : ''; } catch {}
    const editor = this.editor;
    const colors = getNodeColors(moduleType);
    const statusCfg = STATUS_CONFIG[status] ?? STATUS_CONFIG.idle;

    let previewText = '';
    try {
      if (outputData) {
        previewText = typeof parsedOutput === 'string' ? parsedOutput : JSON.stringify(parsedOutput);
      } else if (inputData) {
        if (typeof parsedInput === 'object' && parsedInput !== null && 'fileName' in parsedInput) {
          previewText = (parsedInput as { fileName: string }).fileName;
        } else if (typeof parsedInput === 'string') {
          previewText = parsedInput;
        } else {
          previewText = JSON.stringify(parsedInput);
        }
      }
    } catch {
      previewText = inputData || outputData || '';
    }

    let moduleLabel = colors.label;
    try {
      const mod = getModule(moduleType);
      moduleLabel = mod.label;
      const cfg = JSON.parse(shape.props.config || '{}');
      if (typeof cfg?._label === 'string') moduleLabel = cfg._label;
    } catch {}

    const isTextInput = moduleType === 'text-input';
    const isPdfInput = moduleType === 'pdf-input';
    // Tool data nodes (arxiv-search, web-fetch) are produced from config —
    // they don't have a file upload affordance on the canvas.
    const isToolDataNode =
      moduleType === 'arxiv-search' ||
      moduleType === 'web-fetch' ||
      moduleType === 'library-search';
    let toolConfigSummary = '';
    if (isToolDataNode) {
      if (previewText) previewText = toolPreview(moduleType, previewText);
      try {
        const cfg = shape.props.config ? JSON.parse(shape.props.config) : {};
        if (moduleType === 'arxiv-search') {
          toolConfigSummary = cfg.query ? `🔎 ${cfg.query}` : '点击右侧面板设置关键词';
        } else if (moduleType === 'web-fetch') {
          toolConfigSummary = cfg.url ? `🔗 ${cfg.url}` : '点击右侧面板设置 URL';
        } else if (moduleType === 'library-search') {
          toolConfigSummary = cfg.query ? `📚 ${cfg.query}` : '点击右侧面板设置关键词';
        }
      } catch {
        toolConfigSummary = '点击右侧面板配置';
      }
    }

    let pdfUrl: string | null = null;
    let pdfFileName = '';
    let pdfTextPreview = '';
    try {
      if (isPdfInput && inputData && typeof parsedInput === 'object') {
        const inp = parsedInput as Record<string, unknown>;
        if (inp.filePath) {
          pdfUrl = `/api/files/${inp.filePath}`;
          pdfFileName = inp.fileName as string || '';
          pdfTextPreview = inp.textPreview as string || '';
        }
      }
    } catch {}

    let savedText = '';
    try {
      if (isTextInput && inputData) {
        savedText = typeof parsedInput === 'string' ? parsedInput : ((parsedInput as Record<string, unknown>).text as string ?? '');
      }
    } catch {
      savedText = typeof inputData === 'string' ? inputData : '';
    }

    const acceptTypes = '.pdf,application/pdf';

    const uploadLabel = status === 'uploading'
      ? '上传中...'
      : '上传 PDF';

    const emptyHint = '暂无数据';

    const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file || useWorkflowStore.getState().run?.status === 'running') return;
      editor.updateShape({ id: shape.id, type: 'data-node', props: { status: 'uploading' } });
      try {
        const formData = new FormData();
        formData.append('file', file);
        formData.append('nodeId', shape.id);
        // Send workflow + node type so the server can upsert the parent `nodes`
        // row before inserting `files` — avoids FK failure when uploading
        // immediately after dropping a fresh node.
        const wid = useWorkflowStore.getState().workflowId;
        if (wid) formData.append('workflowId', wid);
        formData.append('nodeType', moduleType);
        const res = await fetch('/api/upload', { method: 'POST', body: formData });
        if (!res.ok) {
          const errBody = await res.json().catch(() => ({ error: 'Upload failed' }));
          throw new Error(errBody.error || 'Upload failed');
        }
        const data = await res.json();
        editor.updateShape({
          id: shape.id,
          type: 'data-node',
          props: {
            inputData: JSON.stringify({
              fileName: file.name,
              fileId: data.id,
              filePath: data.filePath,
              textPreview: data.textPreview,
            }),
            status: 'done', errorMessage: '', outputData: '',
          },
        });
        invalidateDownstreamNodes(editor, shape.id);
      } catch (err) {
        editor.updateShape({
          id: shape.id,
          type: 'data-node',
          props: {
            status: 'error',
            errorMessage: err instanceof Error ? err.message : 'Upload failed',
          },
        });
      }
    };

    const isUploading = status === 'uploading';

    const isSelected = this.editor.getSelectedShapeIds().includes(
      shape.id as unknown as import('tldraw').TLShapeId
    );

    const isError = status === 'error';
    const isRunning = status === 'uploading' || status === 'running' || status === 'queued';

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
              backgroundColor: hexToLightTint(colors.header, 0.93),
              borderRadius: '5px 8px 0 0',
            }}
          >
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
              {moduleLabel}
            </span>
            {status !== 'idle' && <span style={{ color: statusCfg.color, fontSize: 10 }}>{statusCfg.label}</span>}
            <span className={statusCfg.dotClass} title={statusCfg.label} />
          </div>

          {isTextInput ? (
            <>
              <textarea
                value={savedText}
                placeholder="在此输入文本..."
                onChange={(e) => {
                  if (useWorkflowStore.getState().run?.status === 'running') return;
                  editor.updateShape({
                    id: shape.id,
                    type: 'data-node',
                    props: {
                      inputData: JSON.stringify({ text: e.target.value }),
                      status: 'idle',
                      outputData: '',
                      errorMessage: '',
                    },
                  });
                  invalidateDownstreamNodes(editor, shape.id);
                }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                style={{
                  flex: 1,
                  minHeight: 0,
                  padding: '6px 10px',
                  border: 'none',
                  outline: 'none',
                  resize: 'none',
                  fontSize: 10,
                  lineHeight: 1.4,
                  color: '#334155',
                  fontFamily: 'system-ui, -apple-system, sans-serif',
                  backgroundColor: 'transparent',
                  boxSizing: 'border-box',
                  width: '100%',
                }}
              />
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '4px 10px',
                  borderTop: '1px solid #f1f5f9',
                  flexShrink: 0,
                  minHeight: 28,
                }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  onClick={() => {
                    if (!savedText.trim() || useWorkflowStore.getState().run?.status === 'running') return;
                    editor.updateShape({
                      id: shape.id,
                      type: 'data-node',
                      props: { status: 'done', errorMessage: '', outputData: savedText },
                    });
                  }}
                  style={{
                    flex: 1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '2px 8px',
                    borderRadius: 6,
                    backgroundColor: status === 'done' ? '#dcfce7' : (savedText.trim() ? colors.header : '#f1f5f9'),
                    color: status === 'done' ? '#16a34a' : (savedText.trim() ? '#ffffff' : '#94a3b8'),
                    border: '1px solid',
                    borderColor: status === 'done' ? '#bbf7d0' : (savedText.trim() ? 'transparent' : '#e2e8f0'),
                    fontSize: 10,
                    cursor: savedText.trim() ? 'pointer' : 'default',
                    fontWeight: 600,
                  }}
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  {status === 'done' ? '✓ 已完成' : '完成输入'}
                </button>
              </div>
            </>
          ) : (
            <>
              <ScrollableContainer
                contentStyle={nodeContentStyle()}
              >
                {errorMessage ? (
                  <div style={{ color: '#dc2626' }}>{errorMessage}</div>
                ) : isPdfInput && pdfUrl ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <span style={{ fontSize: 11, color: '#dc2626' }}>PDF</span>
                      <span style={{ fontSize: 10, color: '#334155', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                        {pdfFileName}
                      </span>
                    </div>
                    {pdfTextPreview && (
                      <div style={{ fontSize: 9, color: '#64748b', lineHeight: 1.4, wordBreak: 'break-all' }}>
                        {pdfTextPreview.slice(0, 200)}{pdfTextPreview.length > 200 ? '...' : ''}
                      </div>
                    )}
                    <button
                      onClick={(e) => { e.stopPropagation(); window.open(pdfUrl!, '_blank'); }}
                      onPointerDown={(e) => e.stopPropagation()}
                      style={{
                        padding: '3px 8px',
                        borderRadius: 4,
                        border: '1px solid #dc262620',
                        backgroundColor: '#fef2f2',
                        color: '#dc2626',
                        fontSize: 10,
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 3,
                        fontFamily: 'inherit',
                      }}
                    >
                      <span style={{ fontSize: 10 }}>↗</span> 预览 PDF
                    </button>
                  </div>
                ) : isToolDataNode && !previewText ? (
                  <div style={{ color: '#475569', wordBreak: 'break-all' }}>{toolConfigSummary}</div>
                ) : previewText ? (
                  <div style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{previewText}</div>
                ) : (
                  <div style={{ color: '#94a3b8', fontStyle: 'italic' }}>{emptyHint}</div>
                )}
              </ScrollableContainer>

              {!isToolDataNode && !DEMO_MODE && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '4px 10px',
                    gap: 6,
                    borderTop: '1px solid #f1f5f9',
                    flexShrink: 0,
                    minHeight: 28,
                  }}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                >
                  <label
                    style={{
                      flex: 1,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: '2px 8px',
                      borderRadius: 6,
                      backgroundColor: isUploading ? '#f5f3ff' : '#f8fafc',
                      color: isUploading ? '#8b5cf6' : '#475569',
                      border: '1px solid #e2e8f0',
                      fontSize: 10,
                      cursor: isUploading ? 'not-allowed' : 'pointer',
                      fontWeight: 600,
                    }}
                    onPointerDown={(e) => e.stopPropagation()}
                  >
                    {uploadLabel}
                    <input
                      type="file"
                      accept={acceptTypes}
                      style={{ display: 'none' }}
                      onChange={handleFileUpload}
                      disabled={isUploading}
                      onPointerDown={(e) => e.stopPropagation()}
                    />
                  </label>
                </div>
              )}
            </>
          )}

          {isRunning && <div className="rf-progress-bar" />}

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
              const store = useWorkflowStore.getState();
              if (store.connecting.active) {
                store.cancelConnecting();
              } else {
                const rect = (e.target as HTMLElement).getBoundingClientRect();
                store.startConnecting(
                  shape.id,
                  moduleType,
                  'out',
                  rect.left + rect.width / 2,
                  rect.top + rect.height / 2,
                );
              }
            }}
          />
        </div>
      </HTMLContainer>
    );
  }
}
