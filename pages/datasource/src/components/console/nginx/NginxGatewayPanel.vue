<script setup lang="ts">
/**
 * Nginx 网关资源面板 —— 参考 nginx-ui 新增的「上游负载均衡 / 四层代理 / SSL 证书」视图，
 * 证书部分与 {@code acme-starter}（`/v1/cert/**`，前端 `@pages/acme`）联动实现申请、管理与续期。
 *
 * <p>配置侧纯前端推导：读取 `/config/files` → 并发解析每个文件的 `/config/tree` → 用
 * {@link buildGatewayModel} 汇总 upstream、stream server 与 ssl_certificate；同时用
 * `/sites` 关联「哪些站点在用这个 upstream」并标出 HTTPS 缺证书等只读体检提示。</p>
 *
 * <p>证书侧：加载 ACME 证书台账与账户，按域名把配置里的 ssl_certificate 引用与 ACME 证书
 * 自动匹配；命中后可就地续期 / 查看详情 / 下载，未命中可一键带入域名发起申请（复用
 * `@pages/acme` 的申请、详情、下载对话框，异步按需加载）；面板顶部还提供「申请证书」与
 * 「触发续期检查」入口。ACME 服务不可用时只降级该分区，不影响配置解析与上游展示。</p>
 *
 * <p>操作按钮一律为方形图标按钮（tip 提示），顶部与小节说明文字收进 info 图标的 tip。</p>
 *
 * @author CH
 * @since 4.0.0.44
 */
import { computed, defineAsyncComponent, nextTick, onMounted, ref, watch } from "vue";
import { ElMessageBox } from "element-plus";
import { message } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import ReEmpty from "@repo/ui/re-empty";
import ReErrorState from "@repo/ui/re-error-state";
import ReIcon from "@repo/ui/re-icon";
import ReSkeleton from "@repo/ui/re-skeleton";
import ReTag from "@repo/ui/re-tag";
import {
  getAccountList,
  getCertPage,
  renewCert,
  retryValidation,
  triggerRenewCheck,
  certStatusInfo,
  type AcmeAccount,
  type AcmeCertificate,
} from "@pages/acme/src/api/acmeApi";
import {
  fetchNginxConfigFiles,
  fetchNginxConfigTree,
  fetchNginxSites,
  type NginxSite,
} from "../../../api/nginx/api";
import { copyToClipboard } from "../../../utils/clipboard";
import {
  buildGatewayModel,
  certDomainCandidates,
  matchAcmeCert,
  normalizeDomain,
  type CertificateView,
  type GatewayModel,
  type GatewayTreeSource,
  type StreamServerView,
  type UpstreamView,
} from "./ngxGatewayModel";

defineOptions({ name: "NginxGatewayPanel" });

/** ACME 对话框异步按需加载：首屏不拉 @pages/acme 的对话框代码（ApplyCertDialog 还依赖 @pages/server/api） */
const ApplyCertDialog = defineAsyncComponent(() => import("@pages/acme/src/views/acme/components/ApplyCertDialog.vue"));
const CertDetailDialog = defineAsyncComponent(() => import("@pages/acme/src/views/acme/components/CertDetailDialog.vue"));
const DownloadDialog = defineAsyncComponent(() => import("@pages/acme/src/views/acme/components/DownloadDialog.vue"));

const props = defineProps<{
  /** 数据源 ID */
  datasourceId?: number;
}>();

const emit = defineEmits<{
  /** 请求跳到配置页签并定位到该配置文件 / 节点 */
  (e: "edit", payload: { file: string; nodePath?: string }): void;
}>();

/** 一次最多解析的配置文件数（避免极端目录把并发拖满；超出部分在 tip 中说明） */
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

/* ==================== 说明文字（全部收进 info 图标的 tip） ==================== */

