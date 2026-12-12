/**
 * HTTP 离线 Worker
 *
 * <p>独立线程持有 Dexie/IndexedDB 连接，并在这里加载同一份 wasm 加密模块，
 * 完成「加密 → 落库」「读库 → 解密」。主线程只发明文条目/取解密结果，不接触
 * IndexedDB，也不额外实现一套 JS 加密。</p>
 */
import {
  HttpOfflineStorage,
  type CachedQuery,
  type QueuedRequest,
} from "./httpOfflineStorage";
import { createScriptCacheStore, getScriptCode } from "./scriptCacheCore";
import type {
  DecryptedQueueItem,
  OfflineWorkerRequest,
  OfflineWorkerResponse,
  StoredRequestConfig,
} from "./httpOffline.worker.types";

/* eslint-disable @typescript-eslint/no-explicit-any */

type WorkerCrypto = {
  aesEcbEncrypt(data: Uint8Array, key: Uint8Array): Uint8Array;
  aesEcbDecrypt(data: Uint8Array, key: Uint8Array): Uint8Array;
  default?: (input?: { module_or_path: string }) => Promise<unknown>;
  initSync?: (bytes: ArrayBuffer) => unknown;
};

type MinimalWorkerScope = {
  addEventListener(
    type: "message",
    listener: (event: MessageEvent<OfflineWorkerRequest>) => void,
  ): void;
  postMessage(value: OfflineWorkerResponse): void;
};

const scope = self as unknown as MinimalWorkerScope;

