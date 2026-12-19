<script setup lang="ts">
/**
 * Nginx 网关资源面板 —— 参考 nginx-ui 新增的「上游负载均衡 / 四层代理 / SSL 证书」视图。
 *
 * <p>纯前端推导：读取 `/config/files` → 并发解析每个文件的 `/config/tree` → 用
 * {@link buildGatewayModel} 汇总 upstream、stream server 与 ssl_certificate；同时用
 * `/sites` 关联「哪些站点在用这个 upstream」并标出 HTTPS 缺证书等只读体检提示。</p>
 *
 * <p>只读展示，不新增后端接口、不改配置；每条资源都带「在配置中打开」入口，
 * 由宿主跳到配置页签并定位到对应文件。</p>
 *
 * @author CH
 * @since 4.0.0.44
 */
import { computed, onMounted, ref, watch } from "vue";
import { message } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import ReEmpty from "@repo/ui/re-empty";
import ReErrorState from "@repo/ui/re-error-state";
import ReIcon from "@repo/ui/re-icon";
import ReSkeleton from "@repo/ui/re-skeleton";
import ReTag from "@repo/ui/re-tag";
import {
  fetchNginxConfigFiles,
  fetchNginxConfigTree,
  fetchNginxSites,
  type NginxSite,
} from "../../../api/nginx/api";
import { copyToClipboard } from "../../../utils/clipboard";
import {
  buildGatewayModel,
  type CertificateView,
  type GatewayModel,
  type GatewayTreeSource,
  type StreamServerView,
  type UpstreamView,
} from "./ngxGatewayModel";

defineOptions({ name: "NginxGatewayPanel" });

const props = defineProps<{
  /** 数据源 ID */
  datasourceId?: number;
}>();

const emit = defineEmits<{
  /** 请求跳到配置页签并定位到该配置文件 / 节点 */
  (e: "edit", payload: { file: string; nodePath?: string }): void;
}>();

/** 一次最多解析的配置文件数（避免极端目录把并发拖满；超出部分在页面提示） */
const MAX_FILES = 80;

const loading = ref(false);
const loaded = ref(false);
const error = ref("");
const scannedFiles = ref(0);
const skippedFiles = ref(0);
const model = ref<GatewayModel>({ upstreams: [], streams: [], certificates: [], issues: [] });

const upstreams = computed<UpstreamView[]>(() => model.value.upstreams);
const streams = computed<StreamServerView[]>(() => model.value.streams);
const certificates = computed<CertificateView[]>(() => model.value.certificates);
const issues = computed(() => model.value.issues);

const emptyText = computed(() =>
  scannedFiles.value === 0
    ? "没有扫描到 Nginx 配置文件，或当前数据源还没有可读的配置目录。"
    : "配置里没有 upstream / stream / ssl_certificate 声明。在「配置」页签里添加后，这里会自动汇总。",
);

/** 并发受限的 map（默认 4 路，避免一次向远端/SSH 打几十个解析请求） */
async function mapLimit<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await worker(items[index]);
    }
  });
  await Promise.all(runners);
  return results;
}

async function load(): Promise<void> {
  loading.value = true;
  error.value = "";
  try {
    const files = (await fetchNginxConfigFiles(props.datasourceId)) || [];
    const picked = files.slice(0, MAX_FILES);
    scannedFiles.value = picked.length;
    skippedFiles.value = Math.max(0, files.length - picked.length);
    if (!picked.length) {
      model.value = { upstreams: [], streams: [], certificates: [], issues: [] };
      return;
    }
    const [trees, sites] = await Promise.all([
      mapLimit(picked, 4, async (file): Promise<GatewayTreeSource> => {
        try {
          const parsed = await fetchNginxConfigTree(props.datasourceId, file.path);
          return { file: file.path, tree: parsed?.root ?? null };
        } catch {
          // 单文件解析失败不拖垮整页：忽略这一份，其余文件照常汇总
          return { file: file.path, tree: null };
        }
      }),
      fetchNginxSites(props.datasourceId).catch<NginxSite[]>(() => []),
    ]);
    model.value = buildGatewayModel(trees, sites || []);
    loaded.value = true;
  } catch (e) {
    error.value = (e as Error)?.message || String(e);
  } finally {
    loading.value = false;
  }
}