const barTip = computed(
  () =>
    `解析自 ${scannedFiles.value} 个 Nginx 配置文件${skippedFiles.value ? `（另有 ${skippedFiles.value} 个文件未扫描）` : ""}：`
    + "负载均衡上游、四层转发、SSL 证书引用，并与 acme-starter 的 ACME 证书台账联动（申请 / 管理 / 续期）。",
);
const hintIssues = "只读体检提示，不改配置；点行尾的图标按钮定位到所在配置文件。";
const hintUpstream = "upstream 块：负载均衡策略、节点权重 / 最大失败次数、备用（backup）与下线（down）状态。";
const hintStreams = "stream { server { listen …; proxy_pass …; } } 四层 TCP / UDP 代理转发。";
const hintCerts = "配置中的 ssl_certificate / ssl_certificate_key 引用，按域名与 ACME 托管证书自动匹配。";
const hintAcme = "来自 acme-starter 的证书台账：可续期、查看详情、下载证书；续期由后端异步执行。";

/* ==================== ACME 证书台账 ==================== */

const acmeCerts = ref<AcmeCertificate[]>([]);
const acmeAccounts = ref<AcmeAccount[]>([]);
const acmeLoading = ref(false);
const acmeLoaded = ref(false);
const acmeError = ref("");
const renewChecking = ref(false);
const renewingId = ref<number | null>(null);

/**
 * 对话框「先以关闭态挂载、再打开」：ApplyCertDialog / CertDetailDialog 都是在
 * `watch(dialogVisible)` false→true 时才加载数据；若用 v-if 随打开一起挂载，
 * 组件初始 modelValue 就是 true，watch 不会触发（详情会永远停在「加载中」）。
 */
const applyMounted = ref(false);
const applyVisible = ref(false);
const applyInit = ref<Partial<AcmeCertificate> | null>(null);
const detailMounted = ref(false);
const detailVisible = ref(false);
const detailCertId = ref<number | null>(null);
const downloadVisible = ref(false);
const downloadCert = ref<AcmeCertificate | null>(null);

/** 首次挂载后待自动打开的目标：异步组件挂载完成（@vue:mounted）后再置 visible=true，内部 watch 才会触发 */
const pendingDialog = ref<"apply" | "detail" | "">("");

function showApplyDialog(init: Partial<AcmeCertificate> | null): void {
  applyInit.value = init;
  if (applyMounted.value) {
    applyVisible.value = true;
    return;
  }
  pendingDialog.value = "apply";
  applyMounted.value = true;
}

function showDetailDialog(certId: number): void {
  detailCertId.value = certId;
  if (detailMounted.value) {
    detailVisible.value = true;
    return;
  }
  pendingDialog.value = "detail";
  detailMounted.value = true;
}

/** ApplyCertDialog 异步块真正挂载完成 → 再打开，触发其内部 watch(dialogVisible) 加载账户 / 主机 */
function onApplyDialogMounted(): void {
  if (pendingDialog.value === "apply") {
    pendingDialog.value = "";
    void nextTick(() => { applyVisible.value = true; });
  }
}

function onDetailDialogMounted(): void {
  if (pendingDialog.value === "detail") {
    pendingDialog.value = "";
    void nextTick(() => { detailVisible.value = true; });
  }
}

/** 每条 Nginx 证书引用 → 匹配到的 ACME 证书 */
const acmeByCertId = computed<Record<string, AcmeCertificate>>(() => {
  const map: Record<string, AcmeCertificate> = {};
  for (const cert of certificates.value) {
    const hit = matchAcmeCert(cert, acmeCerts.value);
    if (hit) map[cert.id] = hit;
  }
  return map;
});

function acmeOf(cert: CertificateView): AcmeCertificate | undefined {
  return acmeByCertId.value[cert.id];
}

/** 某张 ACME 证书被哪些 Nginx 配置引用（用于「ACME 证书」清单的引用状态） */
function acmeUsedBy(acme: AcmeCertificate): string[] {
  const out: string[] = [];
  for (const cert of certificates.value) {
    const hit = acmeByCertId.value[cert.id];
    if (hit && hit.acmeCertId === acme.acmeCertId) {
      out.push(cert.sites.join("、") || shortFile(cert.certPath));
    }
  }
  return out;
}

const acmeStateText = computed(() => {
  if (acmeLoading.value && !acmeLoaded.value) return "ACME 加载中…";
  if (acmeError.value) return "ACME 服务不可用";
  if (!acmeLoaded.value) return "";
  return `ACME ${acmeCerts.value.length} 张证书 · ${acmeAccounts.value.length} 个账户`;
});

