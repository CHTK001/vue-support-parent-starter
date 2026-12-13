/**
 * 协同编辑/分享页的启动期预取。
 *
 * <p>「打开（全屏编辑）」用新标签页打开 {@code #/file-collabs/edit/:id}，新标签页要先启动
 * 整个应用壳（布局、菜单、主题、路由表）才会挂载编辑视图——接口请求因此被推迟到壳启动完成
 * 之后才发出。这里在壳入口按地址栏提前预取：</p>
 * <ul>
 *   <li>编辑 / 分享视图的 chunk（与壳启动并行下载编译）；</li>
 *   <li>文档详情 {@code GET /v2/file/collab/{id}}（含快照；5MB 文本时尤其明显）。</li>
 * </ul>
 * <p>视图挂载时用 {@link consumePrefetchedCollab} 取用同一份进行中的请求，命中即省掉一次
 * 串行往返；未命中（普通站内跳转、地址已变）走原来的正常请求，行为不变。预取失败只清表，
 * 失败原因仍由视图按原逻辑展示。</p>
 */

import { getFileCollab, getFileCollabHubState, type FileCollabInfo, type FileCollabHubState } from "../api/filestorageApi";

/** 编辑路由：{@code #/file-collabs/edit/:id} */
const EDIT_ROUTE = /^#?\/?(?:file-collabs\/)?edit\/([^/?#]+)/;
/** 分享路由：{@code #/file-collabs/share/:id} */
const SHARE_ROUTE = /^#?\/?(?:file-collabs\/)?share\/([^/?#]+)/;

/** 进行中的详情请求，键为文档标识 */
const pending = new Map<string, Promise<FileCollabInfo>>();

/** 进行中的 hub 态请求，键为文档标识（与详情并行，视图挂载时直接取用） */
const pendingHub = new Map<string, Promise<FileCollabHubState>>();

/**
 * 取用启动期预取的 hub 态请求（取用即出表，避免后续复用过期结果）。
 *
 * @param id 文档标识
 * @return 进行中的 hub 请求；没有预取时返回 null
 */
export function consumePrefetchedHubSeq(id: string): Promise<number> | null {
  const started = pendingHub.get(id);
  if (!started) {
    return null;
  }
  pendingHub.delete(id);
  return started
    .then((state) => state.snapshotSeq ?? 0)
    .catch(() => 0);
}

/**
 * 取用启动期预取的详情请求（取用即出表，避免后续复用过期结果）。
 *
 * @param id 文档标识
 * @return 进行中的详情请求；没有预取时返回 null
 */
export function consumePrefetchedCollab(id: string): Promise<FileCollabInfo> | null {
  const started = pending.get(id);
  if (!started) {
    return null;
  }
  pending.delete(id);
  return started;
}

/**
 * 按当前地址栏预取协同视图 chunk 与文档详情；非编辑/分享路由直接返回。
 */
export function bootCollabPrefetch(): void {
  const hash = window.location.hash || "";
  const isEdit = EDIT_ROUTE.test(hash);
  const matched = isEdit ? EDIT_ROUTE.exec(hash) : SHARE_ROUTE.exec(hash);
  if (!matched) {
    return;
  }
  let id = "";
  try {
    id = decodeURIComponent(matched[1]);
  } catch {
    return;
  }
  if (!id || pending.has(id)) {
    return;
  }
  // 只预取当前路由对应的视图 chunk（另一个视图等真正打开时再拉），
  // 详情请求与视图 chunk 同时发起，都在壳启动阶段完成。
  if (isEdit) {
    void import("../views/FileCollabEditView.vue");
  } else {
    void import("../views/FileCollabShareView.vue");
  }
  const started = getFileCollab(id);
  pending.set(id, started);
  started.catch(() => {
    if (pending.get(id) === started) {
      pending.delete(id);
    }
  });
  // hub 态与详情并行发起（office 编辑器 mount 时通常已就绪）；
  // text 文档有一次无用小请求，但与详情同为 RTT 并行，代价可接受
  const hubStarted = getFileCollabHubState(id);
  pendingHub.set(id, hubStarted);
  hubStarted.catch(() => {
    if (pendingHub.get(id) === hubStarted) {
      pendingHub.delete(id);
    }
  });
  // 详情一到就判断类型：office 文档立即并行预拉编辑器 chunk，
  // 与详情快照处理/视图挂载重叠，省去「等类型→再 import」的一跳。
  void started.then((detail) => {
    if (detail.type === "excel" || detail.type === "word") {
      void import("../components/collab/FileCollabEditor.vue");
    }
  }).catch(() => undefined);
}
