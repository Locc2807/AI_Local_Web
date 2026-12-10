import {
  CreateWebWorkerMLCEngine,
  deleteModelAllInfoInCache,
  hasModelInCache,
  prebuiltAppConfig,
  type WebWorkerMLCEngine,
} from '@mlc-ai/web-llm';
import { useSyncExternalStore } from 'react';

export type ModelRole = 'extract' | 'ghost';

export const MODELS: Record<ModelRole, { id: string; label: string; purpose: string }> = {
  extract: {
    id: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC',
    label: 'Qwen2.5 1.5B Instruct',
    purpose: 'Bóc tách thông tin hồ sơ thành JSON 2 luồng',
  },
  ghost: {
    id: 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC',
    label: 'Qwen2.5 0.5B Instruct',
    purpose: 'Gợi ý chữ mờ khi gõ (Ghost Text)',
  },
};

export type ModelState = 'unknown' | 'not-loaded' | 'cached' | 'loading' | 'ready' | 'error';

export interface ModelStatus {
  state: ModelState;
  /** 0..1 khi đang tải. */
  progress: number;
  text: string;
  error?: string;
}

const ROLES = Object.keys(MODELS) as ModelRole[];
const initial = (): ModelStatus => ({ state: 'unknown', progress: 0, text: '' });

let statuses: Record<ModelRole, ModelStatus> = { extract: initial(), ghost: initial() };
const listeners = new Set<() => void>();
const engines = new Map<ModelRole, { engine: WebWorkerMLCEngine; worker: Worker }>();
const inflight = new Map<ModelRole, Promise<void>>();

function setStatus(role: ModelRole, next: Partial<ModelStatus>) {
  statuses = { ...statuses, [role]: { ...statuses[role], ...next } };
  listeners.forEach((l) => l());
}

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

/** Trạng thái hiện tại của một model (cập nhật theo thời gian thực). */
export function useModelStatus(role: ModelRole): ModelStatus {
  return useSyncExternalStore(subscribe, () => statuses[role]);
}

interface GpuAdapterLike {
  info?: { vendor?: string; architecture?: string; description?: string };
}
interface GpuLike {
  requestAdapter(options?: { powerPreference?: 'low-power' | 'high-performance' }): Promise<GpuAdapterLike | null>;
}
const getGpu = () => (navigator as unknown as { gpu?: GpuLike }).gpu;

export const hasWebGPU = () => getGpu() !== undefined;

export interface GpuInfo {
  supported: boolean;
  adapter: string | null;
  /** Lý do cụ thể khi không dùng được WebGPU (để người dùng biết cách xử lý). */
  reason: string | null;
}

