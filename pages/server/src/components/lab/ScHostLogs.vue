<script setup lang="ts">
/**
 * 目标主机日志 —— 系统日志 / 登录日志。
 *
 * <p>这两个页签回答的是「<b>这台服务器自己</b>记了什么」，不是平台软件的操作日志：
 * 平台软件的日志在 {@code @pages/system} 的 SysLogManage / UserLogManage 里，
 * 与主机台账无关。这里全部通过主机命令通道
 * （{@code POST /ms/server/exec/command}）在目标机上执行只读命令：</p>
 *
 * <ul>
 *   <li>Linux 系统日志：{@code journalctl}，失败时退回 /var/log/{syslog,messages,system.log}、dmesg</li>
 *   <li>Linux 登录日志：/var/log/auth.log（Debian）/var/log/secure（RHEL），
 *       再按关键字从 journal 筛认证记录，最后用 last 兜底</li>
 *   <li>Windows：{@code wevtutil qe System|Security}（事件查看器同源通道）</li>
 * </ul>
 *
 * <p>页面只读：不写文件、不改服务、不结束进程。删除 / 清空日志这类动作用户自己上远控做。</p>
 *
 * @author CH
 * @since 4.0.0.45
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import HostLogReader from './HostLogReader.vue';
import { runCommand } from "../../api";

type LogKind = "sys" | "login";

const props = withDefaults(
  defineProps<{
    /** 目标主机 id（命令下发的对象） */
    hostId: number;
    /** 目标主机名（页头展示） */
    hostName?: string;
    /** 主机平台标识（LINUX / WINDOWS） */
    platform?: string;
    /** 日志类型：系统日志 / 登录日志 */
    kind?: LogKind;
  }>(),
  {
    hostName: "",
    platform: "LINUX",
    kind: "sys",
  },
);

/** 是否 Windows：决定命令与是否提示管理员权限 */
const isWindows = computed(() => String(props.platform || "").toUpperCase().includes("WIN"));
/** 是否登录日志 */
const isLogin = computed(() => props.kind === "login");
/** 页签标题 */
const title = computed(() => (isLogin.value ? "登录日志" : "系统日志"));
/** 平台展示名 */
const osLabel = computed(() => {
  const p = String(props.platform || "").toUpperCase();
  if (p.includes("WIN")) return "Windows";
  if (p.includes("MAC") || p.includes("DARWIN")) return "macOS";
  return "Linux";
});
/** Windows 事件通道名 */
const channel = computed(() => (isLogin.value ? "Security" : "System"));

/** 本次读取的行数 */
const count = ref(300);
/** 客户端过滤关键字（不重新下发命令） */
const keyword = ref("");
/** 原始输出 */
const output = ref("");
/** 正在读取 */
const loading = ref(false);
/** 失败原因（成功时为空） */
const error = ref("");
/** 本次实际执行的命令（页脚展示，便于排查） */
const command = ref("");
/** 目标机执行耗时 */
const costMs = ref<number | null>(null);
/** 复制按钮的短暂反馈 */
const copied = ref(false);
let copyTimer: ReturnType<typeof setTimeout> | null = null;
/** 请求代次：切主机 / 连点刷新时只认最后一次 */
let seq = 0;

/**
 * 按平台 + 日志类型拼只读命令。
 *
 * <p>Linux 用 {@code ||} 串后备路径：journalctl 没权限 / 没有 systemd 时退出码非 0，
 * 自动落到 /var/log 下的发行版路径，最后用 dmesg 兜底。登录日志再加 last，
 * 容器 / 精简系统没有 auth.log 时仍能看到会话记录。</p>
 *
 * @returns 可在目标机 shell 中直接执行的命令
 */