let storage: HttpOfflineStorage | null = null;
let scriptStore: ReturnType<typeof createScriptCacheStore> = null;
let crypto: WorkerCrypto | null = null;
let cryptoKey = "";
let encryptEnabled = false;
let maxQueueSize = 100;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** 加载 wasm 加密模块（优先 IndexedDB 脚本缓存，未命中才 fetch；Blob URL 避开打包器静态分析） */
async function loadWorkerCrypto(wasmUrl: string): Promise<WorkerCrypto> {
  const moduleUrl = wasmUrl.replace(/\.js$/, "_bg.wasm");
  const code = await getScriptCode(
    wasmUrl,
    { allowStale: true, allowCrossOrigin: true, timeout: 15000 },
    scriptStore,
  );
  const blobUrl = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
  let mod: WorkerCrypto;
  try {
    mod = (await import(/* @vite-ignore */ blobUrl)) as WorkerCrypto;
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
  if (typeof mod.default === "function") {
    // Blob URL 下 import.meta.url 不可用，显式给出 wasm 二进制地址
    await (mod.default as (input?: { module_or_path: string }) => Promise<unknown>)({
      module_or_path: moduleUrl,
    });
  } else if (typeof mod.initSync === "function") {
    const wasmResponse = await fetch(moduleUrl);
    if (!wasmResponse.ok) throw new Error(`加载 wasm 二进制失败：HTTP ${wasmResponse.status}`);
    mod.initSync(await wasmResponse.arrayBuffer());
  } else {
    throw new Error("wasm 模块缺少 init 入口");
  }
  return mod;
}

function seal(plain: string): string {
  if (!encryptEnabled) return plain;
  if (!crypto) throw new Error("wasm 加密模块未加载");
  const cipher = crypto.aesEcbEncrypt(
    new TextEncoder().encode(plain),
    new TextEncoder().encode(cryptoKey),
  );
  return bytesToBase64(cipher);
}

function unseal(cipherText: string): string | null {
  if (!encryptEnabled) return cipherText;
  if (!crypto) return null;
  try {
    const plain = crypto.aesEcbDecrypt(
      base64ToBytes(cipherText),
      new TextEncoder().encode(cryptoKey),
    );
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}

function requireStorage(): HttpOfflineStorage {
  if (!storage) throw new Error("离线存储尚未初始化");
  return storage;
}

const handlers: Record<string, (request: OfflineWorkerRequest) => Promise<unknown> | unknown> = {
  init: async (request) => {
    if (request.op !== "init") return false;
    storage = new HttpOfflineStorage(request.dbName);
    scriptStore = createScriptCacheStore(request.scriptCacheDbName ?? `${request.dbName}-scripts`);
    encryptEnabled = request.encrypt === true;
    cryptoKey = request.key ?? "";
    maxQueueSize = Math.max(1, request.maxQueueSize ?? 100);
    crypto = null;
    if (encryptEnabled) {
      if (!request.wasmUrl) throw new Error("缺少 wasm 脚本地址");
      crypto = await loadWorkerCrypto(request.wasmUrl);
    }
    return true;
  },

  saveQuery: async (request) => {
    if (request.op !== "saveQuery") return false;
    const entry: CachedQuery = {
      id: request.key,
      method: request.method,
      status: request.status,
      savedAt: Date.now(),
      ttl: request.ttl,
    };
    if (encryptEnabled) entry.cipher = seal(request.payload);
    else entry.payload = JSON.parse(request.payload) as unknown;
    await requireStorage().cachePut(entry);
    return true;
  },

  loadQuery: async (request) => {
    if (request.op !== "loadQuery") return null;
    const entry = await requireStorage().cacheGet(request.key);
    if (!entry) return null;
    if (entry.ttl > 0 && Date.now() - entry.savedAt > entry.ttl) {
      await requireStorage().cacheRemove(request.key);
      return null;
    }
    if (entry.cipher) {
      const plain = unseal(entry.cipher);
      if (!plain) {
        await requireStorage().cacheRemove(request.key);
        return null;
      }
      try {
        return { status: entry.status, payload: JSON.parse(plain) as unknown };
      } catch {
        await requireStorage().cacheRemove(request.key);
        return null;
      }
    }
    if (encryptEnabled) {
      // 加密开启却读到明文历史条目：不可信，清掉
      await requireStorage().cacheRemove(request.key);
      return null;
    }
    return { status: entry.status, payload: entry.payload };
  },

  deleteQuery: async (request) => {
    if (request.op !== "deleteQuery") return true;
    await requireStorage().cacheRemove(request.key);
    return true;
  },

  countQueries: async () => requireStorage().cacheCount(),

  pruneQueries: async (request) => {
    if (request.op !== "pruneQueries") return 0;
    return requireStorage().cachePrune(request.max);
  },

  enqueue: async (request) => {
    if (request.op !== "enqueue") return false;
    const input = request.entry;
    const entry: QueuedRequest = {
      id: input.id,
      uid: input.uid,
      method: input.method,
      label: input.label,
      createdAt: input.createdAt,
      retries: input.retries,
    };
    if (encryptEnabled) {
      entry.secret = seal(input.config);
    } else {
      const config = JSON.parse(input.config) as StoredRequestConfig;
      entry.url = config.url;
      entry.headers = config.headers;
      entry.params = config.params;
      entry.data = config.data;
      entry.hc = config.hc;
      entry.timeout = config.timeout;
      entry.responseType = config.responseType;
    }
    await requireStorage().queuePut(entry);
    await requireStorage().queueTrim(maxQueueSize);
    return true;
  },

  listQueue: async (request) => {
    if (request.op !== "listQueue") return { items: [], broken: [] };
    const rows = await requireStorage().queueAll();
    rows.sort((a, b) => a.createdAt - b.createdAt);
    const items: DecryptedQueueItem[] = [];
    const broken: string[] = [];
    for (const row of rows) {
      if (row.uid && row.uid !== request.uid) continue;
      let config: StoredRequestConfig | null = null;
      if (row.secret) {
        const plain = unseal(row.secret);
        if (plain) {
          try {
            config = JSON.parse(plain) as StoredRequestConfig;
          } catch {
            config = null;
          }
        }
      } else if (!encryptEnabled) {
        config = {
          url: row.url ?? "",
          headers: row.headers,
          params: row.params,
          data: row.data,
          hc: row.hc,
          timeout: row.timeout,
          responseType: row.responseType,
        };
      }
      if (!config) {
        broken.push(row.id);
        continue;
      }
      items.push({
        id: row.id,
        uid: row.uid,
        method: row.method,
        label: row.label ?? row.url ?? "",
        createdAt: row.createdAt,
        retries: row.retries,
        config,
      });
    }
    return { items, broken };
  },

  updateRetry: async (request) => {
    if (request.op !== "updateRetry") return true;
    await requireStorage().queueUpdateRetry(request.id_value, request.retries);
    return true;
  },

  removeQueue: async (request) => {
    if (request.op !== "removeQueue") return true;
    await requireStorage().queueRemove(request.id_value);
    return true;
  },

  countQueue: async (request) => {
    if (request.op !== "countQueue") return 0;
    const rows = await requireStorage().queueAll();
    return rows.filter((row) => !row.uid || row.uid === request.uid).length;
  },

  clearAll: async () => {
    await requireStorage().clearAll();
    return true;
  },
};

scope.addEventListener("message", (event) => {
  const request = event.data;
  const respond = (response: OfflineWorkerResponse): void => scope.postMessage(response);
  if (!request || typeof request.id !== "number" || typeof request.op !== "string") return;
  const handler = handlers[request.op];
  if (!handler) {
    respond({ id: request.id, ok: false, error: `未知离线存储操作：${request.op}` });
    return;
  }
  Promise.resolve()
    .then(() => handler(request))
    .then((result) => respond({ id: request.id, ok: true, result }))
    .catch((error: unknown) => {
      respond({
        id: request.id,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
    });
});
