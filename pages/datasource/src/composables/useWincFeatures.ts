/**
 * useWincFeatures —— Winc 控制台「功能面板」的按面板（panelId）功能 / 按钮开关
 *
 * <p>每个控制台（panel）定义自己可开关的功能与按钮清单（{@link WincFeatureDef}），
 * 用户在工作台顶栏「功能面板」里逐项开关；状态按「当前登录用户 + panelId」持久化：</p>
 * <pre>
 *   localStorage["u:&lt;userId&gt;:winc.features.&lt;panelId&gt;"] = { "btn-export": false, ... }
 * </pre>
 *
 * <p>用户 id 前缀来自 `@repo/utils` 的 {@link userScopedKey}：不同账号互不影响；
 * 退出登录时 `clearAllAuthData()` 会调用 `clearUserScopedStorage(uid)` 把该用户的全部 `u:&lt;uid&gt;:` 键删掉。</p>
 *
 * <p>未登记的 id 一律视为开启（{@link WincFeatureController.isOn} 返回 true），
 * 新增按钮忘记登记时不会凭空消失。</p>
 */
import { reactive } from "vue";
import { userScopedKey } from "@repo/utils";

/** 功能分组：panel=面板 / button=按钮 / feature=功能 */
export type WincFeatureGroup = "panel" | "button" | "feature";

/** 一条可开关的功能 / 按钮定义 */
export interface WincFeatureDef {
  /** 唯一 id（同一 panel 内），模板里用 wincF.isOn(id) 判断 */
  id: string;
  /** 显示名（功能面板里的行标题） */
  label: string;
  /** 补充说明（灰色小字） */
  hint?: string;
  /** 分组，缺省 feature */
  group?: WincFeatureGroup;
  /** 默认是否开启，缺省 true */
  defaultOn?: boolean;
}

/** useWincFeatures 返回的控制器：交给 DsWincWorkbench 的 feature-panel 属性渲染设置面板 */
export interface WincFeatureController {
  panelId: string;
  defs: WincFeatureDef[];
  /** 响应式状态表：id → 是否开启 */
  state: Record<string, boolean>;
  isOn: (id: string) => boolean;
  setOn: (id: string, on: boolean) => void;
  toggle: (id: string) => void;
  /** 恢复默认（按 defs.defaultOn） */
  reset: () => void;
}

/** 存储键前缀（最终键：u:<userId>:winc.features.<panelId>） */
const STORAGE_PREFIX = "winc.features.";

function storageKey(panelId: string): string {
  return userScopedKey(`${STORAGE_PREFIX}${panelId}`);
}

function readSaved(panelId: string): Record<string, boolean> {
  try {
    if (typeof window === "undefined" || !window.localStorage) return {};
    const raw = window.localStorage.getItem(storageKey(panelId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === "boolean") out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

export function useWincFeatures(panelId: string, defs: WincFeatureDef[]): WincFeatureController {
  const saved = readSaved(panelId);
  const state = reactive<Record<string, boolean>>({});
  for (const def of defs) {
    state[def.id] = typeof saved[def.id] === "boolean" ? saved[def.id] : def.defaultOn !== false;
  }

  function persist(): void {
    try {
      if (typeof window === "undefined" || !window.localStorage) return;
      const out: Record<string, boolean> = {};
      for (const def of defs) out[def.id] = !!state[def.id];
      window.localStorage.setItem(storageKey(panelId), JSON.stringify(out));
    } catch {
      /* 配额 / 隐私模式：不影响本次会话 */
    }
  }

  return {
    panelId,
    defs,
    state,
    isOn: (id: string) => (id in state ? !!state[id] : true),
    setOn: (id: string, on: boolean) => {
      if (!(id in state)) return;
      state[id] = !!on;
      persist();
    },
    toggle: (id: string) => {
      if (!(id in state)) return;
      state[id] = !state[id];
      persist();
    },
    reset: () => {
      for (const def of defs) state[def.id] = def.defaultOn !== false;
      persist();
    },
  };
}