function shortFile(path: string): string {
  const parts = (path || "").replace(/\\/g, "/").split("/").filter(Boolean);
  return parts.slice(-2).join("/") || path;
}

async function copy(text: string, label = "已复制"): Promise<void> {
  const ok = await copyToClipboard(text);
  if (ok) message.success(label);
  else message.warning("复制失败，请手动选择文本复制");
}

function openInConfig(file: string, nodePath?: string): void {
  emit("edit", { file, nodePath });
}

function serverSummary(item: UpstreamView): string {
  const up = item.servers.filter((server) => !server.down).length;
  return `${up}/${item.servers.length} 节点可用`;
}

watch(
  () => props.datasourceId,
  () => {
    loaded.value = false;
    void load();
  },
);

onMounted(() => {
  void load();
});

defineExpose({ reload: load });
</script>

<template>
  <div class="ngu" data-testid="ngu-panel">
    <div class="ngu-bar">
      <div class="ngu-bar__lead">
        <ReIcon name="Share" :size="15" class="ngu-bar__icon" />
        <span class="ngu-bar__title">上游与证书</span>
        <span class="ngu-bar__sub">负载均衡上游 · 四层转发 · SSL 证书（解析自 {{ scannedFiles }} 个配置文件）</span>
        <span v-if="skippedFiles" class="ngu-bar__skip">另有 {{ skippedFiles }} 个文件未扫描</span>
      </div>
      <div class="ngu-bar__right">
        <span class="ngu-stat"><b>{{ upstreams.length }}</b> 上游</span>
        <span class="ngu-stat"><b>{{ streams.length }}</b> 四层转发</span>
        <span class="ngu-stat"><b>{{ certificates.length }}</b> 证书</span>
        <span v-if="issues.length" class="ngu-stat ngu-stat--warn"><b>{{ issues.length }}</b> 提示</span>
        <ReButton
          layout="square"
          icon="Refresh"
          tip="重新扫描配置"
          aria-label="重新扫描配置"
          data-testid="ngu-btn-refresh"
          :loading="loading"
          @click="load"
        />
      </div>
    </div>

    <!-- 首载骨架：与真实卡片同盒形 -->
    <div v-if="loading && !loaded" class="ngu-skel" aria-busy="true" role="status" aria-label="网关资源加载中">
      <div v-for="i in 3" :key="i" class="ngu-skel-card">
        <ReSkeleton loading animated :rows="1" />
        <ReSkeleton loading animated :rows="3" />
      </div>
    </div>

    <ReErrorState
      v-else-if="error"
      type="error"
      size="compact"
      title="网关资源加载失败"
      :description="error"
      retry-text="重新扫描"
      :loading="loading"
      @retry="load"
    />

    <template v-else>
      <div v-if="loaded && !upstreams.length && !streams.length && !certificates.length && !issues.length" class="ngu-empty">
        <ReEmpty :description="emptyText" />
      </div>

      <template v-else>
        <!-- 只读体检提示 -->
        <section v-if="issues.length" class="ngu-section" data-testid="ngu-issues">
          <header class="ngu-sec-head">
            <span class="ngu-sec-title">配置体检</span>
            <span class="ngu-sec-count">{{ issues.length }}</span>
            <span class="ngu-sec-hint">只读提示，不改配置；点右侧按钮定位到所在文件</span>
          </header>
          <ul class="ngu-issues">
            <li v-for="(issue, i) in issues" :key="i" class="ngu-issue">
              <ReIcon name="Warning" :size="13" class="ngu-issue__icon" />
              <span class="ngu-issue__text">{{ issue.text }}</span>
              <span class="ngu-issue__file mono" :title="issue.file">{{ shortFile(issue.file) }}</span>
              <ReButton
                layout="square"
                size="small"
                icon="Edit"
                tip="在配置中定位"
                aria-label="在配置中定位"
                @click="openInConfig(issue.file, issue.nodeId)"
              />
            </li>
          </ul>
        </section>

        <!-- 上游负载均衡 -->
        <section class="ngu-section" data-testid="ngu-upstreams">
          <header class="ngu-sec-head">
            <span class="ngu-sec-title">上游负载均衡</span>
            <span class="ngu-sec-count">{{ upstreams.length }}</span>
            <span class="ngu-sec-hint">upstream 块：策略、节点权重与备用 / 下线状态</span>
          </header>
          <p v-if="!upstreams.length" class="ngu-none">未在配置中找到 upstream 块。</p>
          <div v-else class="ngu-cards">
            <article
              v-for="u in upstreams"
              :key="u.id"
              class="ngu-card"
              :data-testid="`ngu-upstream-${u.name}`"
            >
              <div class="ngu-card__head">
                <span class="ngu-card__name mono">{{ u.name }}</span>
                <ReTag :type="u.scope === 'stream' ? 'warning' : 'info'">
                  {{ u.scope === "stream" ? "四层 stream" : "七层 http" }}
                </ReTag>
                <ReTag type="info">{{ u.policy }}</ReTag>
                <ReTag v-if="u.keepalive" type="success">keepalive {{ u.keepalive }}</ReTag>
                <span class="ngu-card__spacer" />
                <span class="ngu-card__file mono" :title="u.file">{{ shortFile(u.file) }}</span>
                <ReButton
                  layout="square"
                  size="small"
                  icon="Edit"
                  tip="在配置中打开"
                  aria-label="在配置中打开"
                  @click="openInConfig(u.file, u.nodeId)"
                />
                <ReButton
                  layout="square"
                  size="small"
                  icon="CopyDocument"
                  tip="复制上游名"
                  aria-label="复制上游名"
                  @click="copy(u.name, `已复制上游名 ${u.name}`)"
                />
              </div>
              <div class="ngu-card__meta">
                <span>{{ serverSummary(u) }}</span>
                <span v-if="u.zone" class="mono">zone {{ u.zone }}</span>
                <span v-if="u.usedBy.length">被引用：{{ u.usedBy.join("、") }}</span>
                <span v-else class="ngu-card__dim">未被已解析的站点直接引用</span>
                <span v-for="x in u.extra" :key="x" class="mono">{{ x }}</span>
              </div>
              <ul v-if="u.servers.length" class="ngu-nodes">
                <li
                  v-for="(s, i) in u.servers"
                  :key="`${s.address}-${i}`"
                  class="ngu-node"
                  :class="{ 'is-down': s.down, 'is-backup': s.backup && !s.down }"
                >
                  <span class="ngu-node__dot" aria-hidden="true" />
                  <span class="ngu-node__addr mono">{{ s.address }}</span>
                  <span class="ngu-node__params">
                    <span v-if="s.weight" class="ngu-chip">weight {{ s.weight }}</span>
                    <span v-if="s.maxFails" class="ngu-chip">max_fails {{ s.maxFails }}</span>
                    <span v-if="s.failTimeout" class="ngu-chip">fail_timeout {{ s.failTimeout }}</span>
                    <span v-if="s.maxConns" class="ngu-chip">max_conns {{ s.maxConns }}</span>
                    <span v-if="s.backup" class="ngu-chip ngu-chip--backup">backup</span>
                    <span v-if="s.down" class="ngu-chip ngu-chip--down">down</span>
                    <span v-for="x in s.extra" :key="x" class="ngu-chip">{{ x }}</span>
                  </span>
                  <ReButton
                    layout="square"
                    size="small"
                    icon="CopyDocument"
                    tip="复制节点地址"
                    aria-label="复制节点地址"
                    @click="copy(s.address, `已复制 ${s.address}`)"
                  />
                </li>
              </ul>
              <ul v-if="u.warnings.length" class="ngu-warns">
                <li v-for="w in u.warnings" :key="w">{{ w }}</li>
              </ul>
            </article>
          </div>
        </section>

        <!-- 四层转发（stream server） -->
        <section class="ngu-section" data-testid="ngu-streams">
          <header class="ngu-sec-head">
            <span class="ngu-sec-title">四层转发</span>
            <span class="ngu-sec-count">{{ streams.length }}</span>
            <span class="ngu-sec-hint">stream { server { listen … proxy_pass … } }</span>
          </header>
          <p v-if="!streams.length" class="ngu-none">
            未发现 stream server 块（TCP / UDP 四层代理）。需要时在配置里添加 <code>stream { server { … } }</code>。
          </p>
          <ul v-else class="ngu-streams">
            <li
              v-for="s in streams"
              :key="s.id"
              class="ngu-stream"
              :data-testid="`ngu-stream-${s.listen}`"
            >
              <span class="ngu-stream__listen mono">{{ s.listen }}</span>
              <ReIcon name="Right" :size="12" class="ngu-stream__arrow" />
              <span class="ngu-stream__target mono">{{ s.target || "（未配置 proxy_pass）" }}</span>
              <span class="ngu-stream__tags">
                <ReTag v-if="s.udp" type="warning">UDP</ReTag>
                <ReTag v-else type="info">TCP</ReTag>
                <ReTag v-if="s.sslPreread" type="success">ssl_preread</ReTag>
              </span>
              <span class="ngu-stream__file mono" :title="s.file">{{ shortFile(s.file) }}</span>
              <ReButton
                layout="square"
                size="small"
                icon="Edit"
                tip="在配置中打开"
                aria-label="在配置中打开"
                @click="openInConfig(s.file, s.nodeId)"
              />
            </li>
          </ul>
        </section>

        <!-- SSL 证书 -->
        <section class="ngu-section" data-testid="ngu-certs">
          <header class="ngu-sec-head">
            <span class="ngu-sec-title">SSL 证书</span>
            <span class="ngu-sec-count">{{ certificates.length }}</span>
            <span class="ngu-sec-hint">ssl_certificate / ssl_certificate_key 引用关系</span>
          </header>
          <p v-if="!certificates.length" class="ngu-none">
            配置中没有 <code>ssl_certificate</code> 声明。
          </p>
          <div v-else class="ngu-cards">
            <article
              v-for="c in certificates"
              :key="c.id"
              class="ngu-card"
              :data-testid="`ngu-cert-${c.sites[0] || 'cert'}`"
            >
              <div class="ngu-card__head">
                <ReIcon name="Lock" :size="14" class="ngu-cert__icon" />
                <span class="ngu-card__name mono" :title="c.certPath">{{ shortFile(c.certPath) }}</span>
                <ReTag v-if="c.letsEncrypt" type="success">Let's Encrypt 路径</ReTag>
                <ReTag v-if="!c.keyPath" type="danger">缺少私钥</ReTag>
                <span class="ngu-card__spacer" />
                <span class="ngu-card__file mono" :title="c.file">{{ shortFile(c.file) }}</span>
                <ReButton
                  layout="square"
                  size="small"
                  icon="Edit"
                  tip="在配置中打开"
                  aria-label="在配置中打开"
                  @click="openInConfig(c.file, c.nodeId)"
                />
              </div>
              <dl class="ngu-cert__facts">
                <div class="ngu-cert__fact">
                  <dt>证书</dt>
                  <dd class="mono">{{ c.certPath }}</dd>
                  <ReButton
                    layout="square"
                    size="small"
                    icon="CopyDocument"
                    tip="复制证书路径"
                    aria-label="复制证书路径"
                    @click="copy(c.certPath, '已复制证书路径')"
                  />
                </div>
                <div class="ngu-cert__fact">
                  <dt>私钥</dt>
                  <dd class="mono" :class="{ 'is-missing': !c.keyPath }">{{ c.keyPath || "（未配置 ssl_certificate_key）" }}</dd>
                </div>
                <div class="ngu-cert__fact">
                  <dt>站点</dt>
                  <dd>
                    <ReTag v-for="site in c.sites" :key="site" type="info">{{ site }}</ReTag>
                  </dd>
                </div>
              </dl>
              <ul v-if="c.warnings.length" class="ngu-warns">
                <li v-for="w in c.warnings" :key="w">{{ w }}</li>
              </ul>
            </article>
          </div>
        </section>
      </template>
    </template>
  </div>
