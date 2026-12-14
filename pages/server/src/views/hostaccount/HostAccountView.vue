<script setup lang="ts">
/**
 * 主机账号 —— 主机登录凭据的集中维护（原「系统管理 → 账号管理」）
 *
 * <p>身份（账号 / 密钥 / 邮箱 / Token）从来不是系统级配置，而是<b>主机的登录凭据</b>：
 * 每台机器用哪个账号登、公钥登录引用了密钥库里的哪把钥匙。所以这一页归到「主机管理」
 * 分组下，改名为「主机账号」，入口也收进主机资产右键菜单。</p>
 *
 * <p>页面提供四个版式，回答的是四个不同的问题（档位按页持久化）：</p>
 * <ul>
 *   <li><b>名册</b>：左选账号、右看凭证 —— 「这个账号能登哪些机器」。</li>
 *   <li><b>绑定矩阵</b>：行是账号、列是主机，格子即绑定 —— 「这台机器还有没有账号能登」。</li>
 *   <li><b>工牌墙</b>：一个账号一张卡，按认证方式着色 —— 「库里都有哪些凭据」。</li>
 *   <li><b>台账</b>：密集一行一条，带前端筛选与多选 —— 账号多时扫读与批量清理。</li>
 * </ul>
 *
 * <p>四档共用同一份数据与同一组写操作（新增 / 编辑 / 绑定 / 解绑 / 删除 / 导出），
 * 差异只在空间结构，不在配色与圆角 —— 与主机资产、运维台是同一套外观。</p>
 *
 * @author CH
 * @since 4.0.0.44
 */
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { message } from "@repo/core";
import { ReFormItem } from "@repo/ui/re-kit";
import {
  bindIdentity,
  delIdentity,
  delKey,
  generateKeyPair,
  getIdentities,
  getKeys,
  getMailboxMessage,
  listBoundIdentities,
  listMailbox,
  queryHosts,
  saveIdentity,
  saveKey,
  unbindIdentity,
} from "../../api";
import { useDialogPrerender } from "../../utils/dialogPrerender";
import {
  AUTH_GROUP_LABEL,
  authGroupOf,
  authLabelOf,
  authToneOf,
  hostInitial,
  keyFingerprint,
  normAuth,
  type HaAccount,
  type HaHost,
} from "../../components/hostaccount/types";

const route = useRoute();
const router = useRouter();

/** 工作区页签嵌入：hostId 表示当前主机上下文（账号页本身是全量账本 + 按主机筛选，页签场景保持全量） */
const props = defineProps<{ hostId?: number }>();

/* ==================== 原始行 ==================== */

/** 身份接口返回的行（脱敏：不含口令 / 私钥） */
interface IdentityRow {
  id: number;
  serverIdentityName: string;
  serverIdentityAuthType: string;
  serverIdentityUsername: string;
  serverIdentityKeyId?: number | null;
  serverIdentityRemark?: string;
}

/** 密钥接口返回的行（脱敏：不含私钥 / 口令） */
interface KeyRow {
  id: number;
  serverKeyName: string;
  serverKeyType?: string;
  serverKeyPublicKey?: string;
  serverKeyRemark?: string;
}

/** 主机接口返回的行 */
interface HostRow {
  id: number;
  serverHostName?: string;
  serverHostAddress?: string;
  serverHostPort?: number;
  serverHostOnline?: number;
  serverHostOsType?: string;
}

const identities = ref<IdentityRow[]>([]);
const keys = ref<KeyRow[]>([]);
const hosts = ref<HaHost[]>([]);
/** 绑定关系缓存：identityId → hostId[]（按主机接口逐个查，一次并发） */
const bindCache = ref<Record<number, number[]>>({});
const loading = ref(false);
const loadErrors = ref<string[]>([]);
const unknownHostIds = ref<number[]>([]);
const bindingPending = ref(new Set<string>());
let loadSequence = 0;
onBeforeUnmount(() => { loadSequence += 1; mailboxSequence += 1; mailBodySequence += 1; });

/** 嵌入页提供当前主机入口，仍可查看全部凭据。 */
const contextHost = computed(() => hosts.value.find((h) => h.id === props.hostId) ?? null);

/* ==================== 分段 / 版式 ==================== */

type TabKey = "account" | "key";
type ModeKey = "roster" | "matrix" | "wall" | "ledger";

/** 当前分段：主机账号 / SSH 密钥库（可由 ?tab=key 直达） */
const tab = ref<TabKey>(route.query.tab === "key" ? "key" : "account");

/** 版式持久化键 */
const MODE_STORE = "hostaccount-mode";

/** 四个版式的元信息（顺序即切换条顺序） */
const MODES: Array<{ key: ModeKey; label: string; icon: string; desc: string }> = [
  { key: "roster", label: "名册", icon: "Notebook", desc: "左选账号，右看凭证与能登哪些机器" },
  { key: "matrix", label: "矩阵", icon: "Grid", desc: "行是账号、列是主机，格子点一下即绑 / 解绑" },
  { key: "wall", label: "工牌墙", icon: "Postcard", desc: "一个账号一张工牌，按认证方式着色" },
  { key: "ledger", label: "台账", icon: "Tickets", desc: "密集一行一条，适合账号多时扫读与批量清理" },
];

/**
 * 读回上次使用的版式。
 *
 * <p>非法旧值一律收敛到「名册」：localStorage 里可能是上一版遗留的键，
 * 直接信任会让页面开成一片空白。</p>
 *
 * @returns 合法版式键
 */
function readMode(): ModeKey {
  try {
    const v = localStorage.getItem(MODE_STORE);
    if (v && MODES.some((m) => m.key === v)) return v as ModeKey;
  } catch {
    /* 隐私模式下 localStorage 会抛，忽略 */
  }
  return "roster";
}

const mode = ref<ModeKey>(readMode());

/**
 * 切换版式并记住。
 *
 * @param key 目标版式
 */
function setMode(key: ModeKey): void {
  mode.value = key;
  try {
    localStorage.setItem(MODE_STORE, key);
  } catch {
    /* 忽略写入失败 */
  }
}

/** 主机过滤命中时显示的主机（用于页头的条件胶囊） */
const hostFilterHost = computed<HaHost | null>(() =>
  hostFilterId.value != null ? hostById.value[hostFilterId.value] ?? null : null,
);

/* ==================== 取数 ==================== */

/**
 * 拉全部数据。
 *
 * <p>绑定关系没有「一次查全部」的接口，只能按主机逐个查；并发发出去后聚合成
 * {@code identityId → hostId[]}，避免每渲染一行就发一次请求。</p>
 */
async function load(): Promise<void> {
  const sequence = ++loadSequence;
  loading.value = true;
  loadErrors.value = [];
  try {
    const [idResult, keyResult, hostResult] = await Promise.allSettled([
      getIdentities(),
      getKeys(),
      queryHosts(),
    ]);
    if (sequence !== loadSequence) return;
    const failures: string[] = [];
    if (idResult.status === "fulfilled") identities.value = (idResult.value ?? []) as IdentityRow[];
    else failures.push(`账号读取失败：${String(idResult.reason?.message ?? idResult.reason)}`);
    if (keyResult.status === "fulfilled") keys.value = (keyResult.value ?? []) as KeyRow[];
    else failures.push(`密钥读取失败：${String(keyResult.reason?.message ?? keyResult.reason)}`);
    if (hostResult.status === "fulfilled") hosts.value = ((hostResult.value ?? []) as HostRow[]).map((h) => ({
      id: h.id,
      name: h.serverHostName ?? `#${h.id}`,
      address: h.serverHostAddress ?? "",
      port: h.serverHostPort ?? 22,
      online: h.serverHostOnline === 1,
      osType: h.serverHostOsType ?? "",
    }));
    else {
      unknownHostIds.value = hosts.value.map((h) => h.id);
      failures.push(`主机读取失败：${String(hostResult.reason?.message ?? hostResult.reason)}`);
    }
    loadErrors.value = failures;
    if (hostResult.status === "fulfilled") await loadBinds(sequence);
    if (sequence !== loadSequence) return;
    selectedIds.value = selectedIds.value.filter((id) => identities.value.some((a) => a.id === id));
    // 从主机资产右键「主机账号」进来时带 hostId：落地只显示这台机器的账号
    const qid = Number(route.query.hostId ?? 0);
    if (qid && hosts.value.some((h) => h.id === qid)) hostFilterId.value = qid;
  } catch (e) {
    message.error(`加载失败: ${String((e as Error)?.message ?? e)}`);
  } finally {
    if (sequence === loadSequence) loading.value = false;
  }
}

/** 重新聚合全部绑定关系 */
async function loadBinds(sequence = loadSequence): Promise<void> {
  const map: Record<number, number[]> = {};
  const results = await Promise.all(
    hosts.value.map(async (h) => {
      try {
        const ids = ((await listBoundIdentities(h.id)) ?? []) as number[];
        return { hostId: h.id, identityIds: ids, failed: false };
      } catch {
        return { hostId: h.id, identityIds: [] as number[], failed: true };
      }
    }),
  );
  if (sequence !== loadSequence) return;
  unknownHostIds.value = results.filter((r) => r.failed).map((r) => r.hostId);
  if (unknownHostIds.value.length) loadErrors.value.push(`${unknownHostIds.value.length} 台主机的绑定关系读取失败，请刷新后再操作。`);
  for (const r of results) {
    for (const id of r.identityIds) (map[id] ??= []).push(r.hostId);
  }
  bindCache.value = map;
}

onMounted(load);

/* ==================== 合并视图 ==================== */

