/**
 * 凭据中心的状态与动作（组合式）。
 *
 * <p>负责：两类列表拉取（含单类失败降级）、筛选（种类 / 状态 / 关键词）、排序、
 * 一次性明文生命周期、CRUD 与批量动作编排。</p>
 *
 * <p>关键口径：</p>
 * <ul>
 *   <li>{@code bootstrapped} 区分「还没拉过」与「确实为空」——首载前显示骨架，不闪假空态</li>
 *   <li>单类失败用 {@code partialErrors} 提示失败项，成功的另一类照常显示</li>
 *   <li>一次性明文只在创建 / 轮换后存在，{@code clearRevealed()} 是所有清空点的唯一入口</li>
 *   <li>排序统一走 {@code sortRows()}，入库顺序与界面顺序共用一套</li>
 * </ul>
 *
 * @author CH
 * @since 4.0.0.52
 */

import { computed, reactive, ref } from "vue";
import { message } from "@repo/core";

import {
  createAkSk,
  createAppKey,
  deleteAkSk,
  deleteAppKey,
  listAkSks,
  listAppKeys,
  resetAkSkCallCount,
  resetAppKeyCallCount,
  rotateAkSk,
  rotateAppKey,
  updateAkSk,
  updateAppKey,
  type CredentialKind,
  type CredentialPayload,
  type CredentialRow,
} from "../api/oauthApi";
import { badgeOf, stateOrder, summarize, type CredentialState } from "../utils/credential";

/** 种类筛选 */
export type KindFilter = "ALL" | CredentialKind;
/** 状态筛选（含「额度用尽」第五态） */
export type StatusFilter = "ALL" | CredentialState;
/** 排序方式 */
export type SortBy = "urgency" | "usage" | "name" | "created" | "expiry";

/** 一次性明文（只在创建 / 轮换后存在） */
export interface Revealed {
  id: string;
  secret: string;
  label: string;
}

export const KIND_TABS: Array<{ value: KindFilter; label: string }> = [
  { value: "ALL", label: "全部" },
  { value: "APPKEY", label: "AppKey" },
  { value: "AKSK", label: "AK/SK" },
];

export const STATUS_OPTIONS: Array<{ value: StatusFilter; label: string }> = [
  { value: "ALL", label: "全部" },
  { value: "ok", label: "有效" },
  { value: "soon", label: "即将到期" },
  { value: "expired", label: "已过期" },
  { value: "quota", label: "额度用尽" },
  { value: "off", label: "停用" },
];

export const SORT_OPTIONS: Array<{ value: SortBy; label: string }> = [
  { value: "urgency", label: "按紧迫度" },
  { value: "expiry", label: "按到期时间" },
  { value: "usage", label: "按用量" },
  { value: "name", label: "按名称" },
  { value: "created", label: "按创建时间" },
];

/** 错误文案（网络层失败没有 message，必须给可读回退） */
export function errorText(e: unknown, fallback: string): string {
  const msg = (e as { message?: string })?.message;
  return msg && msg !== "undefined" ? msg : fallback;
}