function buildCommand(): string {
  const n = Math.max(50, Number(count.value) || 300);
  if (isWindows.value) {
    return `wevtutil qe ${channel.value} /c:${n} /rd:true /f:text`;
  }
  if (isLogin.value) {
    return [
      `tail -n ${n} /var/log/auth.log 2>/dev/null`,
      `tail -n ${n} /var/log/secure 2>/dev/null`,
      // sshd 在不同发行版下的进程名不同（sshd / sshd-session），
      // 按关键字从 journal 里筛认证记录，比只认 _COMM=sshd 更可靠
      `journalctl -n 2000 --no-pager -o short-iso 2>/dev/null | grep -Ei 'sshd|pam_|login|session (opened|closed)|failed password|accepted password|sudo' | tail -n ${n}`,
      `last -n ${n} 2>/dev/null`,
    ].join(" || ");
  }
  return [
    `journalctl -n ${n} --no-pager -o short-iso 2>/dev/null`,
    `tail -n ${n} /var/log/syslog 2>/dev/null`,
    `tail -n ${n} /var/log/messages 2>/dev/null`,
    `tail -n ${n} /var/log/system.log 2>/dev/null`,
    `dmesg 2>/dev/null | tail -n ${n}`,
  ].join(" || ");
}

/**
 * 把后端 / 命令通道的错误翻成可执行的下一步。
 *
 * <p>只回一行 {@code Access is denied.} 时，用户第一反应是「主机坏了」，
 * 实际多半是读取安全日志需要管理员身份；这里直接点明要绑什么身份。</p>
 *
 * @param reason 原始错误
 */
function explain(reason: string): string {
  const r = (reason || "读取日志失败").trim();
  const low = r.toLowerCase();
  const denied =
    low.includes("access is denied") ||
    low.includes("permission denied") ||
    low.includes("0x5") ||
    r.includes("拒绝访问") ||
    r.includes("权限不足");
  if (isWindows.value && isLogin.value && denied) {
    return `${r}｜Windows 安全日志默认仅管理员可读：请为该主机绑定管理员身份的登录凭据，或先看「系统日志」确认通道可用。`;
  }
  if (!isWindows.value && denied) {
    return `${r}｜当前身份无权读取系统日志：请绑定 root / 可 sudo 的身份（journalctl 一般还要求加入 systemd-journal 组）。`;
  }
  if (r.includes("未绑定登录身份")) {
    return `${r}。请先在主机详情中绑定 SSH 登录身份后重试。`;
  }
  return r;
}

/** 原始输出按行拆开（去掉空行、行尾空白，以及 journalctl 的空结果提示） */
const rows = computed(() =>
  output.value
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/\s+$/, ""))
    .filter((line) => line.length > 0 && line !== "-- No entries --"),
);

/** 一条结构化登录记录：回答「什么时候、谁、从哪个 IP、成没成」 */
interface LoginRow {
  /** 事件时间；解析不到时显示原始日志中的时间或「—」 */
  time: string;
  /** 登录用户名 */
  user: string;
  /** 来源 IP（本机会话为 "-"） */
  ip: string;
  /** 认证方式 / 会话类型 */
  method: string;
  /** 结果：成功 / 失败 / 在线 / 已退出 */
  result: string;
  /** 原始行，便于核对 */
  raw: string;
}

