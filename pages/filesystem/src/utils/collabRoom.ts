/**
 * 共享文件的 Yjs 协同房间。
 *
 * <p>共享文件（原「协同管理」）的实时能力全部交给 Yjs：
 * <ul>
 *   <li>文件清单：共享空间房间里的 {@code Y.Map("docs")}（只放公开文档，私有文档不上屏到
 *       共享房间，避免把别人的私有文件标题泄漏给未授权用户）；</li>
 *   <li>文本内容：每份文本文档一个房间，内容在 {@code Y.Text("content")}；</li>
 *   <li>在线成员 / 正在编辑谁：房间的 Awareness。</li>
 * </ul>
 *
 * <p><b>同步通道就是 y-websocket</b>：{@link WebsocketProvider} 直连 y-websocket 服务端，
 * 不再自研 SSE + POST 中继（原 {@code collabHubTransport.ts} 已删除）。服务地址取
 * {@code VITE_YJS_URL}，未配置时按 {@code ws(s)://<当前主机>:<VITE_YJS_PORT|19098>} 推导，
 * 服务端脚本见 {@code ops/yjs-server.ps1}。19098 已按用户 2026-12-19 批准加入
 * {@code ops/port-watchdog.ps1} / {@code ops/java-reaper.ps1} 的允许端口白名单；常驻启动用
 * {@code pwsh -NoProfile -File ops/yjs-server.ps1 -Detached}（WMI 脱离会话）。
 *
 * <p><b>房间生命周期按引用计数</b>：工作台与编辑器可能同时打开同一个房间，
 * 谁先进谁建、最后一个走才销毁，避免同一房间开出两条 provider。
 *
 * @author Buffy
 * @since 2026/12/18（Yjs 协同改造）
 */

import * as Y from "yjs";
import { WebsocketProvider } from "y-websocket";

/** 连接状态（与 WebsocketProvider 的 status 事件同值域） */
export type CollabConnState = "connecting" | "connected" | "disconnected";

/** 本地参与者（写进 awareness 的 user 字段） */
export interface CollabUser {
  /** 平台用户标识（sysUserId） */
  id: string;
  /** 展示名 */
  name: string;
  /** 光标 / 头像颜色 */
  color: string;
}

/** 房间内的一位在线成员（从 awareness 读出） */
export interface CollabPeer extends CollabUser {
  /** Yjs 客户端号（同一用户多标签页会各占一个） */
  clientId: number;
  /** 正在查看 / 编辑的文档号（只在共享空间房间里有值） */
  docId?: string;
  /** 活动类型：editing = 正在编辑，viewing = 打开查看 */
  mode?: "editing" | "viewing";
}

/** 房间句柄 */
export interface CollabRoomHandle {
  /** 房间名 */
  readonly name: string;
  /** 协同文档 */
  readonly doc: Y.Doc;
  /** y-websocket 连接 */
  readonly provider: WebsocketProvider;
  /** 本地参与者 */
  readonly self: CollabUser;
  /** 释放一次引用（归零时销毁房间） */
  destroy(): void;
}

/** 参与者颜色池（与旧协同 hub 的取值保持一致，便于用户辨认） */
const PEER_COLORS = [
  "#1a73e8", "#e8710a", "#188038", "#d93025", "#9334e6",
  "#c5221f", "#007b83", "#b06000", "#3f51b5", "#e52592",
];

/**
 * 按用户标识取一个稳定颜色（同一账号各端一致）。
 *
 * @param id 用户标识
 * @returns 十六进制颜色
 */
export function collabColor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }
  return PEER_COLORS[hash % PEER_COLORS.length];
}

/** 共享空间房间名：文件清单与页面级在线成员都在这里 */
export const SPACE_ROOM = "koi-shared-files";

/**
 * 文本协同文档的房间名。
 *
 * @param collabId 协同文档号
 * @returns 房间名
 */
export function docRoomName(collabId: string): string {
  return `koi-shared-doc-${collabId}`;
}

/**
 * y-websocket 服务地址。
 *
 * <p>默认同主机 19098（本机 y-websocket 服务）；部署到别的机器时用
 * {@code VITE_YJS_URL=ws://host:port} 覆盖，https 页面自动用 wss。</p>
 *
 * @returns WebSocket 基地址（不含房间名）
 */
export function yjsServerUrl(): string {
  const env = (import.meta as ImportMeta & { env?: Record<string, string> }).env ?? {};
  const configured = (env.VITE_YJS_URL ?? "").trim();
  if (configured) return configured;
  if (typeof window === "undefined") return "ws://127.0.0.1:19098";
  const proto = window.location.protocol === "https:" ? "wss" : "ws";
  const host = window.location.hostname || "127.0.0.1";
  const port = (env.VITE_YJS_PORT ?? "").trim() || "19098";
  return `${proto}://${host}:${port}`;
}

/** 已打开的房间（房间名 → 句柄 + 引用数） */
const rooms = new Map<string, { handle: CollabRoomHandle; refs: number }>();

/**
 * 打开（或复用）一个协同房间。
 *
 * @param name 房间名
 * @param user 本地参与者
 * @returns 房间句柄（用完必须调用 {@link CollabRoomHandle.destroy}）
 */
export function acquireRoom(name: string, user: CollabUser): CollabRoomHandle {
  const existing = rooms.get(name);
  if (existing) {
    existing.refs += 1;
    return existing.handle;
  }
  const doc = new Y.Doc();
  const provider = new WebsocketProvider(yjsServerUrl(), name, doc, { connect: true });
  provider.awareness.setLocalStateField("user", {
    id: user.id,
    name: user.name,
    color: user.color,
  });
  const handle: CollabRoomHandle = {
    name,
    doc,
    provider,
    self: user,
    destroy() {
      const entry = rooms.get(name);
      if (!entry || entry.handle !== handle) return;
      entry.refs -= 1;
      if (entry.refs > 0) return;
      rooms.delete(name);
      try {
        provider.awareness.setLocalState(null);
      } catch {
        // 连接已断时设置本地状态可能抛错，忽略即可
      }
      provider.destroy();
      doc.destroy();
    },
  };
  rooms.set(name, { handle, refs: 1 });
  return handle;
}

/**
 * 读房间里的在线成员（不含自己）。
 *
 * @param provider 房间连接
 * @returns 在线成员列表（按加入先后）
 */
export function readPeers(provider: WebsocketProvider): CollabPeer[] {
  const self = provider.awareness.clientID;
  const peers: CollabPeer[] = [];
  provider.awareness.getStates().forEach((state, clientId) => {
    if (clientId === self) return;
    const user = (state as { user?: Partial<CollabPeer> } | null)?.user;
    if (!user || !user.id) return;
    peers.push({
      clientId,
      id: String(user.id),
      name: String(user.name ?? `用户 ${user.id}`),
      color: String(user.color ?? collabColor(String(user.id))),
      docId: user.docId ? String(user.docId) : undefined,
      mode: user.mode === "editing" ? "editing" : user.mode === "viewing" ? "viewing" : undefined,
    });
  });
  return peers;
}

/**
 * 共享空间里的文件清单（公开文档）。
 *
 * @param doc 房间文档
 * @returns 文件清单 Y.Map
 */
export function spaceDocsMap<T = Record<string, unknown>>(doc: Y.Doc): Y.Map<T> {
  return doc.getMap<T>("docs");
}