</template>

<style scoped lang="scss">
.ngu {
  display: flex;
  flex-direction: column;
  gap: 14px;
  box-sizing: border-box;
  min-height: 100%;
  padding: 14px 16px 22px;
  color: var(--ws-text, var(--text-primary));
  background: var(--ws-card, var(--bg-elevated));
}

/* ---------- 顶部统计条 ---------- */
.ngu-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--ws-separator, var(--border-subtle));
}

.ngu-bar__lead {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex-wrap: wrap;
}

.ngu-bar__icon {
  color: var(--ws-accent, var(--brand-500));
}

.ngu-bar__title {
  font-size: 14px;
  font-weight: 600;
}

.ngu-bar__sub,
.ngu-bar__skip {
  font-size: 12px;
  color: var(--ws-text-muted, var(--text-secondary));
}

.ngu-bar__skip {
  color: var(--sev-p2-text, var(--status-warning));
}

.ngu-bar__right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.ngu-stat {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  padding: 2px 9px;
  border-radius: 999px;
  font-size: 12px;
  color: var(--ws-text-muted, var(--text-secondary));
  background: var(--ws-group-bg, var(--bg-fill));

  b {
    font-size: 13px;
    font-weight: 600;
    color: var(--ws-text, var(--text-primary));
    font-variant-numeric: tabular-nums;
  }
}

