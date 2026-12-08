/**
 * message store（@repo/pinia）—— 站内消息全局状态
 *
 * 统一管理当前用户站内消息（列表 / 未读数 / 已读游标），
 * 通过 core 的 stationMessageAdapter（HTTP 接口）拉取与标记已读，
 * 不依赖 Socket；实时推送由 Socket 订阅回调写入 store。
 *
 * 用法：
 *   import { useMessageStore } from "@repo/pinia";
 *   const store = useMessageStore();
 *   await store.loadHistory();      // 拉取分页历史
 *   await store.refreshUnread();    // 刷新未读数
 *   await store.markAllRead();      // 全部已读
 *   store.push({ subject, content }); // 实时推送回调写入
 */
import { defineStore } from "pinia";
import { CACHE_PREFIX } from "@repo/config";
import type { StationMessage } from "@repo/core";

/** 消息列表最大保留条数（面板可「加载更多」持续追加上下文） */
const MAX_MESSAGES = 200;

const messageStore = defineStore("message", {
  persist: {
    key: CACHE_PREFIX + "message",
    // 只持久化「快照」，运行期状态不落盘。
    // initialized 若跟着落盘，刷新页面后 ReStationMessage 的 onMounted 会认为
    // 「已加载过」而直接跳过拉取，徽标与列表永远停在旧快照上；bootstrapped /
    // loading / 失败标记同理，必须每次会话重新求值。
    omit: ["loading", "error", "unreadError", "initialized", "bootstrapped", "page", "total", "hasMore", "lastLoadedAt"],
  },
  state: () => {
    return {
      /** 站内消息列表（时间倒序，最新在前） */
      messages: [] as StationMessage[],
      /** 未读数 */
      unread: 0,
      /** 服务端已读游标（lastReadId） */
      lastReadId: undefined as number | string | undefined,
      /** 是否加载中 */
      loading: false,
      /** 已成功拉取过历史（本次会话） */
      initialized: false,
      /** 本次会话已完成首载（含失败）：用于区分「加载中」与「确实没有消息」 */
      bootstrapped: false,
      /** 历史列表加载失败原因；null 表示正常 */
      error: null as string | null,
      /** 未读数拉取失败；null 表示正常 */
      unreadError: null as string | null,
      /** 已加载到第几页 */
      page: 1,
      /** 每页条数（随最近一次请求记录） */
      pageSize: 20,
      /** 服务端消息总数 */
      total: 0,
      /** 是否还有更早的消息可加载 */
      hasMore: false,
      /** 最近一次成功拉取列表的时间戳（用于「打开面板」时的过期判断，不持久化） */
      lastLoadedAt: 0,
    };
  },
  getters: {
    /** 最新一条消息 */
    latest(state): StationMessage | null {
      return state.messages[0] ?? null;
    },
  },
  actions: {
    /** 拉取历史消息（注入 adapter 后可用；返回本次是否真正发起了加载） */
    async loadHistory(page = 1, pageSize = 20): Promise<boolean> {
      const { getStationMessageAdapter } = await import("@repo/core");
      const adapter = getStationMessageAdapter();
      if (!adapter?.loadHistory) {
        this.bootstrapped = true;
        return false;
      }
      // 单飞：挂载首载、打开面板、轮询可能同时触发，重复请求会让「新消息」游标与合并结果互相打架
      if (this.loading) {
        return false;
      }
      this.loading = true;
      try {
        const result = await adapter.loadHistory({
          cursor: this.lastReadId,
          page,
          pageSize,
        });
        if (result.lastReadId !== undefined) {
          this.lastReadId = result.lastReadId;
        }
        if (result.list?.length) {
          const fetched = result.list;
          if (page <= 1) {
            // 首页刷新：服务端顺序为权威，直接以本页替换窗口。
            // 不能把本地更早的页拼在尾部再记 page=1，否则「第 2 页」会重复取到已展示的区间。
            this.messages = fetched.slice(0, MAX_MESSAGES);
          } else {
            const known = new Set(this.messages.map((m) => m.id));
            const older = fetched.filter((m) => !known.has(m.id));
            this.messages = [...this.messages, ...older].slice(0, MAX_MESSAGES);
          }
        } else if (page === 1 && result.total === 0) {
          // 服务端首页确认为空（total 明确为 0）：清掉本地缓存，避免撤回/删除后残留“幽灵消息”。
          // 请求失败时适配器直接抛错，不会走到这里，本地列表保持不动。
          this.messages = [];
        }
        // 注意：分页 total 是「消息总数」而非「未读数」，不能据此计算 unread；
        // 未读数统一由 refreshUnread() 调用 /unread-count 获取，避免竞态覆盖。
        this.initialized = true;
        this.error = null;
        this.page = page;
        this.pageSize = pageSize;
        if (typeof result.total === "number") {
          this.total = result.total;
        }
        this.hasMore = this.messages.length < this.total && this.messages.length < MAX_MESSAGES;
        this.lastLoadedAt = Date.now();
        return true;
      } catch (e) {
        // 失败不能伪装成「没有消息」：保留旧列表，只标记失败，由面板渲染失败态与重试
        this.error = (e as Error)?.message || "消息列表加载失败";
        return false;
      } finally {
        this.loading = false;
        this.bootstrapped = true;
      }
    },

    /** 加载下一页更早的消息（触底 / 「加载更多」） */
    async loadMore() {
      if (this.loading || !this.hasMore) {
        return;
      }
      const { getStationMessageAdapter } = await import("@repo/core");
      const adapter = getStationMessageAdapter();
      if (!adapter?.loadHistory) {
        return;
      }
      this.loading = true;
      try {
        const next = this.page + 1;
        const result = await adapter.loadHistory({
          cursor: this.lastReadId,
          page: next,
          pageSize: this.pageSize,
        });
        const known = new Set(this.messages.map((m) => m.id));
        // 更早的消息追加在列表尾部：不重排、不覆盖已有项，避免滚动位置跳动
        const older = (result.list ?? []).filter((m) => !known.has(m.id));
        this.messages = [...this.messages, ...older].slice(0, MAX_MESSAGES);
        this.page = next;
        if (typeof result.total === "number") {
          this.total = result.total;
        }
        this.hasMore = this.messages.length < this.total && this.messages.length < MAX_MESSAGES && (result.list?.length ?? 0) > 0;
        this.lastLoadedAt = Date.now();
        this.error = null;
      } catch (e) {
        this.error = (e as Error)?.message || "消息列表加载失败";
      } finally {
        this.loading = false;
      }
    },

    /** 刷新未读数（注入 adapter 后可用） */
    async refreshUnread() {
      const { getStationMessageAdapter } = await import("@repo/core");
      const adapter = getStationMessageAdapter();
      if (!adapter?.getUnreadCount) {
        return this.unread;
      }
      try {
        this.unread = await adapter.getUnreadCount();
        this.unreadError = null;
      } catch (e) {
        // 失败保留上一次的未读数，不清零（清零会让徽标凭空消失，比不准更误导）
        this.unreadError = (e as Error)?.message || "未读数获取失败";
      }
      return this.unread;
    },

    /** 标记已读（注入 adapter 后可用；lastId 为空表示全部已读） */
    async markAllRead(lastId?: number | string) {
      const { getStationMessageAdapter } = await import("@repo/core");
      const adapter = getStationMessageAdapter();
      if (!adapter?.markRead) {
        return;
      }
      const cursor = lastId ?? this.latest?.id ?? this.lastReadId;
      try {
        await adapter.markRead(cursor);
      } catch (e) {
        // 写失败不改本地状态：否则界面已读、服务端仍计未读，刷新后又变回未读
        this.error = (e as Error)?.message || "标记已读失败";
        return this.unread;
      }
      // 本地同步已读态：未传 lastId（全部已读）或按游标已读时，
      // 将 id <= lastId 的消息标记为已读，避免 UI 仍显示未读（后端字段为 readStatus）。
      this.messages = this.messages.map((m) => {
        const hit = cursor === undefined || cursor === null || (m.id !== undefined && m.id <= cursor);
        return hit ? { ...m, readStatus: 1, isRead: true } : m;
      });
      this.error = null;
      // 未读数以服务端回读为准：本地列表只保留 MAX_MESSAGES 条，
      // 用本地过滤计数在截断时必然偏小（未读 100 条、列表 50 条时算成 50）。
      if (cursor === undefined || cursor === null) {
        this.unread = 0;
      }
      await this.refreshUnread();
      return this.unread;
    },

    /** 实时推送回调写入一条新消息（最新在前，未读 +1） */
    push(message: StationMessage) {
      // 同一条消息可能被重复投递（重连补发 / 多端订阅）：按 id 去重，就地更新不重复计数
      const id = message.id;
      if (id !== undefined) {
        const index = this.messages.findIndex((m) => m.id === id);
        if (index >= 0) {
          this.messages.splice(index, 1, { ...this.messages[index], ...message });
          this.error = null;
          this.bootstrapped = true;
          return;
        }
      }
      this.messages.unshift(message);
      if (this.messages.length > MAX_MESSAGES) {
        this.messages.length = MAX_MESSAGES;
      }
      this.unread += 1;
      // 收到推送说明链路是通的：清掉失败标记，避免面板继续显示旧的失败态
      this.error = null;
      this.bootstrapped = true;
    },

    /** 重置状态 */
    $reset() {
      this.messages = [];
      this.unread = 0;
      this.lastReadId = undefined;
      this.loading = false;
      this.initialized = false;
      this.bootstrapped = false;
      this.error = null;
      this.unreadError = null;
      this.page = 1;
      this.pageSize = 20;
      this.total = 0;
      this.hasMore = false;
      this.lastLoadedAt = 0;
    },
  },
});

export default messageStore;