/** 主机主键 → 主机（详情与矩阵列头都要用） */
const hostById = computed<Record<number, HaHost>>(() => {
  const m: Record<number, HaHost> = {};
  for (const h of hosts.value) m[h.id] = h;
  return m;
});

/** 密钥主键 → 密钥行 */
const keyById = computed<Record<number, KeyRow>>(() => {
  const m: Record<number, KeyRow> = {};
  for (const k of keys.value) m[k.id] = k;
  return m;
});

/** 账号合并视图：身份 + 引用密钥 + 绑定主机 */
const accounts = computed<HaAccount[]>(() =>
  identities.value.map((i) => {
    const key = i.serverIdentityKeyId != null ? keyById.value[i.serverIdentityKeyId] : undefined;
    const type = i.serverIdentityAuthType ?? "";
    return {
      id: i.id,
      name: i.serverIdentityName ?? `#${i.id}`,
      authType: type,
      authLabel: authLabelOf(type),
      username: i.serverIdentityUsername ?? "",
      keyId: i.serverIdentityKeyId ?? null,
      keyName: key?.serverKeyName ?? (i.serverIdentityKeyId != null ? `#${i.serverIdentityKeyId}` : ""),
      keyType: key?.serverKeyType ?? "",
      keyFp: keyFingerprint(key?.serverKeyPublicKey),
      remark: i.serverIdentityRemark ?? "",
      hostIds: bindCache.value[i.id] ?? [],
    };
  }),
);

/** 某账号绑定的主机对象列表 */
function boundHostsOf(a: HaAccount): HaHost[] {
  return a.hostIds.map((id) => hostById.value[id]).filter(Boolean);
}

function boundHostNames(a: HaAccount): string {
  return boundHostsOf(a).map((h) => h.name).join('、');
}

const rsaKeyCount = computed(() => keys.value.filter((k) => (k.serverKeyType ?? 'RSA') === 'RSA').length);

/** 聚合口径 */
const stats = computed(() => {
  const list = accounts.value;
  const hostLogin = list.filter((a) => {
    const t = normAuth(a.authType);
    return t === "PASSWORD" || t === "PUBLIC_KEY" || t === "SSH_AGENT" || t === "NONE";
  }).length;
  const publicKey = list.filter((a) => normAuth(a.authType) === "PUBLIC_KEY").length;
  const bound = list.filter((a) => a.hostIds.length > 0).length;
  const refIds = new Set(list.filter((a) => a.keyId != null).map((a) => a.keyId as number));
  return {
    total: list.length,
    hostLogin,
    publicKey,
    generic: list.length - hostLogin,
    bound,
    unbound: list.length - bound,
    keys: keys.value.length,
    keyRefs: refIds.size,
  };
});

/** 密钥被引用的次数（按 identity 引用关系反查） */
function keyRefCountOf(keyId: number): number {
  return identities.value.filter((i) => i.serverIdentityKeyId === keyId).length;
}

/* ==================== 筛选 ==================== */

/** 关键词（名称 / 登录用户 / 备注 / 绑定主机名） */
const keyword = ref("");
/** 认证方式分组筛选：空 = 全部 */
const groupFilter = ref<"" | "password" | "key" | "generic">("");
/** 只看未绑定 */
const unboundOnly = ref(false);
/**
 * 只看某台主机的账号（从主机资产右键「主机账号」带 ?hostId= 进来）。
 *
 * <p>null 表示不限主机。落地时用它把关键词填成主机名，用户一眼看得出
 * 「这是这台机器的账号」，清掉关键词即可回到全量。</p>
 */
const hostFilterId = ref<number | null>(null);

/** 命中关键词的账号（矩阵 / 工牌墙 / 台账共用） */
const filtered = computed<HaAccount[]>(() => {
  const kw = keyword.value.trim().toLowerCase();
  return accounts.value.filter((a) => {
    if (hostFilterId.value != null && !a.hostIds.includes(hostFilterId.value)) return false;
    if (groupFilter.value && authGroupOf(a.authType) !== groupFilter.value) return false;
    if (unboundOnly.value && a.hostIds.length > 0) return false;
    if (!kw) return true;
    const hostNames = boundHostsOf(a).map((h) => `${h.name} ${h.address}`).join(" ");
    return (
      a.name.toLowerCase().includes(kw) ||
      a.username.toLowerCase().includes(kw) ||
      a.remark.toLowerCase().includes(kw) ||
      a.keyName.toLowerCase().includes(kw) ||
      hostNames.toLowerCase().includes(kw)
    );
  });
});

/** 三个分组的计数（筛选胶囊用） */
const groupCounts = computed(() => {
  const c = { password: 0, key: 0, generic: 0 };
  for (const a of accounts.value) c[authGroupOf(a.authType)] += 1;
  return c;
});

/* ==================== 名册档位：选中与分组 ==================== */

/** 名册档位当前选中的账号 */
const pickedId = ref<number | null>(null);

/** 名册档位当前选中账号（被筛掉时自动落到第一条） */
const picked = computed<HaAccount | null>(() => {
  const list = filtered.value;
  if (!list.length) return null;
  return list.find((a) => a.id === pickedId.value) ?? list[0]!;
});

/**
 * 选中一个账号。
 *
 * @param a 目标账号
 */
function pick(a: HaAccount): void {
  pickedId.value = a.id;
}

/** 名册档位左侧列表：按认证方式分组，组内按名称排序 */
const rosterGroups = computed(() => {
  const buckets: Record<"password" | "key" | "generic", HaAccount[]> = { password: [], key: [], generic: [] };
  for (const a of filtered.value) buckets[authGroupOf(a.authType)].push(a);
  return (["password", "key", "generic"] as const)
    .filter((g) => buckets[g].length > 0)
    .map((g) => ({
      key: g,
      label: AUTH_GROUP_LABEL[g],
      tone: g === "password" ? "a-info" : g === "key" ? "a-warn" : "a-mute",
      items: buckets[g].slice().sort((x, y) => x.name.localeCompare(y.name)),
    }));
});

/* ==================== 多选（台账档位） ==================== */

const selectedIds = ref<number[]>([]);

/**
 * 勾选 / 取消勾选。
 *
 * @param id 账号主键
 */
function toggleSelect(id: number): void {
  const i = selectedIds.value.indexOf(id);
  if (i >= 0) selectedIds.value.splice(i, 1);
  else selectedIds.value.push(id);
}

/** 当前筛选结果是否已全选 */
const allSelected = computed(
  () => filtered.value.length > 0 && filtered.value.every((a) => selectedIds.value.includes(a.id)),
);

/** 全选 / 全不选当前筛选结果 */
function toggleSelectAll(): void {
  if (allSelected.value) selectedIds.value = [];
  else selectedIds.value = filtered.value.map((a) => a.id);
}

/* ==================== 写操作 ==================== */

/**
 * 绑定 / 解绑（矩阵格子、名册详情、绑定弹窗共用）。
 *
 * <p>成功后只改本地缓存，不重新拉全表：格子是高频操作，每次重查所有主机的绑定
 * 会让点一下要等一秒。失败则什么都不动，界面不会显示一个假的绑定。</p>
 *
 * @param accountId 账号主键
 * @param hostId    主机主键
 * @param bind      true 绑定，false 解绑
 */
async function setBind(accountId: number, hostId: number, bind: boolean): Promise<void> {
  const pendingKey = `${accountId}:${hostId}`;
  if (loading.value || bindingPending.value.has(pendingKey) || unknownHostIds.value.includes(hostId)) return;
  bindingPending.value.add(pendingKey);
  try {
    if (bind) await bindIdentity(hostId, accountId);
    else await unbindIdentity(hostId, accountId);
    const cur = bindCache.value[accountId] ?? [];
    bindCache.value = {
      ...bindCache.value,
      [accountId]: bind ? [...new Set([...cur, hostId])] : cur.filter((id) => id !== hostId),
    };
    message.success(bind ? "已绑定" : "已解绑");
  } catch (e) {
    message.error(String((e as Error)?.message ?? e));
  } finally {
    bindingPending.value.delete(pendingKey);
  }
}

/**
 * 矩阵格子点击：已绑则解绑，未绑则绑定。
 *
 * @param a 账号
 * @param h 主机
 */
async function toggleBindCell(a: HaAccount, h: HaHost): Promise<void> {
  await setBind(a.id, h.id, !a.hostIds.includes(h.id));
}

/** 复制登录用户名 */
async function copyUsername(a: HaAccount): Promise<void> {
  try {
    await navigator.clipboard.writeText(a.username);
    message.success("用户名已复制");
  } catch {
    message.info(a.username);
  }
}

/**
 * 跳到主机资产里的这台机器。
 *
 * @param h 主机
 */
function openHost(h: HaHost): void {
  router.push(`/host/${h.id}`);
}

/**
 * 删除一个账号。
 *
 * @param a 账号
 */
async function remove(a: HaAccount): Promise<void> {
  try { await message.confirm(`删除账号「${a.name}」？绑定关系会一并解除`, "删除确认", "确定", "取消", "warning"); }
  catch { return; }
  try {
    await delIdentity(a.id);
    message.success("已删除");
    await load();
  } catch (e) {
    message.error(String((e as Error)?.message ?? e));
  }
}

/** 批量删除当前选中的账号 */
async function batchDelete(): Promise<void> {
  const ids = selectedIds.value.slice();
  if (!ids.length) return;
  try { await message.confirm(`删除选中的 ${ids.length} 个账号？`, "批量删除", "确定", "取消", "warning"); }
  catch { return; }
  let ok = 0;
  for (const id of ids) {
    try {
      await delIdentity(id);
      ok += 1;
    } catch (e) {
      console.error("删除失败:", e);
    }
  }
  message.success(`删除 ${ok}/${ids.length} 条`);
  selectedIds.value = [];
  await load();
}