.ngu-stat--warn {
  color: var(--sev-p2-text, var(--status-warning));
  background: var(--sev-p2-bg, var(--bg-fill));

  b {
    color: inherit;
  }
}

/* ---------- 骨架 / 空态 ---------- */
.ngu-skel {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 12px;
}

.ngu-skel-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 14px;
  border: 1px solid var(--ws-border, var(--border-default));
  border-radius: 8px;
}

.ngu-empty {
  padding: 32px 0;
}

/* ---------- 小节 ---------- */
.ngu-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ngu-sec-head {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.ngu-sec-title {
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--ws-text, var(--text-primary));
}

.ngu-sec-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--ws-text-muted, var(--text-secondary));
  background: var(--ws-group-bg, var(--bg-fill));
}

.ngu-sec-hint {
  margin-left: 4px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  color: var(--ws-text-dim, var(--text-tertiary));
}

.ngu-none {
  margin: 0;
  padding: 10px 12px;
  border: 1px dashed var(--ws-border, var(--border-default));
  border-radius: 8px;
  font-size: 12px;
  color: var(--ws-text-muted, var(--text-secondary));

  code {
    font-family: var(--font-family-mono, ui-monospace, monospace);
    color: var(--ws-text, var(--text-primary));
  }
}

/* ---------- 上游 / 证书卡片 ---------- */
.ngu-cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(360px, 1fr));
  gap: 10px;
}

