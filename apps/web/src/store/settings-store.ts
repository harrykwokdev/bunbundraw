import { create } from 'zustand';

export type ConfigStatus = 'unknown' | 'testing' | 'ok' | 'error';

export interface LLMConfig {
  id: string;
  provider: string;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface AppSettings {
  configs: LLMConfig[];
  activeId: string | null;
  promptTemplates: Record<string, string>;
}

const STORAGE_KEY = 'researchflow-settings';

function genId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

const DEFAULT_SETTINGS: AppSettings = {
  configs: [],
  activeId: null,
  promptTemplates: {},
};

function loadSettings(): AppSettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.configs && Array.isArray(parsed.configs)) return { ...DEFAULT_SETTINGS, ...parsed };
      if (parsed.config && parsed.config.apiKey) {
        return {
          ...DEFAULT_SETTINGS,
          configs: [{ id: genId(), ...parsed.config }],
          activeId: null,
        };
      }
      if (parsed.providers && parsed.defaultProvider) {
        const active = parsed.providers.find((p: { provider: string }) => p.provider === parsed.defaultProvider);
        if (active && active.apiKey) {
          const id = genId();
          return {
            ...DEFAULT_SETTINGS,
            configs: [{ id, provider: active.provider, baseUrl: active.baseUrl || '', apiKey: active.apiKey, model: active.model || '' }],
            activeId: id,
          };
        }
      }
    }
  } catch {}
  return DEFAULT_SETTINGS;
}

interface SettingsState {
  settings: AppSettings;
  configStatus: Record<string, ConfigStatus>;
  configError: Record<string, string>;
  initialized: boolean;
  init: () => void;
  addConfig: (config?: Partial<LLMConfig>) => string;
  updateConfig: (id: string, updates: Partial<LLMConfig>) => void;
  removeConfig: (id: string) => void;
  setActive: (id: string) => void;
  getActiveProvider: () => LLMConfig | undefined;
  setConfigStatus: (id: string, status: ConfigStatus, error?: string) => void;
  updatePromptTemplate: (moduleType: string, template: string) => void;
}

function save(settings: AppSettings) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  settings: DEFAULT_SETTINGS,
  configStatus: {},
  configError: {},
  initialized: false,

  init: () => {
    if (get().initialized) return;
    set({ settings: loadSettings(), initialized: true });
  },

  addConfig: (config) => {
    const id = genId();
    set((state) => {
      const newConfig: LLMConfig = { id, provider: config?.provider || 'openai', baseUrl: config?.baseUrl || '', apiKey: config?.apiKey || '', model: config?.model || '' };
      const configs = [...state.settings.configs, newConfig];
      const settings = { ...state.settings, configs, activeId: state.settings.activeId || id };
      save(settings);
      return { settings };
    });
    return id;
  },

  updateConfig: (id, updates) =>
    set((state) => {
      const configs = state.settings.configs.map((c) => c.id === id ? { ...c, ...updates } : c);
      const settings = { ...state.settings, configs };
      save(settings);
      return { settings };
    }),

  removeConfig: (id) =>
    set((state) => {
      const configs = state.settings.configs.filter((c) => c.id !== id);
      const activeId = state.settings.activeId === id ? (configs[0]?.id ?? null) : state.settings.activeId;
      const { [id]: _s, ...restStatus } = state.configStatus;  
      const { [id]: _e, ...restError } = state.configError;  
      const settings = { ...state.settings, configs, activeId };
      save(settings);
      return { settings, configStatus: restStatus, configError: restError };
    }),

  setActive: (id) =>
    set((state) => {
      const settings = { ...state.settings, activeId: id };
      save(settings);
      return { settings };
    }),

  getActiveProvider: () => {
    const { configs, activeId } = get().settings;
    if (activeId) return configs.find((c) => c.id === activeId);
    return configs.find((c) => c.apiKey);
  },

  setConfigStatus: (id, status, error?) =>
    set((state) => ({
      configStatus: { ...state.configStatus, [id]: status },
      configError: error ? { ...state.configError, [id]: error } : (() => { const { [id]: _, ...rest } = state.configError; return rest; })(),  
    })),

  updatePromptTemplate: (moduleType, template) =>
    set((state) => {
      const promptTemplates = { ...state.settings.promptTemplates, [moduleType]: template };
      const settings = { ...state.settings, promptTemplates };
      save(settings);
      return { settings };
    }),
}));
