/**
 * 协同房间的 Vue 绑定：连接状态、在线成员与本地活动。
 *
 * <p>工作台用它展示「谁在线 / 谁在编辑哪份文件」，编辑器用它声明自己正在编辑哪份文档。
 * 房间的创建与销毁交给 {@code utils/collabRoom.ts} 的引用计数，组件只管挂载/卸载。</p>
 *
 * @author Buffy
 * @since 2026/12/18（Yjs 协同改造）
 */

import { onBeforeUnmount, onMounted, ref, shallowRef, watch, type Ref } from "vue";
import {
  SPACE_ROOM,
  acquireRoom,
  collabColor,
  readPeers,
  type CollabConnState,
  type CollabPeer,
  type CollabRoomHandle,
} from "../utils/collabRoom";
import { collabCurrentUserId, collabCurrentUserName } from "../api/filestorageApi";

/** 本地活动（写进 awareness，供其它成员读取） */
export interface CollabActivity {
  /** 正在查看 / 编辑的文档号 */
  docId?: string;
  /** 活动类型 */
  mode?: "editing" | "viewing";
}

/** 组合式函数返回值 */
export interface UseCollabRoomResult {
  /** 连接状态 */
  status: Ref<CollabConnState>;
  /** 是否已完成首次同步（拿到服务端状态） */
  synced: Ref<boolean>;
  /** 在线成员（不含自己） */
  peers: Ref<CollabPeer[]>;
  /** 房间句柄（内容读写用；未挂载时为 null） */
  room: Ref<CollabRoomHandle | null>;
  /** 更新本地活动（切换文档时调用） */
  setActivity(activity: CollabActivity): void;
}

/**
 * 加入一个协同房间。
 *
 * @param roomName 房间名（默认共享空间）
 * @param activity 本地活动（可选，随 awareness 广播）
 * @returns 响应式的连接状态 / 在线成员 / 房间句柄
 */
export function useCollabRoom(
  roomName: string = SPACE_ROOM,
  activity?: CollabActivity,
): UseCollabRoomResult {
  const status = ref<CollabConnState>("connecting");
  const synced = ref(false);
  const peers = ref<CollabPeer[]>([]);
  const room = shallowRef<CollabRoomHandle | null>(null);

  let offStatus: (() => void) | null = null;
  let offSync: (() => void) | null = null;
  let offAwareness: (() => void) | null = null;

  /** 把 awareness 的当前状态映射成成员列表 */
  const refreshPeers = (): void => {
    const handle = room.value;
    if (!handle) return;
    peers.value = readPeers(handle.provider);
  };

  /** 写本地活动字段（空值表示离开文档） */
  const applyActivity = (next: CollabActivity): void => {
    const handle = room.value;
    if (!handle) return;
    handle.provider.awareness.setLocalStateField("user", {
      id: handle.self.id,
      name: handle.self.name,
      color: handle.self.color,
      docId: next.docId,
      mode: next.mode,
    });
  };

  onMounted(() => {
    const id = collabCurrentUserId();
    const handle = acquireRoom(roomName, {
      id,
      name: collabCurrentUserName(),
      color: collabColor(id),
    });
    room.value = handle;
    if (activity) applyActivity(activity);
    status.value = handle.provider.wsconnected ? "connected" : "connecting";
    // lib0 的 Observable#on 返回 void，必须自己保留 handler 引用再 off
    const onStatus = (event: { status: CollabConnState }): void => {
      status.value = event.status;
    };
    const onSynced = (isSynced: boolean): void => {
      synced.value = isSynced;
    };
    handle.provider.on("status", onStatus);
    handle.provider.on("synced", onSynced);
    handle.provider.awareness.on("change", refreshPeers);
    offStatus = () => handle.provider.off("status", onStatus);
    offSync = () => handle.provider.off("synced", onSynced);
    offAwareness = () => handle.provider.awareness.off("change", refreshPeers);
    refreshPeers();
  });

  if (activity) {
    watch(
      () => [activity.docId, activity.mode] as const,
      ([docId, mode]) => applyActivity({ docId, mode }),
    );
  }

  onBeforeUnmount(() => {
    offStatus?.();
    offSync?.();
    offAwareness?.();
    offStatus = offSync = offAwareness = null;
    peers.value = [];
    const handle = room.value;
    room.value = null;
    handle?.destroy();
  });

  return {
    status,
    synced,
    peers,
    room,
    setActivity: applyActivity,
  };
}