/** 导出当前筛选结果为 CSV（含绑定主机，便于交接） */
function exportCsv(): void {
  const rows = filtered.value;
  if (!rows.length) {
    message.warning("没有可导出的数据");
    return;
  }
  const head = ["名称", "认证方式", "登录用户", "引用密钥", "绑定主机", "备注"];
  const body = rows.map((a) => [
    a.name,
    a.authLabel,
    a.username,
    a.keyName,
    boundHostsOf(a).map((h) => h.name).join(" / "),
    a.remark,
  ]);
  const csv = [head, ...body]
    .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
    .join("\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `主机账号-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
  message.success(`已导出 ${rows.length} 条`);
}

/* ==================== 账号表单 ==================== */

const AUTH_TYPE_OPTIONS = [
  { value: "PASSWORD", label: "密码登录", group: "主机登录" },
  { value: "PUBLIC_KEY", label: "公钥登录", group: "主机登录" },
  { value: "SSH_AGENT", label: "ssh-agent", group: "主机登录" },
  { value: "NONE", label: "免密登录", group: "主机登录" },
  { value: "MAILBOX", label: "邮箱账号", group: "通用凭据" },
  { value: "TOKEN", label: "Token", group: "通用凭据" },
  { value: "API_KEY", label: "API Key", group: "通用凭据" },
  { value: "OAUTH2", label: "OAuth 2.0", group: "通用凭据" },
  { value: "COOKIE", label: "Cookie", group: "通用凭据" },
  { value: "ACCOUNT", label: "账号密码", group: "通用凭据" },
];

const formVisible = ref(false);
useDialogPrerender(formVisible);
const formSaving = ref(false);
const editingId = ref<number | null>(null);
const form = ref<{
  serverIdentityName: string;
  serverIdentityAuthType: string;
  serverIdentityUsername: string;
  serverIdentityPassword: string;
  serverIdentityKeyId: number | null;
  serverIdentityRemark: string;
}>({
  serverIdentityName: "",
  serverIdentityAuthType: "PASSWORD",
  serverIdentityUsername: "",
  serverIdentityPassword: "",
  serverIdentityKeyId: null,
  serverIdentityRemark: "",
});

/** 可引用的密钥下拉项 */
const keyOptions = computed(() =>
  keys.value.map((k) => ({ label: `${k.serverKeyName}（${k.serverKeyType ?? "RSA"}）`, value: k.id })),
);

/** 表单只表达接口已有的凭据字段，类型约束由服务端判定。 */
const secretLabel = computed(() => {
  switch (normAuth(form.value.serverIdentityAuthType)) {
    case "PUBLIC_KEY":
    case "SSH_AGENT":
    case "NONE": return "";
    case "MAILBOX": return "IMAP 授权码";
    case "TOKEN": return "Token";
    case "API_KEY": return "API Key";
    case "OAUTH2": return "OAuth 凭据";
    case "COOKIE": return "Cookie";
    default: return "登录密码 / 凭据";
  }
});

/** 打开新增弹窗 */
function openAdd(): void {
  editingId.value = null;
  form.value = {
    serverIdentityName: "",
    serverIdentityAuthType: "PASSWORD",
    serverIdentityUsername: "",
    serverIdentityPassword: "",
    serverIdentityKeyId: null,
    serverIdentityRemark: "",
  };
  formVisible.value = true;
}

/**
 * 打开编辑弹窗（口令不回显，留空表示不修改）。
 *
 * @param a 账号
 */
function openEdit(a: HaAccount): void {
  editingId.value = a.id;
  form.value = {
    serverIdentityName: a.name,
    serverIdentityAuthType: a.authType,
    serverIdentityUsername: a.username,
    serverIdentityPassword: "",
    serverIdentityKeyId: a.keyId,
    serverIdentityRemark: a.remark,
  };
  formVisible.value = true;
}

/** 保存账号 */
async function submitForm(): Promise<void> {
  if (!form.value.serverIdentityName.trim()) {
    message.warning("请输入账号名称");
    return;
  }
  if (!form.value.serverIdentityUsername.trim()) {
    message.warning("请输入登录用户名");
    return;
  }
  formSaving.value = true;
  try {
    await saveIdentity(editingId.value, {
      ...form.value,
      serverIdentityPassword: form.value.serverIdentityPassword || undefined,
    });
    message.success(editingId.value != null ? "账号已更新" : "账号已创建");
    formVisible.value = false;
    await load();
  } catch (e) {
    message.error(String((e as Error)?.message ?? e));
  } finally {
    formSaving.value = false;
  }
}

/* ==================== 绑定弹窗 ==================== */

const bindVisible = ref(false);
const bindKeyword = ref("");
useDialogPrerender(bindVisible);
const bindTarget = ref<HaAccount | null>(null);

/** 绑定弹窗：已绑 / 可绑两组 */
const bindBound = computed<HaHost[]>(() => (bindTarget.value ? boundHostsOf(bindTarget.value).filter(matchesBindHost) : []));
const bindAvailable = computed<HaHost[]>(() => {
  const bound = new Set(bindTarget.value?.hostIds ?? []);
  return hosts.value.filter((h) => !bound.has(h.id) && matchesBindHost(h));
});

function matchesBindHost(h: HaHost): boolean {
  return `${h.name} ${h.address} ${h.osType}`.toLowerCase().includes(bindKeyword.value.trim().toLowerCase());
}

function bindBusy(accountId: number, hostId: number): boolean {
  return loading.value || unknownHostIds.value.includes(hostId) || bindingPending.value.has(`${accountId}:${hostId}`);
}

/**
 * 打开绑定弹窗。
 *
 * @param a 账号
 */
function openBind(a: HaAccount): void {
  bindTarget.value = a;
  bindKeyword.value = "";
  bindVisible.value = true;
}

/**
 * 弹窗内绑定 / 解绑（绑定后目标账号要重新取一遍，弹窗两组才跟着动）。
 *
 * @param h    主机
 * @param bind true 绑定，false 解绑
 */
async function bindInDialog(h: HaHost, bind: boolean): Promise<void> {
  const target = bindTarget.value;
  if (!target) return;
  await setBind(target.id, h.id, bind);
  // accounts 是 computed，重新取一次当前对象即可拿到最新 hostIds
  bindTarget.value = accounts.value.find((a) => a.id === target.id) ?? target;
}

/* ==================== 邮箱（MAILBOX 账号） ==================== */

interface MailItem {
  id?: string;
  subject?: string;
  from?: string;
  date?: string;
  snippet?: string;
  content?: string;
  size?: number;
}

const mailVisible = ref(false);
const mailTarget = ref<HaAccount | null>(null);
const mailLoading = ref(false);
const mailError = ref("");
const mailBodyLoading = ref(false);
let mailboxSequence = 0;
let mailBodySequence = 0;
const mails = ref<MailItem[]>([]);
const activeMailIndex = ref(-1);
const activeMail = computed(() => (activeMailIndex.value >= 0 ? mails.value[activeMailIndex.value] ?? null : null));

/** 发件人短名 */
function mailFromShort(from: string | undefined): string {
  if (!from) return "未知发件人";
  const m = from.match(/^([^<@]+@[^>]+)/);
  return (m?.[1] ?? from).slice(0, 24);
}

/** 邮件时间（截到分钟） */
function mailDate(d: string | undefined): string {
  return d ? d.slice(0, 16).replace("T", " ") : "";
}

/**
 * 打开收件箱。
 *
 * @param a 邮箱账号
 */
async function openMail(a: HaAccount): Promise<void> {
  const sequence = ++mailboxSequence;
  mailBodySequence += 1;
  mailTarget.value = a;
  mailVisible.value = true;
  activeMailIndex.value = -1;
  mailLoading.value = true;
  mailError.value = "";
  mails.value = [];
  mailBodyLoading.value = false;
  try {
    const result = ((await listMailbox(a.id, "INBOX", 20)) ?? []) as MailItem[];
    if (sequence === mailboxSequence) mails.value = result;
  } catch (e) {
    if (sequence === mailboxSequence) mailError.value = `加载邮件失败：${String((e as Error)?.message ?? e)}`;
  } finally {
    if (sequence === mailboxSequence) mailLoading.value = false;
  }
}

/**
 * 选中邮件并拉正文。
 *
 * @param m   邮件
 * @param idx 下标
 */
async function selectMail(m: MailItem, idx: number): Promise<void> {
  activeMailIndex.value = idx;
  if (!mailTarget.value) return;
  const sequence = ++mailBodySequence;
  const targetId = mailTarget.value.id;
  mailBodyLoading.value = true;
  try {
    const d = await getMailboxMessage(targetId, "INBOX", m.subject);
    if (sequence !== mailBodySequence || targetId !== mailTarget.value?.id) return;
    mails.value[idx] = {
      ...mails.value[idx],
      content: typeof d === "string" ? d : JSON.stringify(d ?? "", null, 2),
    };
    mails.value = [...mails.value];
  } catch (e) {
    if (sequence !== mailBodySequence || targetId !== mailTarget.value?.id) return;
    mails.value[idx] = { ...mails.value[idx], content: `读取正文失败: ${String((e as Error)?.message ?? e)}` };
    mails.value = [...mails.value];
  } finally {
    if (sequence === mailBodySequence) mailBodyLoading.value = false;
  }
}

/* ==================== 密钥库 ==================== */

const keyFormVisible = ref(false);
useDialogPrerender(keyFormVisible);
const keySaving = ref(false);
const editingKeyId = ref<number | null>(null);
/** 本次是「生成密钥对」而不是手工录入 */
const isGenerate = ref(false);
const keyForm = ref<{
  serverKeyName: string;
  serverKeyType: string;
  serverKeyPublicKey: string;
  serverKeyPrivateKey: string;
  serverKeyPassword: string;
  serverKeyRemark: string;
}>({
  serverKeyName: "",
  serverKeyType: "RSA",
  serverKeyPublicKey: "",
  serverKeyPrivateKey: "",
  serverKeyPassword: "",
  serverKeyRemark: "",
});

const KEY_TYPE_OPTIONS = [
  { label: "RSA (4096 位)", value: "RSA" },
  { label: "ED25519", value: "ED25519" },
  { label: "ECDSA (P-256)", value: "ECDSA" },
];

const keyKeyword = ref("");
const pickedKeyId = ref<number | null>(null);
const filteredKeys = computed(() => keys.value.filter((k) =>
  `${k.serverKeyName} ${k.serverKeyType ?? "RSA"} ${k.serverKeyRemark ?? ""}`.toLowerCase().includes(keyKeyword.value.trim().toLowerCase()),
));
const pickedKey = computed(() => filteredKeys.value.find((k) => k.id === pickedKeyId.value) ?? filteredKeys.value[0] ?? null);
const pickedKeyAccounts = computed(() => accounts.value.filter((a) => a.keyId === pickedKey.value?.id));

function revealAccount(a: HaAccount): void {
  keyword.value = "";
  groupFilter.value = "";
  unboundOnly.value = false;
  hostFilterId.value = null;
  pickedId.value = a.id;
  setMode("roster");
  tab.value = "account";
}

function authIcon(type: string): string {
  if (authGroupOf(type) === "key") return "Key";
  if (normAuth(type) === "MAILBOX") return "Message";
  return authGroupOf(type) === "password" ? "Lock" : "Ticket";
}

function clearFilters(): void {
  keyword.value = "";
  groupFilter.value = "";
  unboundOnly.value = false;
  hostFilterId.value = null;
}

/** 密钥空表单 */
function emptyKeyForm(): typeof keyForm.value {
  return {
    serverKeyName: "",
    serverKeyType: "RSA",
    serverKeyPublicKey: "",
    serverKeyPrivateKey: "",
    serverKeyPassword: "",
    serverKeyRemark: "",
  };
}

/** 生成密钥对 */
function openKeyGenerate(): void {
  editingKeyId.value = null;
  isGenerate.value = true;
  keyForm.value = emptyKeyForm();
  keyFormVisible.value = true;
}

/** 手工录入密钥 */
function openKeyManual(): void {
  editingKeyId.value = null;
  isGenerate.value = false;
  keyForm.value = emptyKeyForm();
  keyFormVisible.value = true;
}

/**
 * 编辑密钥（私钥与口令不回显）。
 *
 * @param k 密钥
 */
function openKeyEdit(k: KeyRow): void {
  editingKeyId.value = k.id;
  isGenerate.value = false;
  keyForm.value = {
    ...emptyKeyForm(),
    serverKeyName: k.serverKeyName,
    serverKeyType: k.serverKeyType || "RSA",
    serverKeyPublicKey: k.serverKeyPublicKey ?? "",
    serverKeyRemark: k.serverKeyRemark ?? "",
  };
  keyFormVisible.value = true;
}

/** 保存密钥 */
async function submitKey(): Promise<void> {
  if (!keyForm.value.serverKeyName.trim()) {
    message.warning("请输入密钥名称");
    return;
  }
  keySaving.value = true;
  try {
    await saveKey(editingKeyId.value, {
      serverKeyName: keyForm.value.serverKeyName.trim(),
      serverKeyType: keyForm.value.serverKeyType,
      serverKeyPublicKey: keyForm.value.serverKeyPublicKey || undefined,
      serverKeyPrivateKey: keyForm.value.serverKeyPrivateKey || undefined,
      serverKeyPassword: keyForm.value.serverKeyPassword || undefined,
      serverKeyRemark: keyForm.value.serverKeyRemark,
    });
    message.success(editingKeyId.value != null ? "密钥已更新" : "密钥已创建");
    keyFormVisible.value = false;
    await load();
  } catch (e) {
    message.error(String((e as Error)?.message ?? e));
  } finally {
    keySaving.value = false;
  }
}

/** 生成密钥对并入库 */
async function generateKey(): Promise<void> {
  if (!keyForm.value.serverKeyName.trim()) {
    message.warning("请输入密钥名称");
    return;
  }
  keySaving.value = true;
  try {
    await generateKeyPair(
      keyForm.value.serverKeyName.trim(),
      keyForm.value.serverKeyType,
      keyForm.value.serverKeyPassword || undefined,
      keyForm.value.serverKeyRemark,
    );
    message.success("密钥对已生成并保存");
    keyFormVisible.value = false;
    await load();
  } catch (e) {
    message.error(`生成失败: ${String((e as Error)?.message ?? e)}`);
  } finally {
    keySaving.value = false;
  }
}

/**
 * 删除密钥。
 *
 * @param k 密钥
 */
async function removeKey(k: KeyRow): Promise<void> {
  const refs = keyRefCountOf(k.id);
  try { await message.confirm(
    refs
      ? `有 ${refs} 个账号引用密钥「${k.serverKeyName}」。服务端会校验引用关系，仍尝试删除？`
      : `删除密钥「${k.serverKeyName}」？`,
    "删除确认",
    "确定",
    "取消",
    "warning",
  ); } catch { return; }
  try {
    await delKey(k.id);
    message.success("已删除");
    await load();
  } catch (e) {
    message.error(String((e as Error)?.message ?? e));
  }
}

/**
 * 下载公钥。
 *
 * <p>后端约定私钥与口令永不出现在响应体里，所以只提供公钥导出。</p>
 *
 * @param k 密钥
 */
function downloadPublicKey(k: KeyRow): void {
  const content = k.serverKeyPublicKey ?? "";
  if (!content) {
    message.warning("该密钥暂无公钥内容");
    return;
  }
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${k.serverKeyName}.pub`;
  a.click();
  URL.revokeObjectURL(a.href);
}

/* ==================== 渲染小工具 ==================== */

/**
 * 主机短名（矩阵列头用，避免一列被长名撑开）。
 *
 * @param name 主机名
 * @returns 截断后的短名
 */
function shortHost(name: string): string {
  return name.length > 9 ? `${name.slice(0, 8)}…` : name;
}

/**
 * 是否邮箱账号（历史数据里类型大小写不一致，模板里不能直接比较）。
 *
 * @param a 账号
 * @returns true 表示可打开收件箱
 */
function isMailbox(a: HaAccount): boolean {
  return normAuth(a.authType) === "MAILBOX";
}
</script>

<template>
  <div class="ha" :class="{ 'ha--embedded': props.hostId != null }" :aria-busy="loading">
    <!-- ==================== 页头：分段 + 版式 + 操作 ==================== -->
    <div class="ha-head">
      <div class="ha-seg">
        <button
          type="button"
          class="ha-seg__btn"
          :class="{ 'is-active': tab === 'account' }"
          @click="tab = 'account'"
        >
          <ReIcon name="User" :size="14" />主机账号<span class="ha-seg__n">{{ stats.total }}</span>
        </button>
        <button
          type="button"
          class="ha-seg__btn"
          :class="{ 'is-active': tab === 'key' }"
          @click="tab = 'key'"
        >
          <ReIcon name="Key" :size="14" />SSH 密钥库<span class="ha-seg__n">{{ stats.keys }}</span>
        </button>
      </div>

      <div v-if="tab === 'account'" class="ha-modes">
        <button
          v-for="m in MODES"
          :key="m.key"
          type="button"
          class="ha-mode"
          :class="{ 'is-active': mode === m.key }"
          :title="m.desc"
          @click="setMode(m.key)"
        >
          <ReIcon :name="m.icon" :size="12" />{{ m.label }}
        </button>
      </div>

      <!-- 从主机资产右键带 hostId 进来：明确写出「只看这台机器的账号」，可一键清掉 -->
      <button
        v-if="hostFilterHost"
        type="button"
        class="ha-chip is-active"
        :title="`只显示与 ${hostFilterHost.name} 有绑定关系的账号，点击查看全部`"
        @click="hostFilterId = null"
      >
        <ReIcon name="Monitor" :size="11" />{{ hostFilterHost.name }} ×
      </button>

      <span class="ha-spacer" />

      <div class="ha-acts">
        <template v-if="tab === 'account'">
          <ReButton icon="Plus" layout="square" type="primary" tip="新增账号" aria-label="新增账号" @click="openAdd" />
          <ReButton icon="Download" layout="square" tip="导出当前筛选结果" aria-label="导出当前筛选结果" @click="exportCsv" />
        </template>
        <template v-else>
          <ReButton icon="MagicStick" layout="square" tip="生成密钥对" aria-label="生成密钥对" @click="openKeyGenerate" />
          <ReButton icon="Plus" layout="square" type="primary" tip="手工录入密钥" aria-label="手工录入密钥" @click="openKeyManual" />
        </template>
        <ReButton icon="RefreshRight" layout="square" tip="刷新" aria-label="刷新主机账号" :loading="loading" @click="load" />
      </div>
    </div>

    <div v-if="loadErrors.length" class="ha-error" role="alert">
      <ReIcon name="Warning" :size="16" />
      <span>{{ loadErrors.join('；') }}</span>
      <ReButton layout="square" icon="RefreshRight" tip="重新读取账号资料" :loading="loading" @click="load" />
    </div>

    <div v-if="tab === 'account'" class="ha-filters">
      <ReInput v-model="keyword" aria-label="筛选主机账号" placeholder="搜索名称、用户、密钥、主机" clearable class="ha-filter-search" />
      <div class="ha-filter-types" aria-label="认证方式筛选">
        <button type="button" class="ha-chip" :class="{ 'is-active': !groupFilter }" @click="groupFilter = ''">全部 {{ stats.total }}</button>
        <button v-for="g in (['password', 'key', 'generic'] as const)" :key="g" type="button" class="ha-chip" :class="{ 'is-active': groupFilter === g }" @click="groupFilter = groupFilter === g ? '' : g">
          {{ AUTH_GROUP_LABEL[g] }} <b>{{ groupCounts[g] }}</b>
        </button>
      </div>
      <button type="button" class="ha-chip" :class="{ 'is-active': unboundOnly }" :disabled="unknownHostIds.length > 0" @click="unboundOnly = !unboundOnly">{{ unknownHostIds.length ? '未绑定 · 待确认' : `未绑定 ${stats.unbound}` }}</button>
      <button v-if="contextHost" type="button" class="ha-chip" :class="{ 'is-active': hostFilterId === contextHost.id }" :disabled="unknownHostIds.includes(contextHost.id)" @click="hostFilterId = hostFilterId === contextHost.id ? null : contextHost.id"><ReIcon name="Monitor" :size="12" />当前主机</button>
    </div>

    <!-- ==================== 聚合条 ==================== -->
    <div v-if="tab === 'account'" class="ha-stats">
      <div class="ha-stat a-brand">
        <span class="ha-stat__v">{{ stats.total }}</span>
        <span class="ha-stat__k">账号总数</span>
      </div>
      <div class="ha-stat a-info">
        <span class="ha-stat__v">{{ stats.hostLogin }}</span>
        <span class="ha-stat__k">主机登录 <b>密码 / 免密 / agent {{ stats.hostLogin - stats.publicKey }}</b></span>
      </div>
      <div class="ha-stat a-warn">
        <span class="ha-stat__v">{{ stats.publicKey }}</span>
        <span class="ha-stat__k">公钥登录</span>
      </div>
      <div class="ha-stat a-mute">
        <span class="ha-stat__v">{{ stats.generic }}</span>
        <span class="ha-stat__k">通用凭据</span>
      </div>
      <div class="ha-stat a-ok">
        <span class="ha-stat__v">{{ stats.bound }}</span>
        <span class="ha-stat__k">已绑定凭据{{ unknownHostIds.length ? '（已知）' : '' }}</span>
      </div>
      <div class="ha-stat" :class="stats.unbound ? 'a-bad' : 'a-mute'">
        <span class="ha-stat__v">{{ unknownHostIds.length ? '—' : stats.unbound }}</span>
        <span class="ha-stat__k">{{ unknownHostIds.length ? '绑定待确认' : '未绑定' }}</span>
      </div>
    </div>
    <div v-else class="ha-stats ha-stats--keys">
      <div class="ha-stat a-brand">
        <span class="ha-stat__v">{{ stats.keys }}</span>
        <span class="ha-stat__k">密钥总数</span>
      </div>
      <div class="ha-stat a-warn">
        <span class="ha-stat__v">{{ rsaKeyCount }}</span>
        <span class="ha-stat__k">RSA</span>
      </div>
      <div class="ha-stat a-info">
        <span class="ha-stat__v">{{ keys.length - rsaKeyCount }}</span>
        <span class="ha-stat__k">其他类型</span>
      </div>
      <div class="ha-stat a-ok">
        <span class="ha-stat__v">{{ stats.keyRefs }}</span>
        <span class="ha-stat__k">已被账号引用</span>
      </div>
    </div>

    <!-- ==================== 分段一：主机账号 ==================== -->
    <template v-if="tab === 'account'">
      <div v-if="loading && !accounts.length" class="ha-loading">正在读取账号与绑定关系…</div>

      <!-- ---------- 版式 A：名册（左列表 + 右凭证卡） ---------- -->
      <div v-else-if="mode === 'roster'" class="ha-a">
        <aside class="ha-a__rail">
          <div class="ha-a__search ha-list-heading">
            <ReIcon name="Notebook" :size="15" /><b>登录凭据</b><span>{{ filtered.length }} 条</span>
          </div>
          <div class="ha-a__list">
            <div v-if="!filtered.length" class="ha-empty">
              <b>没有匹配的账号</b>
              <span>换个关键词，或点右上角「+」新增。</span>
              <ReButton @click="clearFilters">清空筛选</ReButton>
            </div>
            <template v-for="g in rosterGroups" :key="g.key">
              <div class="ha-a__ghead" :class="g.tone">
                <span class="ha-dot" />{{ g.label }}<b>{{ g.items.length }}</b>
              </div>
              <button
                v-for="a in g.items"
                :key="a.id"
                type="button"
                class="ha-a__row"
                :class="[authToneOf(a.authType), { 'is-active': picked?.id === a.id }]"
                :aria-pressed="picked?.id === a.id"
                @click="pick(a)"
              >
                <span class="ha-account-icon"><ReIcon :name="authIcon(a.authType)" :size="17" /></span>
                <span class="ha-a__row-main">
                  <span class="ha-a__row-name">{{ a.name }}</span>
                  <span class="ha-a__row-sub">{{ a.username || "未填登录用户" }}</span>
                </span>
                <span class="ha-a__row-n" :class="{ 'is-zero': !a.hostIds.length }">{{ unknownHostIds.length ? '—' : a.hostIds.length }}<small>{{ unknownHostIds.length ? '待确认' : '主机' }}</small></span>
              </button>
            </template>
          </div>
          <div class="ha-foot"><span>{{ filtered.length }} / {{ stats.total }} 个账号</span><span>按认证方式分组</span></div>
        </aside>

        <div class="ha-a__main">
          <div v-if="!picked" class="ha-panel" style="flex: 1">
            <div class="ha-empty ha-empty--workspace">
              <span class="ha-empty-icon"><ReIcon name="Lock" :size="38" /></span>
              <b>{{ accounts.length ? '当前筛选下没有凭据' : '建立主机的登录凭据' }}</b>
              <span>集中维护登录用户与认证方式，再将凭据绑定到对应主机。</span>
              <div class="ha-empty-steps"><span><ReIcon name="User" :size="15" />创建凭据</span><ReIcon name="ArrowRight" :size="13" /><span><ReIcon name="Key" :size="15" />选择认证方式</span><ReIcon name="ArrowRight" :size="13" /><span><ReIcon name="Monitor" :size="15" />绑定主机</span></div>
              <ReButton type="primary" icon="Plus" :show-text="true" @click="openAdd">新增账号</ReButton>
            </div>
          </div>

          <template v-else>
            <!-- 凭证卡：本版式的签名元素 -->
            <section class="ha-cred" :class="authToneOf(picked.authType)">
              <div class="ha-cred__band" />
              <div class="ha-cred__top">
                <span class="ha-cred__identity"><ReIcon :name="authIcon(picked.authType)" :size="25" /></span>
                <div style="flex: 1; min-width: 0">
                  <div class="ha-cred__name">{{ picked.name }}</div>
                  <div class="ha-cred__meta">
                    <span class="ha-pill">{{ picked.authLabel }}</span>
                    <span class="ha-pill ha-pill--plain">{{ unknownHostIds.length ? '已知 ' : '' }}{{ picked.hostIds.length }} 台主机</span>
                    <span v-if="!picked.hostIds.length" class="ha-pill ha-pill--plain">{{ unknownHostIds.length ? '绑定待确认' : '未绑定' }}</span>
                  </div>
                </div>
                <div class="ha-acts">
                  <ReButton layout="square" icon="CopyDocument" tip="复制登录用户名" aria-label="复制登录用户名" @click="copyUsername(picked)" />
                  <ReButton v-if="isMailbox(picked)" layout="square" icon="Message" tip="打开收件箱" aria-label="打开收件箱" @click="openMail(picked)" />
                  <ReButton layout="square" icon="Connection" tip="管理主机绑定" aria-label="管理主机绑定" @click="openBind(picked)" />
                  <ReButton layout="square" icon="EditPen" type="primary" tip="编辑当前账号" aria-label="编辑当前账号" @click="openEdit(picked)" />
                  <ReButton layout="square" icon="Delete" type="danger" tip="删除当前账号" aria-label="删除当前账号" @click="remove(picked)" />
                </div>
              </div>

              <div class="ha-cred__user">
                <ReIcon name="User" :size="17" /><span class="ha-cred__user-label">登录用户</span>
                <span class="ha-cred__user-val">{{ picked.username || "—" }}</span>
              </div>

              <div class="ha-cred__grid">
                <div class="ha-cred__cell">
                  <span class="ha-cred__k">认证方式</span>
                  <span class="ha-cred__v">{{ picked.authLabel }}（{{ picked.authType }}）</span>
                </div>
                <div class="ha-cred__cell">
                  <span class="ha-cred__k">引用密钥 · 公钥内容摘要</span>
                  <span v-if="picked.keyName" class="ha-cred__v">
                    {{ picked.keyName }}<span class="ha-dim"> · {{ picked.keyType || "RSA" }}</span>
                    <span v-if="picked.keyFp" class="ha-cred__fp ha-mono">{{ picked.keyFp }}</span>
                  </span>
                  <span v-else class="ha-cred__v ha-dim">未引用（口令登录或通用凭据）</span>
                </div>
                <div class="ha-cred__cell">
                  <span class="ha-cred__k">备注</span>
                  <span class="ha-cred__v">{{ picked.remark || "—" }}</span>
                </div>
                <div class="ha-cred__cell">
                  <span class="ha-cred__k">账号 ID</span>
                  <span class="ha-cred__v ha-mono">#{{ picked.id }}</span>
                </div>
              </div>
            </section>

            <!-- 能登哪些机器 -->
            <section class="ha-panel" style="flex: 1">
              <div class="ha-panel__head">
                <ReIcon name="Connection" :size="15" />已绑定主机 <b>{{ picked.hostIds.length }}</b>
                <span class="ha-spacer" />
                <button type="button" class="ha-btn" @click="openBind(picked)">
                  <ReIcon name="Plus" :size="11" />追加绑定
                </button>
              </div>
              <div class="ha-panel__body">
                <div v-if="!picked.hostIds.length" class="ha-empty">
                  <b>{{ unknownHostIds.length ? '绑定关系尚未确认' : '这个账号还没绑定主机' }}</b>
                  <span>{{ unknownHostIds.length ? '部分主机读取失败，请刷新后查看完整绑定关系。' : '绑定后，连接弹窗的「已绑定」分组里就能直接选到它。' }}</span>
                </div>
                <div v-else class="ha-hosts">
                  <div
                    v-for="h in boundHostsOf(picked)"
                    :key="h.id"
                    class="ha-host"
                  >
                    <i class="ha-host__dot" :class="h.online ? 'is-on' : 'is-off'" />
                    <button type="button" class="ha-host__link" :title="`查看 ${h.name} 主机详情`" @click="openHost(h)">{{ h.name }}</button>
                    <span class="ha-mono ha-dim">{{ h.address }}:{{ h.port }}</span>
                    <span class="ha-host__os">{{ h.online ? '在线' : '离线' }} · {{ h.osType || "未知系统" }}</span>
                    <ReButton layout="square" type="danger" icon="Close" :tip="`解除与 ${h.name} 的绑定`" :aria-label="`解除与 ${h.name} 的绑定`"
                      :disabled="bindBusy(picked.id, h.id)"
                      @click.stop="setBind(picked.id, h.id, false)"
                    />
                  </div>
                </div>
              </div>
              <div class="ha-foot"><span><ReIcon name="Lock" :size="12" />口令与私钥不回显</span><span>账号 #{{ picked.id }}</span></div>
            </section>
          </template>
        </div>
      </div>

      <!-- ---------- 版式 B：绑定矩阵 ---------- -->
      <div v-else-if="mode === 'matrix'" class="ha-b">
        <div v-if="!hosts.length" class="ha-empty">
          <b>还没有主机</b>
          <span>矩阵的行是账号、列是主机，先到「主机资产」新增主机。</span>
        </div>
        <div v-else-if="!filtered.length" class="ha-empty">
          <b>没有匹配的账号</b>
          <span>换个关键词再试。</span>
        </div>
        <template v-else>
          <div
            class="ha-b__grid"
            :style="{ gridTemplateColumns: `minmax(150px, 210px) repeat(${hosts.length}, minmax(52px, 1fr))` }"
          >
            <div class="ha-b__corner">账号 ＼ 主机</div>
            <div v-for="h in hosts" :key="h.id" class="ha-b__hcol" :title="`${h.name} · ${h.address}:${h.port}`">
              <i class="ha-b__hdot" :class="h.online ? 'is-on' : 'is-off'" />
              <span class="ha-ellipsis">{{ shortHost(h.name) }}</span>
            </div>

            <template v-for="a in filtered" :key="a.id">
              <div
                class="ha-b__rhead"
                :class="{ 'is-active': pickedId === a.id }"
                :title="`${a.name} · ${a.authLabel} · ${a.username}${a.remark ? ` · ${a.remark}` : ''}${a.keyName ? ` · 密钥 ${a.keyName}` : ''}`"
                @click="pickedId = a.id"
              >
                <span class="ha-dot" :class="authToneOf(a.authType)" />
                <span class="ha-b__rmain">
                  <span class="ha-b__rname">{{ a.name }}</span>
                  <span class="ha-b__ruser">{{ a.username }}</span>
                </span>
                <span class="ha-b__rn">{{ a.hostIds.length }}</span>
              </div>
              <button
                v-for="h in hosts"
                :key="`${a.id}-${h.id}`"
                type="button"
                class="ha-b__cell"
                :class="[authToneOf(a.authType), { 'is-bound': a.hostIds.includes(h.id) }]"
                :disabled="bindBusy(a.id, h.id)"
                :aria-pressed="a.hostIds.includes(h.id)"
                :title="`${a.name} ${a.hostIds.includes(h.id) ? '已绑定' : '未绑定'} ${h.name}，点击${a.hostIds.includes(h.id) ? '解绑' : '绑定'}`"
                @click="toggleBindCell(a, h)"
              >
                <ReIcon v-if="unknownHostIds.includes(h.id)" name="QuestionFilled" :size="12" />
                <ReIcon v-else-if="a.hostIds.includes(h.id)" name="Check" :size="12" />
                <span v-else>·</span>
              </button>
            </template>
          </div>

          <div class="ha-b__legend">
            <span><i class="ha-b__swatch is-on" />已绑定</span>
            <span><i class="ha-b__swatch" />未绑定</span>
            <span>行色 = 认证方式 · 点击格子直接绑 / 解绑</span>
            <span class="ha-spacer" />
            <span>{{ filtered.length }} 个账号 × {{ hosts.length }} 台主机</span>
          </div>
        </template>
      </div>

      <!-- ---------- 版式 C：工牌墙 ---------- -->
      <div v-else-if="mode === 'wall'" class="ha-c">
        <div v-if="!filtered.length" class="ha-empty">
          <b>没有匹配的账号</b>
          <span>换个关键词，或点右上角「+」新增。</span>
        </div>
        <div v-else class="ha-c__grid">
          <article v-for="a in filtered" :key="a.id" class="ha-card" :class="authToneOf(a.authType)">
            <i class="ha-card__bar" />
            <div class="ha-card__top">
              <span class="ha-card__name" :title="a.name">{{ a.name }}</span>
              <span class="ha-pill">{{ a.authLabel }}</span>
            </div>
            <div class="ha-card__user">
              <ReIcon name="User" :size="11" />
              <span class="ha-ellipsis">{{ a.username || "—" }}</span>
            </div>
            <div v-if="a.keyName" class="ha-card__key">
              <ReIcon name="Key" :size="11" />
              <span>{{ a.keyName }} · {{ a.keyType || "RSA" }}</span>
            </div>
            <div class="ha-card__hosts">
              <template v-if="a.hostIds.length">
                <span
                  v-for="h in boundHostsOf(a).slice(0, 4)"
                  :key="h.id"
                  class="ha-av"
                  :title="`${h.name} · ${h.address}`"
                >{{ hostInitial(h.name) }}</span>
                <span v-if="a.hostIds.length > 4" class="ha-av ha-av--more">+{{ a.hostIds.length - 4 }}</span>
                <span class="ha-dim" style="margin-left: 2px">{{ a.hostIds.length }} 台</span>
              </template>
              <span v-else class="ha-dim">{{ unknownHostIds.length ? '绑定待确认' : '未绑定主机' }}</span>
            </div>
            <div class="ha-card__remark" :title="a.remark">{{ a.remark || "无备注" }}</div>
            <div class="ha-card__foot">
              <button type="button" class="ha-btn" title="绑定主机" @click="openBind(a)">
                <ReIcon name="Connection" :size="11" />绑定
              </button>
              <button type="button" class="ha-btn" title="复制登录用户名" @click="copyUsername(a)">
                <ReIcon name="CopyDocument" :size="11" />
              </button>
              <button v-if="isMailbox(a)" type="button" class="ha-btn" title="收件箱" @click="openMail(a)">
                <ReIcon name="Message" :size="11" />
              </button>
              <span class="ha-spacer" />
              <button type="button" class="ha-btn" title="编辑" @click="openEdit(a)">
                <ReIcon name="EditPen" :size="11" />
              </button>
              <button type="button" class="ha-btn is-bad" title="删除" @click="remove(a)">
                <ReIcon name="Delete" :size="11" />
              </button>
            </div>
          </article>
        </div>
      </div>

      <!-- ---------- 版式 D：台账 ---------- -->
      <div v-else class="ha-d">
        <div class="ha-d__bar">
          <ReIcon name="Tickets" :size="15" /><b>账号台账</b><span class="ha-dim">勾选账号可批量删除</span>
          <span class="ha-d__count">{{ filtered.length }} / {{ stats.total }} 条</span>
        </div>

        <div class="ha-d__table">
          <div class="ha-d__thead">
            <span style="display: flex; align-items: center; gap: 8px">
              <button
                type="button"
                class="ha-check"
                :class="{ 'is-on': allSelected }"
                title="全选当前筛选结果"
                @click="toggleSelectAll"
              >
                <ReIcon name="Check" :size="10" />
              </button>
              名称
            </span>
            <span>认证方式</span>
            <span>登录用户</span>
            <span>引用密钥</span>
            <span>绑定主机</span>
            <span style="text-align: right">操作</span>
          </div>

          <div v-if="!filtered.length" class="ha-empty">
            <b>没有匹配的账号</b>
            <span>清掉筛选条件，或点右上角「+」新增。</span>
          </div>

          <div
            v-for="a in filtered"
            v-else
            :key="a.id"
            class="ha-d__row"
            :class="[authToneOf(a.authType), { 'is-active': selectedIds.includes(a.id) }]"
            @click="openEdit(a)"
          >
            <span class="ha-d__name">
              <button
                type="button"
                class="ha-check"
                :class="{ 'is-on': selectedIds.includes(a.id) }"
                :title="selectedIds.includes(a.id) ? '取消选择' : '选择'"
                @click.stop="toggleSelect(a.id)"
              >
                <ReIcon name="Check" :size="10" />
              </button>
              <span :title="a.remark || a.name">{{ a.name }}</span>
            </span>
            <span class="ha-d__cell">
              <span class="ha-pill">{{ a.authLabel }}</span>
            </span>
            <span class="ha-d__cell ha-mono" :title="a.username">{{ a.username || "—" }}</span>
            <span class="ha-d__cell" :title="a.keyName">
              <template v-if="a.keyName">
                <ReIcon name="Key" :size="11" style="vertical-align: -1px" />
                {{ a.keyName }}
              </template>
              <span v-else class="ha-dim">—</span>
            </span>
            <span class="ha-d__hosts">
              <template v-if="a.hostIds.length">
                <span class="ha-pill ha-pill--plain" :title="boundHostNames(a)">
                  <span>{{ a.hostIds.length }} 台 · {{ boundHostsOf(a)[0]?.name }}</span>
                </span>
                <span v-if="a.hostIds.length > 1" class="ha-dim">+{{ a.hostIds.length - 1 }}</span>
              </template>
              <span v-else class="ha-dim">{{ unknownHostIds.length ? '绑定待确认' : '未绑定' }}</span>
            </span>
            <span class="ha-d__acts" @click.stop>
              <button type="button" class="ha-btn" title="编辑" @click="openEdit(a)">
                <ReIcon name="EditPen" :size="11" />
              </button>
              <button type="button" class="ha-btn" title="绑定主机" @click="openBind(a)">
                <ReIcon name="Connection" :size="11" />
              </button>
              <button v-if="isMailbox(a)" type="button" class="ha-btn" title="收件箱" @click="openMail(a)">
                <ReIcon name="Message" :size="11" />
              </button>
              <button type="button" class="ha-btn" title="复制用户名" @click="copyUsername(a)">
                <ReIcon name="CopyDocument" :size="11" />
              </button>
              <button type="button" class="ha-btn is-bad" title="删除" @click="remove(a)">
                <ReIcon name="Delete" :size="11" />
              </button>
            </span>
          </div>
        </div>

        <div v-if="selectedIds.length" class="ha-selbar" style="margin: 8px">
          <ReIcon name="Select" :size="12" />
          已选 <b>{{ selectedIds.length }}</b> 个账号
          <span class="ha-spacer" />
          <button type="button" class="ha-btn" @click="selectedIds = []">取消选择</button>
          <button type="button" class="ha-btn is-bad" @click="batchDelete">
            <ReIcon name="Delete" :size="11" />批量删除
          </button>
        </div>
      </div>
    </template>

    <!-- ==================== 分段二：SSH 密钥库 ==================== -->
    <template v-else>
      <div class="ha-k ha-a">
        <aside class="ha-a__rail">
          <ReInput v-model="keyKeyword" aria-label="筛选SSH密钥" placeholder="搜索密钥、算法、备注" clearable />
          <div class="ha-a__list">
            <button v-for="k in filteredKeys" :key="k.id" type="button" class="ha-a__row a-warn" :class="{ 'is-active': pickedKey?.id === k.id }" :aria-pressed="pickedKey?.id === k.id" @click="pickedKeyId = k.id">
              <span class="ha-account-icon"><ReIcon name="Key" :size="18" /></span>
              <span class="ha-a__row-main"><span class="ha-a__row-name">{{ k.serverKeyName }}</span><span class="ha-a__row-sub">{{ k.serverKeyType || 'RSA' }} · {{ keyRefCountOf(k.id) }} 个账号引用</span></span>
              <ReIcon name="ArrowRight" :size="12" />
            </button>
            <div v-if="!filteredKeys.length" class="ha-empty"><b>{{ keys.length ? '没有匹配的密钥' : '尚未录入密钥' }}</b><span>生成密钥对或导入已有密钥。</span></div>
          </div>
          <div class="ha-foot"><span>{{ filteredKeys.length }} / {{ keys.length }} 把密钥</span><span>SSH 密钥库</span></div>
        </aside>
        <div class="ha-a__main">
          <template v-if="pickedKey">
            <section class="ha-cred a-warn">
              <div class="ha-cred__band" />
              <div class="ha-cred__top">
                <span class="ha-cred__identity"><ReIcon name="Key" :size="25" /></span>
                <div class="ha-key-heading"><div class="ha-cred__name">{{ pickedKey.serverKeyName }}</div><div class="ha-cred__meta"><span class="ha-pill">{{ pickedKey.serverKeyType || 'RSA' }}</span><span class="ha-pill ha-pill--plain">{{ keyRefCountOf(pickedKey.id) }} 个引用</span></div></div>
                <div class="ha-acts">
                  <ReButton layout="square" icon="Download" tip="下载当前公钥" aria-label="下载当前公钥" :disabled="!pickedKey.serverKeyPublicKey" @click="downloadPublicKey(pickedKey)" />
                  <ReButton layout="square" icon="EditPen" type="primary" tip="编辑当前密钥" aria-label="编辑当前密钥" @click="openKeyEdit(pickedKey)" />
                  <ReButton layout="square" icon="Delete" type="danger" tip="删除当前密钥" aria-label="删除当前密钥" @click="removeKey(pickedKey)" />
                </div>
              </div>
              <div class="ha-cred__grid"><div class="ha-cred__cell"><span class="ha-cred__k">公钥内容摘要 · 非校验指纹</span><span class="ha-cred__v ha-mono">{{ keyFingerprint(pickedKey.serverKeyPublicKey) || '暂无公钥内容' }}</span></div><div class="ha-cred__cell"><span class="ha-cred__k">备注</span><span class="ha-cred__v">{{ pickedKey.serverKeyRemark || '—' }}</span></div></div>
              <div class="ha-public"><span><ReIcon name="Key" :size="13" />公钥</span><pre>{{ pickedKey.serverKeyPublicKey || '未录入公钥内容' }}</pre></div>
            </section>
            <section class="ha-panel ha-key-refs">
              <div class="ha-panel__head"><ReIcon name="Connection" :size="15" />引用此密钥的账号 <b>{{ pickedKeyAccounts.length }}</b></div>
              <div class="ha-panel__body"><button v-for="a in pickedKeyAccounts" :key="a.id" type="button" class="ha-key-ref" @click="revealAccount(a)"><ReIcon name="User" :size="17" /><span><b>{{ a.name }}</b><small>{{ a.username }} · {{ a.hostIds.length }} 台主机</small></span><ReIcon name="ArrowRight" :size="13" /></button><div v-if="!pickedKeyAccounts.length" class="ha-empty"><b>暂无账号引用</b><span>在账号中选择公钥登录，并引用这把密钥。</span></div></div>
              <div class="ha-foot"><span><ReIcon name="Lock" :size="12" />私钥与口令不回显</span><span>密钥 #{{ pickedKey.id }}</span></div>
            </section>
          </template>
          <div v-else class="ha-panel ha-key-refs"><div class="ha-empty ha-empty--workspace"><span class="ha-empty-icon"><ReIcon name="Key" :size="38" /></span><b>把主机密钥集中管理</b><span>支持 RSA、ED25519、ECDSA；生成后可在公钥登录账号中引用。</span><div class="ha-acts"><ReButton icon="MagicStick" type="primary" :show-text="true" @click="openKeyGenerate">生成密钥对</ReButton><ReButton icon="Plus" :show-text="true" @click="openKeyManual">导入已有密钥</ReButton></div></div></div>
        </div>
      </div>
    </template>

    <!-- ==================== 账号表单 ==================== -->
    <ReDialog v-model="formVisible" :title="editingId != null ? '编辑账号' : '新增账号'" width="520px" :close-on-click-modal="false">
      <div class="ha-form-intro"><ReIcon :name="authIcon(form.serverIdentityAuthType)" :size="25" /><span><b>{{ editingId != null ? '更新登录凭据' : '添加登录凭据' }}</b><small>填写认证信息，保存后可绑定到主机。</small></span><span class="ha-pill a-brand">{{ authLabelOf(form.serverIdentityAuthType) }}</span></div>
      <ReForm :model="form" label-position="top" class="ha-form-grid">
        <ReFormItem label="账号名称">
          <ReInput v-model="form.serverIdentityName" placeholder="如 root-prod / 跳板机运维" style="width: 100%" />
        </ReFormItem>
        <ReFormItem label="认证方式">
          <ReSelect
            v-model="form.serverIdentityAuthType"
            style="width: 100%"
            filterable
            allow-create
            default-first-option
            placeholder="选择或输入认证方式"
            :options="AUTH_TYPE_OPTIONS"
          />
        </ReFormItem>
        <ReFormItem label="登录用户名">
          <ReInput v-model="form.serverIdentityUsername" placeholder="如 root / ubuntu / Administrator" style="width: 100%" />
        </ReFormItem>
        <ReFormItem v-if="secretLabel" :label="secretLabel">
          <ReInput
            v-model="form.serverIdentityPassword"
            type="password"
            show-password
            :placeholder="editingId != null ? '留空保持不变' : '登录口令'"
            style="width: 100%"
          />
        </ReFormItem>
        <ReFormItem v-if="normAuth(form.serverIdentityAuthType) === 'PUBLIC_KEY'" label="引用密钥">
          <ReSelect
            v-model="form.serverIdentityKeyId"
            style="width: 100%"
            clearable
            placeholder="从密钥库选择"
            :options="keyOptions"
          />
        </ReFormItem>
        <ReFormItem v-if="normAuth(form.serverIdentityAuthType) === 'SSH_AGENT'" label="ssh-agent 说明">
          <span class="ha-form-hint">经服务端所在机器的 ssh-agent（SSH_AUTH_SOCK）做公钥认证，私钥不出 agent、不落库；请先在服务端执行 ssh-add 加载身份。只需填登录用户名。</span>
        </ReFormItem>
        <ReFormItem v-if="normAuth(form.serverIdentityAuthType) === 'NONE'" label="免密说明">
          <span class="ha-form-hint">目标主机需已放行该账号（authorized_keys 已配置平台公钥，或 sshd 允许空口令）。平台只凭用户名连接，不保存密码 / 私钥。</span>
        </ReFormItem>
        <ReFormItem label="备注">
          <ReInput v-model="form.serverIdentityRemark" placeholder="用途说明（可选）" style="width: 100%" />
        </ReFormItem>
      </ReForm>
      <template #footer>
        <ReButton @click="formVisible = false">取消</ReButton>
        <ReButton type="primary" :loading="formSaving" icon="Check" :show-text="true" @click="submitForm">
          {{ editingId != null ? "保存" : "创建" }}
        </ReButton>
      </template>
    </ReDialog>

    <!-- ==================== 绑定主机 ==================== -->
    <ReDialog v-model="bindVisible" :title="`绑定主机：${bindTarget?.name ?? ''}`" width="640px" :close-on-click-modal="false">
      <div class="ha-form-intro"><ReIcon name="Connection" :size="24" /><span><b>{{ bindTarget?.username }} · {{ bindTarget?.authLabel }}</b><small>操作即时保存到主机绑定关系。</small></span></div>
      <ReInput v-model="bindKeyword" aria-label="筛选可绑定主机" placeholder="搜索主机名称、地址、系统" clearable />
      <div class="ha-bindrow__sec">已绑定（{{ bindBound.length }}）</div>
      <div v-if="bindBound.length" class="ha-bindlist">
        <div v-for="h in bindBound" :key="h.id" class="ha-bindrow">
          <i class="ha-host__dot" :class="h.online ? 'is-on' : 'is-off'" />
          <b>{{ h.name }}</b>
          <span class="ha-mono ha-dim">{{ h.address }}:{{ h.port }}</span>
          <ReButton layout="square" type="danger" icon="Close" :tip="`解绑 ${h.name}`" :aria-label="`解绑 ${h.name}`" :disabled="!bindTarget || bindBusy(bindTarget.id, h.id)" @click="bindInDialog(h, false)" />
        </div>
      </div>
      <div v-else class="ha-dim" style="padding: 6px 0; font-size: 12px">{{ unknownHostIds.length ? '绑定关系读取不完整，请刷新后确认' : '这个账号还没绑定任何主机' }}</div>

      <div class="ha-bindrow__sec">可绑定（{{ bindAvailable.length }}）</div>
      <div v-if="bindAvailable.length" class="ha-bindlist">
        <div v-for="h in bindAvailable" :key="h.id" class="ha-bindrow">
          <i class="ha-host__dot" :class="h.online ? 'is-on' : 'is-off'" />
          <b>{{ h.name }}</b>
          <span class="ha-mono ha-dim">{{ h.address }}:{{ h.port }}</span>
          <ReButton layout="square" type="primary" icon="Link" :tip="unknownHostIds.includes(h.id) ? '绑定关系未知，请刷新' : `绑定 ${h.name}`" :aria-label="`绑定 ${h.name}`" :disabled="!bindTarget || bindBusy(bindTarget.id, h.id)" @click="bindInDialog(h, true)" />
        </div>
      </div>
      <div v-else class="ha-dim" style="padding: 6px 0; font-size: 12px">全部主机都已绑定</div>
    </ReDialog>

    <!-- ==================== 密钥表单 ==================== -->
    <ReDialog
      v-model="keyFormVisible"
      :title="editingKeyId != null ? '编辑密钥' : isGenerate ? '生成密钥对' : '新增密钥'"
      width="560px"
      :close-on-click-modal="false"
    >
      <div class="ha-form-intro"><ReIcon name="Key" :size="25" /><span><b>{{ isGenerate ? '生成并保存到密钥库' : editingKeyId != null ? '维护密钥资料' : '导入已有密钥' }}</b><small>{{ editingKeyId != null ? '私钥与口令不回显，留空保持原值。' : '保存后可供主机登录账号引用。' }}</small></span></div>
      <ReForm :model="keyForm" label-position="top" class="ha-form-grid ha-form-grid--key">
        <ReFormItem label="密钥名称">
          <ReInput v-model="keyForm.serverKeyName" placeholder="如 prod-rsa-2026" style="width: 100%" />
        </ReFormItem>
        <ReFormItem label="密钥类型">
          <ReSelect
            v-model="keyForm.serverKeyType"
            style="width: 100%"
            :options="KEY_TYPE_OPTIONS"
            :disabled="editingKeyId != null"
          />
        </ReFormItem>
        <template v-if="!isGenerate">
          <ReFormItem label="公钥">
            <ReInput
              v-model="keyForm.serverKeyPublicKey"
              type="textarea"
              :rows="3"
              placeholder="粘贴公钥内容（可选）"
              style="width: 100%"
            />
          </ReFormItem>
          <ReFormItem label="私钥">
            <ReInput
              v-model="keyForm.serverKeyPrivateKey"
              type="textarea"
              :rows="3"
              :placeholder="editingKeyId != null ? '留空保持不变' : '粘贴私钥内容（可选）'"
              style="width: 100%"
            />
          </ReFormItem>
        </template>
        <ReFormItem label="私钥口令">
          <ReInput
            v-model="keyForm.serverKeyPassword"
            type="password"
            show-password
            :placeholder="editingKeyId != null ? '留空保持不变' : '私钥加密口令（可空）'"
            style="width: 100%"
          />
        </ReFormItem>
        <ReFormItem label="备注">
          <ReInput v-model="keyForm.serverKeyRemark" placeholder="用途说明（可选）" style="width: 100%" />
        </ReFormItem>
      </ReForm>
      <template #footer>
        <ReButton @click="keyFormVisible = false">取消</ReButton>
        <ReButton
          v-if="isGenerate && editingKeyId == null"
          type="primary"
          :loading="keySaving"
          icon="MagicStick"
          :show-text="true"
          @click="generateKey"
        >生成</ReButton>
        <ReButton v-else type="primary" :loading="keySaving" icon="Check" :show-text="true" @click="submitKey">
          {{ editingKeyId != null ? "保存" : "创建" }}
        </ReButton>
      </template>
    </ReDialog>

    <!-- ==================== 收件箱 ==================== -->
    <ReDialog v-model="mailVisible" :title="`收件箱：${mailTarget?.name ?? ''}`" width="820px" :close-on-click-modal="false" @close="mailboxSequence += 1; mailBodySequence += 1">
      <div v-if="mailLoading" class="ha-loading">正在读取邮件…</div>
      <div v-else-if="mailError" class="ha-empty" role="alert"><ReIcon name="Warning" :size="28" /><b>收件箱读取失败</b><span>{{ mailError }}</span><ReButton icon="RefreshRight" :show-text="true" @click="mailTarget && openMail(mailTarget)">重新读取</ReButton></div>
      <div v-else-if="!mails.length" class="ha-empty">
        <b>收件箱为空</b>
        <span>这个邮箱账号的 INBOX 里还没有邮件。</span>
      </div>
      <div v-else class="ha-mail">
        <div class="ha-mail__side">
          <div class="ha-panel__head">共 {{ mails.length }} 封<span class="ha-spacer" /><span class="ha-dim">点击查看</span></div>
          <div class="ha-mail__list">
            <div
              v-for="(m, idx) in mails"
              :key="m.id ?? idx"
              class="ha-mail__item"
              :class="{ 'is-active': activeMailIndex === idx }"
              @click="selectMail(m, idx)"
            >
              <div class="ha-mail__from">
                <span class="ha-mono">{{ mailFromShort(m.from) }}</span>
                <span class="ha-dim" style="font-weight: 400">{{ mailDate(m.date) }}</span>
              </div>
              <div class="ha-mail__subject">{{ m.subject || "(无主题)" }}</div>
              <div v-if="m.snippet" class="ha-mail__snippet">{{ m.snippet }}</div>
            </div>
          </div>
        </div>
        <div class="ha-mail__pane">
          <template v-if="activeMail">
            <div class="ha-mail__panehead">
              <div class="ha-mail__subject-lg">{{ activeMail.subject || "(无主题)" }}</div>
              <div class="ha-mail__metaline">
                <span class="ha-pill ha-pill--plain">发件人</span>
                <span class="ha-mono">{{ activeMail.from || "—" }}</span>
              </div>
              <div class="ha-mail__metaline">
                <span class="ha-pill ha-pill--plain">时间</span>
                <span class="ha-mono">{{ activeMail.date || "—" }}</span>
              </div>
            </div>
            <div class="ha-mail__body">
              <div v-if="mailBodyLoading" class="ha-loading" role="status">正在读取正文…</div>
              <pre v-else-if="activeMail.content">{{ activeMail.content }}</pre>
              <div v-else class="ha-dim">（暂无正文预览）</div>
            </div>
          </template>
          <div v-else class="ha-empty">
            <b>选一封邮件</b>
            <span>左侧点开即可读正文。</span>
          </div>
        </div>
      </div>
    </ReDialog>
  </div>
</template>

<style scoped lang="scss">
@use "../../components/hostaccount/_ha-kit.scss";
/* 免密登录说明（本页局部样式，跟随弹窗渲染） */
.ha-form-hint {
  display: block;
  font-size: 12px;
  line-height: 1.7;
  color: var(--text-secondary);
  background: var(--bg-fill);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-md);
  padding: 8px 10px;
}
</style>