/** Kiểm tra WebGPU và lấy tên adapter; khi thất bại trả về lý do cụ thể. */
export async function detectWebGPU(): Promise<GpuInfo> {
  const fail = (reason: string): GpuInfo => ({ supported: false, adapter: null, reason });

  if (!window.isSecureContext) {
    return fail(
      `Trang đang mở ở địa chỉ không an toàn (${window.location.origin}). WebGPU chỉ hoạt động trên https hoặc localhost — hãy mở bằng http://localhost:5173, không dùng địa chỉ IP hay tên máy.`,
    );
  }
  const gpu = getGpu();
  if (!gpu) {
    return fail(
      'Trình duyệt này không có WebGPU (navigator.gpu không tồn tại). Hãy dùng Chrome hoặc Edge bản 113 trở lên; không dùng Simple Browser của VS Code hay trình duyệt nhúng.',
    );
  }
  try {
    // Thử ưu tiên GPU rời trước, rồi mặc định.
    const adapter = (await gpu.requestAdapter({ powerPreference: 'high-performance' })) ?? (await gpu.requestAdapter());
    if (!adapter) {
      return fail(
        'Trình duyệt có WebGPU nhưng không lấy được GPU (requestAdapter trả về null). Thường do tắt "Dùng tăng tốc phần cứng" trong cài đặt trình duyệt, GPU bị chặn, hoặc tiến trình GPU vừa bị reset (ví dụ sau khi nạp model nặng) — hãy mở chrome://gpu kiểm tra mục WebGPU, bật tăng tốc phần cứng, rồi khởi động lại trình duyệt.',
      );
    }
    const i = adapter.info;
    const name = [i?.vendor, i?.architecture, i?.description].filter(Boolean).join(' · ');
    return { supported: true, adapter: name || null, reason: null };
  } catch (e) {
    return fail(`Không khởi tạo được WebGPU: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** VRAM ước tính (MB) theo danh sách model dựng sẵn của WebLLM. */
export function estimatedVramMB(role: ModelRole): number | null {
  const rec = prebuiltAppConfig.model_list.find((m) => m.model_id === MODELS[role].id);
  return rec?.vram_required_MB ?? null;
}

/** Cập nhật trạng thái "đã có trong cache trình duyệt" mà không tải gì. */
export async function refreshCacheState(role: ModelRole): Promise<void> {
  if (engines.has(role) || statuses[role].state === 'loading') return;
  try {
    const cached = await hasModelInCache(MODELS[role].id);
    setStatus(role, { state: cached ? 'cached' : 'not-loaded', progress: 0, text: '', error: undefined });
  } catch {
    setStatus(role, { state: 'not-loaded' });
  }
}

/**
 * Tải model (chỉ khi người dùng bấm). Nếu đã có trong cache thì nạp từ cache, không tải lại.
 * Trả về Promise dùng chung nếu đang tải.
 */
export function loadModel(role: ModelRole): Promise<void> {
  const running = inflight.get(role);
  if (running) return running;
  if (engines.has(role)) return Promise.resolve();
  if (!hasWebGPU()) {
    const error = 'Trình duyệt không hỗ trợ WebGPU';
    setStatus(role, { state: 'error', error, text: '' });
    return Promise.reject(new Error(error));
  }

  setStatus(role, { state: 'loading', progress: 0, text: 'Đang khởi tạo…', error: undefined });
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  const p = CreateWebWorkerMLCEngine(worker, MODELS[role].id, {
    initProgressCallback: (r) => setStatus(role, { progress: r.progress, text: r.text }),
  })
    .then((engine) => {
      engines.set(role, { engine, worker });
      setStatus(role, { state: 'ready', progress: 1, text: '' });
    })
    .catch((e: unknown) => {
      worker.terminate();
      const error = e instanceof Error ? e.message : String(e);
      setStatus(role, { state: 'error', error, text: '' });
      throw e;
    })
    .finally(() => inflight.delete(role));
  inflight.set(role, p);
  return p;
}

/** Engine đã sẵn sàng. Không bao giờ tự tải model (fail-soft: ném lỗi để giao diện báo). */
export function requireEngine(role: ModelRole): WebWorkerMLCEngine {
  const e = engines.get(role);
  if (!e) throw new Error(`Model ${MODELS[role].label} chưa được tải. Vào Cài đặt AI để tải.`);
  return e.engine;
}

export const isModelReady = (role: ModelRole) => engines.has(role);

/** Giải phóng bộ nhớ (giữ cache trên đĩa). */
export async function unloadModel(role: ModelRole): Promise<void> {
  const e = engines.get(role);
  if (e) {
    try {
      await e.engine.unload();
    } finally {
      e.worker.terminate();
      engines.delete(role);
    }
  }
  await refreshCacheState(role);
}

/** Xoá model khỏi cache trình duyệt. */
export async function removeModel(role: ModelRole): Promise<void> {
  const e = engines.get(role);
  if (e) {
    e.worker.terminate();
    engines.delete(role);
  }
  await deleteModelAllInfoInCache(MODELS[role].id);
  setStatus(role, { state: 'not-loaded', progress: 0, text: '', error: undefined });
}

export const allRoles = ROLES;
