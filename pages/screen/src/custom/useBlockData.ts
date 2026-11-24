/**
 * 区块数据装配：按区块数据源配置拉取真实数据并按 intervalSec 轮询。
 *
 * <p>kind=sql 走后端受限只读查询；kind=url 由前端直取。拉取失败把错误透出给
 * 区块显示（不做任何兜底数据）；source 未配置完整时保持空数据 + 空错误。</p>
 *
 * @author CH
 * @since 4.0.0.53
 */
import { onUnmounted, ref, shallowRef, watch } from "vue";
import type { Ref } from "vue";
import { fetchBlockUrl, queryBlockSql } from "./api";
import { extractRecords } from "./blockData";
import type { BlockRecord } from "./blockData";
import type { BigscreenBlock } from "./types";

/** 区块数据装配结果 */
export interface BlockDataState {
  /** 规整后的记录数组（SQL 列表 / 接口数组 / 信封内数组） */
  records: Ref<BlockRecord[]>;
  /** 原始载荷（kpi / gauge 的单值场景直接按路径取） */
  raw: Ref<unknown>;
  error: Ref<string>;
  loading: Ref<boolean>;
  refresh: () => Promise<void>;
}

/**
 * @param getBlock 取当前区块（响应式；区块被删除后返回 undefined）
 */
export function useBlockData(getBlock: () => BigscreenBlock | undefined): BlockDataState {
  const records = ref<BlockRecord[]>([]);
  const raw = shallowRef<unknown>(null);
  const error = ref("");
  const loading = ref(false);
  let timer: number | null = null;

  async function refresh(): Promise<void> {
    const source = getBlock()?.source;
    if (!source) {
      records.value = [];
      raw.value = null;
      error.value = "";
      return;
    }
    loading.value = true;
    error.value = "";
    try {
      let payload: unknown;
      if (source.kind === "sql") {
        if (!source.datasourceId || !source.sql?.trim()) {
          throw new Error("数据源或查询语句未配置完整");
        }
        payload = await queryBlockSql(source.datasourceId, source.sql);
      } else {
        if (!source.url?.trim()) {
          throw new Error("请求地址未配置");
        }
        payload = await fetchBlockUrl(source);
      }
      raw.value = payload;
      records.value = extractRecords(payload);
    } catch (cause) {
      raw.value = null;
      records.value = [];
      error.value = cause instanceof Error ? cause.message : String(cause);
    } finally {
      loading.value = false;
    }
  }

  function schedule(): void {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
    const intervalSec = getBlock()?.source?.intervalSec ?? 0;
    if (intervalSec > 0) {
      timer = window.setInterval(() => void refresh(), intervalSec * 1000);
    }
  }

  // source（含 intervalSec）变化才重新拉取并重排轮询；options 变化不触发请求
  watch(
    () => JSON.stringify(getBlock()?.source ?? null),
    () => {
      void refresh();
      schedule();
    },
    { immediate: true },
  );

  onUnmounted(() => {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  });

  return { records, raw, error, loading, refresh };
}
