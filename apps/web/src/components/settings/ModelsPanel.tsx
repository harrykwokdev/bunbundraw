import { useRef, useState } from 'react';
import { Check, ChevronDown, ExternalLink, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { MODEL_PRESETS, presetFor, readyModel } from '@researchflow/shared';
import { useSettingsStore, type LLMConfig } from '@/store/settings-store';
import { DEMO_MODE } from '@/lib/demo';
import { ScrollableContainer } from '@/components/canvas/shapes/ScrollableContainer';
import './models.css';

function ModelCard({ config, open, onToggle }: { config: LLMConfig; open: boolean; onToggle: () => void }) {
  const { settings, updateConfig, removeConfig, setActive, setConfigStatus, configStatus,
    configError, availableModels, setAvailableModels } = useSettingsStore();
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState('');
  const [removing, setRemoving] = useState(false);
  const [address, setAddress] = useState<string | null>(null);
  const version = useRef(0);
  const { id, baseUrl, apiKey, model } = config;
  const preset = presetFor(config);
  const active = settings.activeId === id;
  const selected = preset?.label || (config.provider === 'anthropic' ? 'Anthropic 兼容' : 'OpenAI 兼容');
  const status = configStatus[id];
  const busy = loading || status === 'testing' || address !== null;
  const models = availableModels[id] ?? [];
  const canLoad = !!preset && (!!apiKey.trim() || preset.id === 'ollama');

  function update(fields: Partial<LLMConfig>) {
    version.current++;
    setNotice('');
    setLoading(false);
    updateConfig(id, fields);
  }

  async function request(action: 'test' | 'models') {
    const seq = ++version.current;
    setNotice('');
    if (action === 'models') setLoading(true);
    else setConfigStatus(id, 'testing');
    try {
      const response = await fetch('/api/llm/' + action, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: config.provider, baseUrl, apiKey, model }),
      });
      const result = await response.json();
      if (seq !== version.current) return;
      if (!response.ok || result.error) throw new Error(result.error || '模型服务请求失败');
      if (action === 'test') setConfigStatus(id, 'ok');
      else {
        setAvailableModels(id, result.models);
        setNotice('已读取 ' + result.models.length + ' 个模型，可在节点单独选择版本。');
      }
    } catch (error) {
      if (seq !== version.current) return;
      const message = error instanceof Error ? error.message : '请检查网络连接';
      if (action === 'models') setNotice(message);
      else setConfigStatus(id, 'error', message);
    } finally {
      if (seq === version.current) setLoading(false);
    }
  }

  return <section className="rf-config">
    <div className="rf-row">
      <button className="rf-config-heading" aria-label={(open ? '收起 ' : '展开 ') + selected + ' 配置'}
        aria-expanded={open} onClick={onToggle}>
        <ChevronDown size={15} style={{ transform: open ? undefined : 'rotate(-90deg)' }} />
        <span><b>{selected}</b><small>{model || '待填写模型 ID'}</small></span>
      </button>
      {active ? <span className="rf-default-model"><Check size={12} />默认</span>
        : <button disabled={!readyModel(config)} onClick={() => setActive(id)}>设为默认</button>}
      <button aria-label={'删除 ' + selected + ' 配置'} onClick={() => setRemoving(!removing)}><Trash2 size={15} /></button>
    </div>
    {removing && <div className="rf-row rf-caution">
      删除后，关联节点需要重新选模型。
      <button onClick={() => setRemoving(false)}>取消</button>
      <button onClick={() => { version.current++; removeConfig(id); }}>确认删除</button>
    </div>}
    {open && <div className="rf-config-form">
      <div className="rf-row">
        <label>接口协议
          <select value={config.provider === 'anthropic' ? 'anthropic' : 'openai'}
            onChange={(e) => update({ provider: e.target.value })}>
            <option value="openai">OpenAI 兼容</option><option value="anthropic">Anthropic</option>
          </select>
        </label>
        {preset && <a href={preset.docs} target="_blank" rel="noreferrer">官方文档 <ExternalLink size={12} /></a>}
      </div>
      <label>Base URL
        <input type="url" value={address ?? baseUrl} placeholder={config.provider === 'anthropic' ? 'https://api.anthropic.com/v1' : 'https://api.openai.com/v1'}
          onChange={(e) => {
            if (apiKey) setAddress(e.target.value === baseUrl ? null : e.target.value);
            else update({ baseUrl: e.target.value });
          }}/>
      </label>
      {address !== null && <div className="rf-row rf-caution">
        确认更换地址后需要重新填写密钥。
        <button onClick={() => setAddress(null)}>取消</button>
        <button onClick={() => { update({ baseUrl: address.trim(), apiKey: '' }); setAddress(null); }}>确认更换</button>
      </div>}
      <label>API Key {preset?.id === 'ollama' ? '· 本机可留空' : ''}
        <input type="password" value={apiKey} disabled={DEMO_MODE || address !== null} autoComplete="off"
          placeholder={DEMO_MODE ? '演示版无需密钥' : '仅保存在当前浏览器'}
          onChange={(e) => update({ apiKey: e.target.value })} />
      </label>
      <div className="rf-row">
        <label>模型 ID
          <input value={model} list={'rf-options-' + id} autoComplete="off"
            onChange={(e) => update({ model: e.target.value })} placeholder="填写服务商提供的准确 ID" />
          <datalist id={'rf-options-' + id}>{models.map((m) => <option key={m} value={m} />)}</datalist>
        </label>
        <button disabled={DEMO_MODE || !canLoad || busy} title={preset ? '发送请求到本配置的模型列表接口' : '自定义地址请手动填写模型 ID'}
          onClick={() => request('models')}><RefreshCw size={13} />{loading ? '读取中' : '读取模型列表'}</button>
      </div>
      {!!models.length && <label>接口返回的模型
        <select value={models.includes(model) ? model : ''} onChange={(e) => update({ model: e.target.value })}>
          <option disabled value="">选择账号可用版本…</option>
          {models.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
      </label>}
      {preset && <div className="rf-suggestions">
        <small>官方示例</small>
        {preset.models.map((name) => <button key={name} aria-pressed={name === model}
          onClick={() => update({ model: name })}>{name}</button>)}
      </div>}
      {notice && <small role="status">{notice}</small>}
      <button className="rf-test-model" disabled={DEMO_MODE || busy || !readyModel(config)} onClick={() => request('test')}>
        {status === 'testing' ? '正在请求模型…' : status === 'ok' ? '连接正常 · 再次检测' : '检测连接'}
      </button>
      {status === 'error' && <div role="alert" className="rf-caution">{configError[id]}</div>}
    </div>}
  </section>;
}