const acmeMissingAccounts = computed(
  () => acmeLoaded.value && !acmeError.value && acmeAccounts.value.length === 0,
);

function fmtDate(value?: string | null): string {
  if (!value) return "—";
  const d = new Date(String(value).replace(" ", "T"));
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" });
}

function daysLeft(value?: string | null): number | null {
  if (!value) return null;
  const t = new Date(String(value).replace(" ", "T")).getTime();
  if (Number.isNaN(t)) return null;
  return Math.ceil((t - Date.now()) / 86400000);
}

function acmeExpiryText(acme: AcmeCertificate): string {
  const days = daysLeft(acme.acmeCertNotAfter);
  const expire = days == null
    ? ""
    : `到期 ${fmtDate(acme.acmeCertNotAfter)}（${days >= 0 ? `剩余 ${days} 天` : `已过期 ${-days} 天`}）`;
  const renewAt = acme.acmeCertRenewAt ? `续期于 ${fmtDate(acme.acmeCertRenewAt)}` : "";
  return [expire, renewAt].filter(Boolean).join(" · ") || "暂无到期信息";
}

function acmeStatusOf(acme: AcmeCertificate) {
  return certStatusInfo(acme.acmeCertStatus);
}

async function loadAcme(silent = false): Promise<void> {
  if (!silent) acmeLoading.value = true;
  try {
    const [page, accounts] = await Promise.all([
      getCertPage({ page: 1, pageSize: 200 }),
      getAccountList().catch<AcmeAccount[]>(() => []),
    ]);
    acmeCerts.value = page?.records || [];
    acmeAccounts.value = accounts || [];
    acmeError.value = "";
    acmeLoaded.value = true;
  } catch (e) {
    acmeError.value = (e as Error)?.message || String(e);
  } finally {
    if (!silent) acmeLoading.value = false;
  }
}

/** 归一待申请域名列表：保留通配符前缀，去掉空值与非法项 */
function applyDomainList(domains?: string[]): string[] {
  const out: string[] = [];
  for (const raw of domains || []) {
    const d = normalizeDomain(raw);
    if (!d) continue;
    if (d.includes("*") && !d.startsWith("*.")) continue;
    if (!out.includes(d)) out.push(d);
  }
  return out;
}

/**
 * 打开「申请证书」对话框：带入域名 / SAN 与默认账户，其余由 ApplyCertDialog 处理。
 * 域名留空时仍打开（右上角「申请证书」入口在没有可推导域名的配置里也能直接发起）。
 */
function openApplyCert(domains?: string[], quiet = false): void {
  const list = applyDomainList(domains);
  const primary = list[0] || "";
  if (!primary && !quiet) {
    message.info("未能从当前配置推导域名，请在对话框里填写主域名");
  }
  if (acmeMissingAccounts.value) {
    message.warning("还没有 ACME 账户，请先到「安全证书」页新建账户后再申请");
  }
  const init: Partial<AcmeCertificate> = primary
    ? {
        acmeAccountId: acmeAccounts.value[0]?.acmeAccountId,
        acmeCertPrimaryDomain: primary,
        acmeCertSan: list.length > 1 ? list.slice(1).join(",") : "",
        acmeCertChallengeType: primary.startsWith("*.") ? "DNS-01" : "HTTP-01",
      }
    : { acmeAccountId: acmeAccounts.value[0]?.acmeAccountId };
  showApplyDialog(init);
}

/** 为一条配置里的 ssl_certificate 引用申请 ACME 托管证书（带入 server_name / 证书路径域名） */
function applyForCertRef(cert: CertificateView): void {
  openApplyCert(certDomainCandidates(cert));
}

/** 续期（带确认）：续期由后端异步执行，完成后静默刷新 ACME 台账 */
async function renewAcme(acme: AcmeCertificate): Promise<void> {
  const id = acme.acmeCertId;
  if (!id) return;
  try {
    await ElMessageBox.confirm(
      `确认续期「${acme.acmeCertPrimaryDomain}」的证书？续期由后端异步执行，完成后状态会自动更新。`,
      "续期证书",
      { type: "warning", confirmButtonText: "续期", cancelButtonText: "取消" },
    );
  } catch {
    return;
  }
  await doRenew(id, acme.acmeCertPrimaryDomain);
}