.ngu-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  padding: 10px 12px;
  border: 1px solid var(--ws-border, var(--border-default));
  border-radius: 8px;
  background: transparent;
  transition: border-color 0.12s ease, background 0.12s ease;

  &:hover {
    border-color: var(--ws-tab-edge, var(--border-strong, var(--border-default)));
    background: var(--ws-current-line, transparent);
  }
}

.ngu-card__head {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex-wrap: wrap;
}

.ngu-card__name {
  font-size: 13px;
  font-weight: 600;
  color: var(--ws-text, var(--text-primary));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 240px;
}

.ngu-card__spacer {
  flex: 1 1 auto;
}

.ngu-card__file {
  font-size: 11px;
  color: var(--ws-text-dim, var(--text-tertiary));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 150px;
}

.ngu-card__meta {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--ws-text-muted, var(--text-secondary));
}

.ngu-card__dim {
  color: var(--ws-text-dim, var(--text-tertiary));
}

/* ---------- 节点行 ---------- */
.ngu-nodes {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.ngu-node {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 28px;
  padding: 2px 4px 2px 6px;
  border-radius: 6px;

  &:hover {
    background: var(--ws-hover, var(--bg-hover));
  }

  &.is-down .ngu-node__addr {
    text-decoration: line-through;
    color: var(--ws-text-dim, var(--text-tertiary));
  }

  &.is-backup .ngu-node__dot {
    background: var(--sev-p2-text, var(--status-warning));
  }
}

.ngu-node__dot {
  flex: none;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--status-success);
}