export function ModelsPanel() {
  const { settings, addConfig } = useSettingsStore();
  const [openId, setOpenId] = useState<string | null>(null);
  const [presetId, choose] = useState(MODEL_PRESETS[0].id);
  const preset = MODEL_PRESETS.find((p) => p.id === presetId);
  return <ScrollableContainer contentStyle={{ padding: '14px 16px' }}>
    <div className="rf-model-settings">
      <div className="rf-row rf-preset">
        <select aria-label="模型配置模板" value={presetId} onChange={(e) => choose(e.target.value)}>
          {MODEL_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label} · {p.models[0]}</option>)}
          <option value="custom">自定义接口</option>
        </select>
        <button onClick={() => setOpenId(addConfig(preset ? {
          provider: preset.provider, baseUrl: preset.baseUrl, model: preset.models[0],
        } : {}))}><Plus size={15} />添加配置</button>
      </div>
      <small>{DEMO_MODE ? '可预览模型模板。填写密钥和连接模型请使用本地版。' : '选择模板新建配置。密钥仅保存在此浏览器，检测连接会发送一条短消息。'}</small>
      {settings.configs.map((config) => <ModelCard key={config.id} config={config} open={config.id === openId}
        onToggle={() => setOpenId(openId === config.id ? null : config.id)} />)}
    </div>
  </ScrollableContainer>;
}