async function doRenew(certId: number, label?: string): Promise<void> {
  renewingId.value = certId;
  try {
    await renewCert(certId);
    message.success(`已提交「${label || `证书 #${certId}`}」续期`);
    await loadAcme(true);
  } catch (e) {
    message.error(`续期失败：${(e as Error)?.message || String(e)}`);
  } finally {
    renewingId.value = null;
  }
}

/** 触发后端批量续期检查（过期 / 临近续期窗口的证书会被处理） */
async function runRenewCheck(): Promise<void> {
  renewChecking.value = true;
  try {
    const result = await triggerRenewCheck();
    message.success(result || "已触发续期检查");
    await loadAcme(true);
  } catch (e) {
    message.error(`续期检查失败：${(e as Error)?.message || String(e)}`);
  } finally {
    renewChecking.value = false;
  }
}

function openCertDetail(acme: AcmeCertificate): void {
  if (!acme.acmeCertId) return;
  showDetailDialog(acme.acmeCertId);
}

function openDownload(acme: AcmeCertificate): void {
  downloadCert.value = acme;
  downloadVisible.value = true;
}

function findAcmeById(certId: number | null | undefined): AcmeCertificate | undefined {
  if (certId == null) return undefined;
  return acmeCerts.value.find((item) => item.acmeCertId === certId);
}

function onApplySuccess(): void {
  void loadAcme(true);
}

function onViewCertFromApply(certId: number): void {
  applyVisible.value = false;
  void loadAcme(true);
  // 详情组件若已挂载：先关再在下一次 tick 打开，确保内部 watch(dialogVisible) 重新触发加载
  if (detailMounted.value) {
    detailVisible.value = false;
    detailCertId.value = certId;
    void nextTick(() => { detailVisible.value = true; });
    return;
  }
  showDetailDialog(certId);
}

function onDetailRefresh(): void {
  void loadAcme(true);
}

async function onDetailRenew(certId: number): Promise<void> {
  const label = findAcmeById(certId)?.acmeCertPrimaryDomain;
  await doRenew(certId, label);
}

async function onDetailRetry(certId: number): Promise<void> {
  try {
    await retryValidation(certId);
    message.success("已重新发起验证");
    await loadAcme(true);
  } catch (e) {
    message.error(`重新验证失败：${(e as Error)?.message || String(e)}`);
  }
}

/** 详情里「重新申请」：关闭详情并把原证书域名 / 账户 / 挑战方式带入申请对话框 */
function onDetailReapply(certId: number): void {
  const source = findAcmeById(certId);
  if (!source) {
    message.warning("未在 ACME 台账中找到该证书，请刷新后重试");
    return;
  }
  detailVisible.value = false;
  showApplyDialog({
    acmeAccountId: source.acmeAccountId,
    acmeCertPrimaryDomain: source.acmeCertPrimaryDomain,
    acmeCertSan: source.acmeCertSan || "",
    acmeCertChallengeType: source.acmeCertChallengeType,
    acmeCertDeployMode: source.acmeCertDeployMode,
    acmeCertWebrootPath: source.acmeCertWebrootPath,
  });
}

/* ==================== 配置解析（上游 / 四层 / 证书引用） ==================== */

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
  void loadAcme();
  try {
    const files = (await fetchNginxConfigFiles(props.datasourceId)) || [];
    const picked = files.slice(0, MAX_FILES);
    scannedFiles.value = picked.length;
    skippedFiles.value = Math.max(0, files.length - picked.length);
    if (!picked.length) {
      model.value = { upstreams: [], streams: [], certificates: [], issues: [] };
      loaded.value = true;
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
    acmeLoaded.value = false;
    acmeCerts.value = [];
    acmeAccounts.value = [];
    void load();
  },
);

onMounted(() => {
  void load();
});

defineExpose({ reload: load, reloadAcme: loadAcme });
</script>

<template>
  <div class="ngu" data-testid="ngu-panel">
    <div class="ngu-bar">
      <div class="ngu-bar__lead">
        <ReIcon name="Share" :size="15" class="ngu-bar__icon" />
        <span class="ngu-bar__title">上游与证书</span>
        <span class="ngu-tip" :title="barTip" :aria-label="barTip" tabindex="0" data-testid="ngu-bar-tip">
          <ReIcon name="InfoFilled" :size="13" />
        </span>
        <span class="ngu-stat"><b>{{ upstreams.length }}</b> 上游</span>
        <span class="ngu-stat"><b>{{ streams.length }}</b> 四层</span>
        <span class="ngu-stat"><b>{{ certificates.length }}</b> 证书</span>
        <span class="ngu-stat" :title="hintAcme"><b>{{ acmeCerts.length }}</b> ACME</span>
        <span v-if="issues.length" class="ngu-stat ngu-stat--warn"><b>{{ issues.length }}</b> 提示</span>
      </div>
      <div class="ngu-bar__right">
        <ReButton
          layout="square"
          icon="Plus"
          tip="申请 ACME 证书"
          aria-label="申请 ACME 证书"
          data-testid="ngu-acme-apply"
          @click="openApplyCert(certificates.flatMap((c: CertificateView) => certDomainCandidates(c)), true)"
        />
        <ReButton
          layout="square"
          icon="RefreshRight"
          tip="触发 ACME 续期检查"
          aria-label="触发 ACME 续期检查"
          data-testid="ngu-acme-renew-check"
          :loading="renewChecking"
          @click="runRenewCheck"
        />
        <ReButton
          layout="square"
          icon="Refresh"
          tip="重新扫描配置与 ACME 台账"
          aria-label="重新扫描配置与 ACME 台账"
          data-testid="ngu-btn-refresh"
          :loading="loading || acmeLoading"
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
            <span class="ngu-tip" :title="hintIssues" :aria-label="hintIssues" tabindex="0"><ReIcon name="InfoFilled" :size="12" /></span>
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
            <span class="ngu-tip" :title="hintUpstream" :aria-label="hintUpstream" tabindex="0"><ReIcon name="InfoFilled" :size="12" /></span>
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
            <span class="ngu-tip" :title="hintStreams" :aria-label="hintStreams" tabindex="0"><ReIcon name="InfoFilled" :size="12" /></span>
          </header>
          <p v-if="!streams.length" class="ngu-none">
            未发现 stream server 块（TCP / UDP 四层代理）。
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

        <!-- SSL 证书：配置引用 ↔ ACME 托管 -->
        <section class="ngu-section" data-testid="ngu-certs">
          <header class="ngu-sec-head">
            <span class="ngu-sec-title">SSL 证书</span>
            <span class="ngu-sec-count">{{ certificates.length }}</span>
            <span class="ngu-tip" :title="hintCerts" :aria-label="hintCerts" tabindex="0"><ReIcon name="InfoFilled" :size="12" /></span>
            <span class="ngu-card__spacer" />
            <span
              v-if="acmeStateText"
              class="ngu-acme-state"
              :class="{ 'is-error': !!acmeError, 'is-loading': acmeLoading && !acmeLoaded }"
              :title="acmeError || hintAcme"
              data-testid="ngu-acme-state"
            >{{ acmeStateText }}</span>
            <ReButton
              v-if="acmeError"
              layout="square"
              size="small"
              icon="Refresh"
              tip="重试加载 ACME 证书"
              aria-label="重试加载 ACME 证书"
              :loading="acmeLoading"
              @click="loadAcme()"
            />
          </header>

          <div v-if="acmeMissingAccounts" class="ngu-acme-note" data-testid="ngu-acme-no-account">
            <ReIcon name="InfoFilled" :size="13" />
            <span>尚未配置 ACME 账户：请先到「安全证书」页新建账户，再回来申请或续期。</span>
          </div>
          <div v-if="acmeError" class="ngu-acme-note is-error" data-testid="ngu-acme-error">
            <ReIcon name="Warning" :size="13" />
            <span>ACME 服务不可用：{{ acmeError }}。配置解析不受影响，可稍后点右上角刷新重试。</span>
          </div>

          <p v-if="!certificates.length" class="ngu-none">
            配置中没有 <code>ssl_certificate</code> 声明；可点右上角「申请 ACME 证书」发起签发后再写入配置。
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
                <ReButton
                  layout="square"
                  size="small"
                  icon="CopyDocument"
                  tip="复制证书路径"
                  aria-label="复制证书路径"
                  @click="copy(c.certPath, '已复制证书路径')"
                />
              </div>

              <!-- ACME 托管状态与操作（全部图标按钮 + tip） -->
              <div class="ngu-acme-line" data-testid="ngu-cert-acme-line">
                <template v-if="acmeOf(c)">
                  <ReTag :type="acmeStatusOf(acmeOf(c)!).type">{{ acmeStatusOf(acmeOf(c)!).label }}</ReTag>
                  <span class="ngu-acme-line__text">{{ acmeExpiryText(acmeOf(c)!) }}</span>
                  <span class="ngu-card__spacer" />
                  <ReButton
                    layout="square"
                    size="small"
                    icon="RefreshRight"
                    tip="续期这张证书"
                    aria-label="续期这张证书"
                    data-testid="ngu-cert-renew"
                    :loading="renewingId === acmeOf(c)!.acmeCertId"
                    @click="renewAcme(acmeOf(c)!)"
                  />
                  <ReButton
                    layout="square"
                    size="small"
                    icon="View"
                    tip="查看证书详情"
                    aria-label="查看证书详情"
                    data-testid="ngu-cert-detail"
                    @click="openCertDetail(acmeOf(c)!)"
                  />
                  <ReButton
                    layout="square"
                    size="small"
                    icon="Download"
                    tip="下载证书"
                    aria-label="下载证书"
                    data-testid="ngu-cert-download"
                    @click="openDownload(acmeOf(c)!)"
                  />
                </template>
                <template v-else>
                  <ReTag type="info">未纳入 ACME 托管</ReTag>
                  <span class="ngu-acme-line__text">{{ acmeError ? "ACME 服务不可用，暂无法匹配" : "可按域名一键带入申请" }}</span>
                  <span class="ngu-card__spacer" />
                  <ReButton
                    layout="square"
                    size="small"
                    icon="Plus"
                    tip="申请 ACME 证书并带入域名"
                    aria-label="申请 ACME 证书并带入域名"
                    data-testid="ngu-cert-apply"
                    @click="applyForCertRef(c)"
                  />
                </template>
              </div>

              <dl class="ngu-cert__facts">
                <div class="ngu-cert__fact">
                  <dt>证书</dt>
                  <dd class="mono">{{ c.certPath }}</dd>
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

          <!-- ACME 证书台账（申请之后的管理视图：续期 / 详情 / 下载） -->
          <div v-if="acmeCerts.length" class="ngu-acme-block" data-testid="ngu-acme-list">
            <header class="ngu-sub-head">
              <span class="ngu-sec-title">ACME 证书</span>
              <span class="ngu-sec-count">{{ acmeCerts.length }}</span>
              <span class="ngu-tip" :title="hintAcme" :aria-label="hintAcme" tabindex="0"><ReIcon name="InfoFilled" :size="12" /></span>
            </header>
            <ul class="ngu-acme-rows">
              <li
                v-for="a in acmeCerts"
                :key="a.acmeCertId"
                class="ngu-acme-row"
                :data-testid="`ngu-acme-${a.acmeCertPrimaryDomain}`"
              >
                <ReIcon name="Key" :size="13" class="ngu-acme-row__icon" />
                <span class="ngu-acme-row__domain mono" :title="a.acmeCertPrimaryDomain">{{ a.acmeCertPrimaryDomain }}</span>
                <ReTag :type="acmeStatusOf(a).type">{{ acmeStatusOf(a).label }}</ReTag>
                <span class="ngu-acme-row__meta">{{ acmeExpiryText(a) }}</span>
                <span class="ngu-acme-row__use" :title="acmeUsedBy(a).join('、')">
                  {{ acmeUsedBy(a).length ? `Nginx 引用：${acmeUsedBy(a).join("、")}` : "未被 Nginx 配置引用" }}
                </span>
                <span class="ngu-card__spacer" />
                <ReButton
                  layout="square"
                  size="small"
                  icon="RefreshRight"
                  tip="续期"
                  aria-label="续期"
                  :loading="renewingId === a.acmeCertId"
                  @click="renewAcme(a)"
                />
                <ReButton
                  layout="square"
                  size="small"
                  icon="View"
                  tip="查看详情"
                  aria-label="查看详情"
                  @click="openCertDetail(a)"
                />
                <ReButton
                  layout="square"
                  size="small"
                  icon="Download"
                  tip="下载证书"
                  aria-label="下载证书"
                  @click="openDownload(a)"
                />
              </li>
            </ul>
          </div>
        </section>
      </template>
    </template>

    <!-- ACME 申请 / 详情 / 下载（复用 @pages/acme，按需异步加载） -->
    <ApplyCertDialog
      v-if="applyMounted"
      v-model="applyVisible"
      :init-data="applyInit"
      @vue:mounted="onApplyDialogMounted"
      @success="onApplySuccess"
      @view-cert="onViewCertFromApply"
    />
    <CertDetailDialog
      v-if="detailMounted"
      v-model="detailVisible"
      :cert-id="detailCertId"
      @vue:mounted="onDetailDialogMounted"
      @refresh="onDetailRefresh"
      @renew="onDetailRenew"
      @retry="onDetailRetry"
      @reapply="onDetailReapply"
    />
    <DownloadDialog v-if="downloadVisible" v-model="downloadVisible" :cert="downloadCert" />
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
  background: var(--el-card-bg-color, var(--ws-card));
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

.ngu-bar__right {
  display: flex;
  align-items: center;
  gap: 6px;
}

/* 说明文字统一收进 info 图标的 tip（原生 title，键盘可聚焦） */
.ngu-tip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  color: var(--ws-text-dim, var(--text-tertiary));
  cursor: help;
  outline: none;

  &:hover,
  &:focus-visible {
    color: var(--ws-accent, var(--brand-500));
    background: var(--ws-hover, var(--bg-hover));
  }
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

/* ---------- ACME 状态条 / 提示 ---------- */
.ngu-acme-state {
  flex: none;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 11px;
  line-height: 18px;
  color: var(--ws-text-muted, var(--text-secondary));
  background: var(--ws-group-bg, var(--bg-fill));

  &.is-error {
    color: var(--sev-p1-text, var(--status-error));
    background: var(--sev-p1-bg, var(--bg-fill));
  }
}

.ngu-acme-note {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: 6px;
  font-size: 12px;
  color: var(--ws-text-muted, var(--text-secondary));
  background: var(--ws-group-bg, var(--bg-fill));

  &.is-error {
    color: var(--sev-p1-text, var(--status-error));
    background: var(--sev-p1-bg, var(--bg-fill));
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

.ngu-acme-line {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 26px;
  padding: 3px 6px 3px 8px;
  border-radius: 6px;
  background: var(--ws-group-bg, var(--bg-fill));
  flex-wrap: wrap;
}

.ngu-acme-line__text {
  font-size: 12px;
  color: var(--ws-text-muted, var(--text-secondary));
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

/* ---------- ACME 证书台账 ---------- */
.ngu-acme-block {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.ngu-sub-head {
  display: flex;
  align-items: center;
  gap: 6px;
}

.ngu-acme-rows {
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

.ngu-acme-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 34px;
  padding: 4px 6px 4px 10px;
  flex-wrap: wrap;

  & + & {
    border-top: 1px solid var(--ws-separator, var(--border-subtle));
  }

  &:hover {
    background: var(--ws-hover, var(--bg-hover));
  }
}

.ngu-acme-row__icon {
  flex: none;
  color: var(--ws-accent, var(--brand-500));
}

.ngu-acme-row__domain {
  font-size: 12px;
  font-weight: 600;
  color: var(--ws-text, var(--text-primary));
  max-width: 240px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ngu-acme-row__meta {
  font-size: 12px;
  color: var(--ws-text-muted, var(--text-secondary));
}

.ngu-acme-row__use {
  font-size: 11px;
  color: var(--ws-text-dim, var(--text-tertiary));
  max-width: 260px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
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