/** 从 Linux 日志保留可读时间：journal 的 ISO 时间或 syslog/last 的月日时间。 */
function linuxTime(line: string): string {
  const iso = line.match(/\b(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)\b/);
  if (iso) return iso[1].replace("T", " ");
  const syslog = line.match(/^([A-Z][a-z]{2}\s+\d{1,2}\s+\d{2}:\d{2}(?::\d{2})?)/);
  if (syslog) return syslog[1];
  const last = line.match(/\b((?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s+\w{3}\s+\d{1,2}\s+\d{2}:\d{2})/);
  return last?.[1] ?? "—";
}

/**
 * 解析 Linux 的登录 / 认证记录。
 *
 * <p>auth.log、secure、journalctl 里最关键的是 OpenSSH 的两类行：</p>
 * <ul>
 *   <li>{@code Accepted password for root from 10.1.2.3 port 51234 ssh2}</li>
 *   <li>{@code Failed password for invalid user admin from 5.6.7.8 port 40000 ssh2}</li>
 * </ul>
 * <p>{@code session opened for user ...} 这类行没有来源地址，单列会与 Accepted 重复，
 * 因此不单独成行；没有 sshd 记录的容器 / 精简系统由 {@code last} 兜底。</p>
 *
 * @param lines 原始日志行
 * @returns 结构化登录记录（解析不出时为空，模板回落原始行）
 */
function parseLinuxLogin(lines: string[]): LoginRow[] {
  const out: LoginRow[] = [];
  for (const line of lines) {
    const sshd = line.match(/\b(Accepted|Failed)\s+(\S+)\s+for\s+(?:invalid user\s+)?(\S+?)\s+from\s+(\S+)\s+port\s+\d+/i);
    if (sshd) {
      out.push({
        time: linuxTime(line),
        user: sshd[3],
        ip: sshd[4],
        method: sshd[2],
        result: /^accepted$/i.test(sshd[1]) ? "成功" : "失败",
        raw: line,
      });
      continue;
    }
    // last：root  pts/0  10.1.2.3  Mon Nov  3 09:12  still logged in
    // 第三列可能是 IP、主机名，或本地会话时干脆没有 —— 主机字段做成可选，
    // 否则「本机 tty 登录」这类最该看见的记录会被整条丢掉。
    const last = line.match(
      /^(\S+)\s+(\S+)(?:\s+(\S+))?\s+(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s+\w{3}\s+\d{1,2}\s+\d{2}:\d{2}/,
    );
    if (last) {
      const u = last[1];
      if (u === "reboot" || u === "wtmp" || u === "shutdown") continue;
      out.push({
        time: linuxTime(line),
        user: u,
        // 本机 tty / 无来源地址的会话给 "-"，与 Windows 表的空来源地址保持同一写法
        ip: last[3] || "-",
        method: last[2],
        result: /still logged in|still running/i.test(line) ? "在线" : "已退出",
        raw: line,
      });
    }
  }
  return out;
}

/**
 * 解析 Windows 安全日志（{@code wevtutil qe Security /f:text}）。
 *
 * <p>一个事件里往往有两组 Account Name（Subject 与 New Logon），前者通常是
 * SYSTEM / 机器账户；取最后一个非系统账户才是真正登录的人。来源地址同理，
 * 取最后一个非 "-" 的值。</p>
 *
 * <p>字段名中英文都认：{@code wevtutil} 的外层标签通常是英文，但事件描述体里的
 * 字段随系统语言本地化（中文系统是「账户名 / 源网络地址」）。只认英文的话，
 * 中文机器上整张表会是空的 —— 这不是「没登录」，是解析没跟上。</p>
 *
 * @param text 原始输出（保留空行，按 Event[n] 分段）
 * @returns 结构化登录记录
 */
function parseWindowsLogin(text: string): LoginRow[] {
  const out: LoginRow[] = [];
  const events = text.replace(/\r\n?/g, "\n").split(/(?=Event\[\d+\]:?)/);
  for (const block of events) {
    const users = [...block.matchAll(/(?:Account Name|账户名|帐户名|用户名)\s*[:：]\s*(.+)/gi)]
      .map((m) => m[1].trim())
      .filter((u) => u && u !== "-" && !/^(SYSTEM|LOCAL SERVICE|NETWORK SERVICE|ANONYMOUS LOGON)$/i.test(u) && !u.endsWith("$"));
    const user = users[users.length - 1] || "";
    if (!user) continue;
    const ips = [...block.matchAll(/(?:Source Network Address|源网络地址|源地址)\s*[:：]\s*(.+)/gi)]
      .map((m) => m[1].trim())
      .filter((v) => v && v !== "-");
    const ip = ips[ips.length - 1] || "-";
    const id = block.match(/(?:Event ID|事件 ID|事件ID)\s*[:：]\s*(\d+)/i)?.[1] || "";
    const failed = id === "4625" || /Audit Failure|审核失败|登录失败/i.test(block);
    const method =
      id === "4624" ? "交互登录" : id === "4625" ? "密码错误" : id === "4634" ? "注销" : `事件 ${id || "?"}`;
    // wevtutil 的时间标签是「Date:」，部分版本/导出格式写「Date and Time:」
    const time = block.match(/(?:Date and Time|Date|\u65e5\u671f)\s*[:：]\s*(.+)/i)?.[1]?.trim() || "—";
    out.push({ time, user, ip, method, result: failed ? "失败" : "成功", raw: block.trim() });
  }
  return out;
}

/** 结构化登录记录（仅登录日志解析；解析不出时模板回落原始行） */
const loginRows = computed<LoginRow[]>(() => {
  if (!isLogin.value) return [];
  return isWindows.value ? parseWindowsLogin(output.value) : parseLinuxLogin(rows.value);
});

/** 从目标机读取日志 */
async function load(): Promise<void> {
  const mine = ++seq;
  if (!props.hostId) {
    output.value = "";
    command.value = "";
    loading.value = false;
    costMs.value = null;
    error.value = "未选择主机，无法读取日志。";
    return;
  }
  loading.value = true;
  error.value = "";
  copied.value = false;
  command.value = buildCommand();
  try {
    const list = await runCommand([props.hostId], command.value, 30);
    if (mine !== seq) return;
    const row = Array.isArray(list) && list.length ? list[0] : null;
    const text = String(row?.serverExecLogOutput ?? row?.msExecLogOutput ?? "").trim();
    const cost = Number(row?.serverExecLogCostMs ?? row?.msExecLogCostMs ?? 0);
    costMs.value = Number.isFinite(cost) && cost > 0 ? Math.round(cost) : null;
    if (!row) {
      output.value = "";
      error.value = "本次执行没有返回结果：请确认主机在线，且已绑定可用的登录身份。";
      return;
    }
    const status = String(row.serverExecLogStatus ?? row.msExecLogStatus ?? "").toUpperCase();
    if (status !== "SUCCESS") {
      output.value = text;
      error.value = explain(String(row.serverExecLogError ?? row.msExecLogError ?? "").trim() || "读取日志失败");
      return;
    }
    if (!text) {
      output.value = "";
      error.value = isWindows.value
        ? `Windows 的 ${channel.value} 事件通道没有读到内容（通道为空或当前身份无权限）。`
        : "目标机没有可读的日志：已尝试 journalctl 与 /var/log 下的常见路径。";
      return;
    }
    output.value = text;
  } catch (e: any) {
    if (mine !== seq) return;
    output.value = "";
    error.value = explain(String(e?.message ?? e ?? "读取日志失败"));
  } finally {
    if (mine === seq) loading.value = false;
  }
}

/** 复制当前原始输出 */
async function copyAll(): Promise<void> {
  if (!output.value) return;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(output.value);
    } else {
      const ta = document.createElement("textarea");
      ta.value = output.value;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    copied.value = true;
    if (copyTimer) clearTimeout(copyTimer);
    copyTimer = setTimeout(() => (copied.value = false), 1500);
  } catch {
    copied.value = false;
  }
}

onMounted(load);
watch(() => [props.hostId, props.kind, props.platform], () => { output.value = ''; costMs.value = null; keyword.value = ''; void load(); });
onBeforeUnmount(() => { seq++; if (copyTimer) clearTimeout(copyTimer); });
</script>

<template>
  <HostLogReader :host-name="hostName" :title="title" :os="osLabel" :windows="isWindows" :login="isLogin" :rows="rows" :output="output" :login-rows="loginRows" :keyword="keyword" :count="count" :loading="loading" :error="error" :command="command" :cost-ms="costMs" :copied="copied" @keyword="keyword = $event" @count="count = $event; load()" @refresh="load" @copy="copyAll" />
</template>
