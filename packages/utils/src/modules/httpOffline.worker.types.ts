/**
 * HTTP 离线 Worker 的消息协议（主线程 ↔ Worker 共用）。
 *
 * <p>Worker 独立持有 IndexedDB 连接与 wasm 加密实例：主线程只发「存什么/取什么」，
 * 不接触明文落盘逻辑。所有载荷在 Worker 内加密后才写库。</p>
 */
import type { HttpMetaConfig } from "../types";

/** 队列里一条请求的完整描述（Worker 加密前后的结构） */
export interface StoredRequestConfig {
  url: string;
  headers?: Record<string, string>;
  params?: unknown;
  data?: unknown;
  hc?: HttpMetaConfig;
  timeout?: number;
  responseType?: string;
}

/** 解密后的队列条目，交给主线程用 axios 重放 */
export interface DecryptedQueueItem {
  id: string;
  uid: string;
  method: string;
  label: string;
  createdAt: number;
  retries: number;
  config: StoredRequestConfig;
}

/** 主线程 → Worker 请求 */
export type OfflineWorkerRequest =
  | {
      id: number;
      op: "init";
      dbName: string;
      key: string;
      encrypt: boolean;
      wasmUrl: string;
      /** 队列上限；Worker 入队时自行按 createdAt 淘汰最旧 */
      maxQueueSize?: number;
      /**
       * 脚本缓存库名（与主线 `scriptLoader` 同库同名）；
       * 不传时回落 `${dbName}-scripts`，仅作旧调用方兼容。
       */
      scriptCacheDbName?: string;
    }
  | {
      id: number;
      op: "saveQuery";
      key: string;
      method: string;
      status: number;
      /** JSON 字符串（明文），Worker 负责加密 */
      payload: string;
      ttl: number;
    }
  | { id: number; op: "loadQuery"; key: string }
  | { id: number; op: "deleteQuery"; key: string }
  | { id: number; op: "countQueries" }
  | { id: number; op: "pruneQueries"; max: number }
  | {
      id: number;
      op: "enqueue";
      entry: {
        id: string;
        uid: string;
        method: string;
        label: string;
        createdAt: number;
        retries: number;
        /** 请求描述 JSON（明文），Worker 负责加密 */
        config: string;
      };
    }
  | { id: number; op: "listQueue"; uid: string }
  | { id: number; op: "updateRetry"; id_value: string; retries: number }
  | { id: number; op: "removeQueue"; id_value: string }
  | { id: number; op: "countQueue"; uid: string }
  | { id: number; op: "clearAll" };

/** Worker → 主线程响应 */
export type OfflineWorkerResponse =
  | { id: number; ok: true; result?: unknown }
  | { id: number; ok: false; error: string };