export function useCredentials() {
  const rows = ref<CredentialRow[]>([]);
  const loading = ref(false);
  const bootstrapped = ref(false);
  const loadedAt = ref<number | null>(null);
  const listError = ref("");
  const partialErrors = ref<Array<{ kind: CredentialKind; text: string }>>([]);

  const filter = reactive<{ kind: KindFilter; status: StatusFilter; keyword: string }>({
    kind: "ALL",
    status: "ALL",
    keyword: "",
  });
  const sortBy = ref<SortBy>("urgency");

  const revealed = ref<Revealed | null>(null);

  /** 统一排序：所有入口共用一套（入库顺序 = 界面顺序） */
  function sortRows(list: CredentialRow[], by: SortBy): CredentialRow[] {
    const copy = [...list];
    switch (by) {
      case "urgency":
        return copy.sort((a, b) => {
          const d = stateOrder(badgeOf(b).state) - stateOrder(badgeOf(a).state);
          return d !== 0 ? d : (a.name || "").localeCompare(b.name || "");
        });
      case "usage":
        return copy.sort((a, b) => badgeOf(b).quotaRatio - badgeOf(a).quotaRatio);
      case "expiry":
        // 到期时间升序：快到期 / 已过期在前；永不过期（null）排最后
        return copy.sort((a, b) => {
          const ea = a.expireAt ?? Number.MAX_SAFE_INTEGER;
          const eb = b.expireAt ?? Number.MAX_SAFE_INTEGER;
          return ea - eb;
        });
      case "name":
        return copy.sort((a, b) => (a.name || "").localeCompare(b.name || ""));
      case "created":
        return copy.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
      default:
        return copy;
    }
  }

  /** 合并两类结果，保持种类顺序无关（统一按 urgency 入库，展示再排序） */
  function setRows(next: CredentialRow[]): void {
    rows.value = sortRows(next, "urgency");
  }

  /**
   * 拉取两类凭据。
   *
   * @param options {@code silent=true} 表示实时刷新：不置 loading（不闪骨架/不转圈），
   *                失败也不覆盖已有数据与错误态，只静默保留
   */
  async function reload(options: { silent?: boolean } = {}): Promise<void> {
    const silent = options.silent === true;
    if (!silent) {
      loading.value = true;
      listError.value = "";
      partialErrors.value = [];
    }
    const [appKeyRes, akSkRes] = await Promise.allSettled([listAppKeys(filter.keyword || undefined), listAkSks(filter.keyword || undefined)]);

    const next: CredentialRow[] = [];
    const errors: Array<{ kind: CredentialKind; text: string }> = [];
    let okCount = 0;

    if (appKeyRes.status === "fulfilled") {
      next.push(...appKeyRes.value);
      okCount += 1;
    } else {
      errors.push({ kind: "APPKEY", text: errorText(appKeyRes.reason, "AppKey 列表加载失败") });
    }
    if (akSkRes.status === "fulfilled") {
      next.push(...akSkRes.value);
      okCount += 1;
    } else {
      errors.push({ kind: "AKSK", text: errorText(akSkRes.reason, "AK/SK 列表加载失败") });
    }

    partialErrors.value = errors;

    if (okCount === 0) {
      // 两类都失败：保留上次成功数据与时刻，明确提示，不伪造 0
      if (!silent) {
        listError.value = "凭据列表加载失败";
      }
    } else {
      setRows(next);
      loadedAt.value = Date.now();
      listError.value = "";
    }
    bootstrapped.value = true;
    if (!silent) {
      loading.value = false;
    }
  }

  /** 单类重试（部分失败时只重拉失败的那类） */
  async function retryFailed(): Promise<void> {
    const failedKinds = partialErrors.value.map((p) => p.kind);
    if (!failedKinds.length) return reload();
    loading.value = true;
    const rest = new Map<CredentialKind, CredentialRow[]>();
    for (const r of rows.value) {
      const arr = rest.get(r.kind) ?? [];
      arr.push(r);
      rest.set(r.kind, arr);
    }
    const errors: Array<{ kind: CredentialKind; text: string }> = [];
    for (const kind of failedKinds) {
      try {
        const list = kind === "APPKEY" ? await listAppKeys(filter.keyword || undefined) : await listAkSks(filter.keyword || undefined);
        rest.set(kind, list);
      } catch (e) {
        errors.push({ kind, text: errorText(e, `${kind === "APPKEY" ? "AppKey" : "AK/SK"} 列表加载失败`) });
      }
    }
    partialErrors.value = errors;
    setRows([...rest.values()].flat());
    loading.value = false;
  }

  /** 种类 + 状态 + 关键词三重筛选后的可见行（批量动作只作用于这些行） */
  const visibleRows = computed<CredentialRow[]>(() => {
    const kw = filter.keyword.trim().toLowerCase();
    const filtered = rows.value.filter((row) => {
      if (filter.kind !== "ALL" && row.kind !== filter.kind) return false;
      if (filter.status !== "ALL" && badgeOf(row).state !== filter.status) return false;
      if (kw) {
        const hay = `${row.name} ${row.appKey} ${row.remark ?? ""}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
    return sortRows(filtered, sortBy.value);
  });

  /** 数字带汇总（基于全量 rows，不受筛选影响） */
  const counts = computed(() => summarize(rows.value));

  /** 种类页签计数 */
  const kindCounts = computed(() => ({
    ALL: rows.value.length,
    APPKEY: rows.value.filter((r) => r.kind === "APPKEY").length,
    AKSK: rows.value.filter((r) => r.kind === "AKSK").length,
  }));

  /** 清除一次性明文（切换选中 / 关弹窗 / 筛选变化时调用，确保它不会复活） */
  function clearRevealed(): void {
    revealed.value = null;
  }

  async function create(kind: CredentialKind, payload: CredentialPayload): Promise<Revealed> {
    const created = kind === "APPKEY" ? await createAppKey(payload) : await createAkSk(payload);
    revealed.value = {
      id: created.row.id,
      secret: created.secret,
      label: kind === "APPKEY" ? "Secret" : "SK",
    };
    await reload();
    return revealed.value;
  }

  async function update(id: string, kind: CredentialKind, payload: CredentialPayload): Promise<void> {
    if (kind === "APPKEY") await updateAppKey(id, payload);
    else await updateAkSk(id, payload);
    await reload();
  }

  /** 启用/停用：与编辑同构（PUT update 带 status，其余字段原样回传）。 */
  async function toggleStatus(row: CredentialRow): Promise<void> {
    await update(row.id, row.kind, { ...payloadOf(row), status: row.status === 1 ? 0 : 1 });
  }

  async function rotate(row: CredentialRow): Promise<Revealed> {
    const rotated = row.kind === "APPKEY" ? await rotateAppKey(row.id) : await rotateAkSk(row.id);
    revealed.value = {
      id: rotated.row.id,
      secret: rotated.secret,
      label: row.kind === "APPKEY" ? "Secret" : "SK",
    };
    await reload();
    return revealed.value;
  }

  async function remove(row: CredentialRow): Promise<void> {
    if (row.kind === "APPKEY") await deleteAppKey(row.id);
    else await deleteAkSk(row.id);
    if (revealed.value?.id === row.id) revealed.value = null;
    await reload();
  }

  async function resetCallCount(row: CredentialRow): Promise<void> {
    if (row.kind === "APPKEY") await resetAppKeyCallCount(row.id);
    else await resetAkSkCallCount(row.id);
    await reload();
  }

  /**
   * 批量动作：只作用于当前可见行（筛选后的、被勾选的那些）。
   *
   * <p>逐条执行并汇总「成功 N / 失败 M + 前两条原因」，不因单条失败中断整批。</p>
   */
  async function runBatch(
    targets: CredentialRow[],
    action: "disable" | "reset" | "delete",
    each: (row: CredentialRow) => Promise<void>,
  ): Promise<{ ok: number; failed: Array<{ name: string; reason: string }> }> {
    let ok = 0;
    const failed: Array<{ name: string; reason: string }> = [];
    for (const row of targets) {
      try {
        if (action === "reset") await resetCallCount(row);
        else if (action === "disable") await update(row.id, row.kind, { ...payloadOf(row), status: 0 });
        await each(row);
        ok += 1;
      } catch (e) {
        failed.push({ name: row.name || row.appKey, reason: errorText(e, "操作失败") });
      }
    }
    if (failed.length) {
      const brief = failed.slice(0, 2).map((f) => `${f.name}：${f.reason}`).join("；");
      message.error(`成功 ${ok} 条，失败 ${failed.length} 条。${brief}`);
    } else {
      message.success(`已处理 ${ok} 条`);
    }
    await reload();
    return { ok, failed };
  }

  return {
    rows,
    visibleRows,
    counts,
    kindCounts,
    loading,
    bootstrapped,
    loadedAt,
    listError,
    partialErrors,
    filter,
    sortBy,
    revealed,
    reload,
    retryFailed,
    clearRevealed,
    create,
    update,
    rotate,
    remove,
    resetCallCount,
    toggleStatus,
    runBatch,
    sortRows,
  };
}

/** 由现有行构造更新载荷（批量停用等场景：只改一个字段，其余原样回传） */
export function payloadOf(row: CredentialRow): CredentialPayload {
  const base: CredentialPayload = {
    name: row.name,
    status: row.status,
    expireAt: row.expireAt,
    ipWhitelist: row.ipWhitelist,
    remark: row.remark,
    callLimit: row.callLimit,
  };
  if (row.kind === "APPKEY") {
    base.scope = row.scope;
    base.grantTypes = row.grantTypes;
    base.redirectUris = row.redirectUris;
    base.purpose = row.purpose;
    base.baseUrl = row.baseUrl;
  } else {
    base.scopes = row.scopes;
  }
  return base;
}