.ngu-node.is-down .ngu-node__dot {
  background: var(--status-error);
}

.ngu-node__addr {
  flex: none;
  font-size: 12px;
  font-weight: 500;
  color: var(--ws-text, var(--text-primary));
}

.ngu-node__params {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: 1 1 auto;
  min-width: 0;
  flex-wrap: wrap;
}

.ngu-chip {
  display: inline-flex;
  align-items: center;
  height: 18px;
  padding: 0 6px;
  border-radius: 4px;
  font-size: 11px;
  font-family: var(--font-family-mono, ui-monospace, monospace);
  color: var(--ws-text-muted, var(--text-secondary));
  background: var(--ws-group-bg, var(--bg-fill));
}

.ngu-chip--backup {
  color: var(--sev-p2-text, var(--status-warning));
  background: var(--sev-p2-bg, var(--bg-fill));
}

.ngu-chip--down {
  color: var(--sev-p1-text, var(--status-error));
  background: var(--sev-p1-bg, var(--bg-fill));
}

.ngu-warns {
  margin: 0;
  padding: 6px 10px 6px 24px;
  border-radius: 6px;
  font-size: 12px;
  line-height: 1.7;
  color: var(--sev-p2-text, var(--status-warning));
  background: var(--sev-p2-bg, var(--bg-fill));
}

/* ---------- 四层转发 ---------- */
.ngu-streams {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
  border: 1px solid var(--ws-border, var(--border-default));
  border-radius: 8px;
  overflow: hidden;
}

.ngu-stream {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 34px;
  padding: 4px 6px 4px 12px;
  flex-wrap: wrap;

  & + & {
    border-top: 1px solid var(--ws-separator, var(--border-subtle));
  }

  &:hover {
    background: var(--ws-hover, var(--bg-hover));
  }
}

.ngu-stream__listen {
  font-size: 12px;
  font-weight: 600;
  color: var(--ws-text, var(--text-primary));
}

.ngu-stream__arrow {
  color: var(--ws-text-dim, var(--text-tertiary));
}

.ngu-stream__target {
  font-size: 12px;
  color: var(--ws-text, var(--text-primary));
}

.ngu-stream__tags {
  display: inline-flex;
  gap: 4px;
}

.ngu-stream__file {
  margin-left: auto;
  font-size: 11px;
  color: var(--ws-text-dim, var(--text-tertiary));
}

/* ---------- 证书 ---------- */
.ngu-cert__icon {
  flex: none;
  color: var(--status-success);
}

.ngu-cert__facts {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
}

.ngu-cert__fact {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-size: 12px;

  dt {
    flex: none;
    width: 34px;
    color: var(--ws-text-muted, var(--text-secondary));
  }

  dd {
    flex: 1 1 auto;
    min-width: 0;
    margin: 0;
    display: flex;
    align-items: center;
    gap: 4px;
    flex-wrap: wrap;
    color: var(--ws-text, var(--text-primary));
    overflow-wrap: anywhere;
  }

  dd.is-missing {
    color: var(--sev-p1-text, var(--status-error));
  }
}

/* ---------- 体检提示 ---------- */
.ngu-issues {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
  border: 1px solid var(--sev-p2-border, var(--border-default));
  border-radius: 8px;
  background: var(--sev-p2-bg, var(--bg-fill));
  overflow: hidden;
}

.ngu-issue {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 32px;
  padding: 4px 6px 4px 12px;
  font-size: 12px;
  color: var(--sev-p2-text, var(--text-primary));

  & + & {
    border-top: 1px solid var(--sev-p2-border, var(--border-subtle));
  }
}

.ngu-issue__icon {
  flex: none;
}

.ngu-issue__text {
  flex: 1 1 auto;
  min-width: 0;
}

.ngu-issue__file {
  flex: none;
  font-size: 11px;
  opacity: 0.8;
}

.mono {
  font-family: var(--font-family-mono, ui-monospace, SFMono-Regular, Consolas, monospace);
}

@media (max-width: 720px) {
  .ngu-cards {
    grid-template-columns: 1fr;
  }
}
</style>
