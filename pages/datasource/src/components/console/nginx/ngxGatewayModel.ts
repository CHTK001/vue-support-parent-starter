/**
 * Nginx 网关资源视图模型（参考 nginx-ui 的 Upstreams / Streams / Certificates 页）。
 *
 * <p>数据全部来自现有后端契约（`/config/files` + `/config/tree` + `/sites`），
 * 这里只做<b>配置树 → 展示模型</b>的纯函数推导：</p>
 * <ul>
 *   <li><b>上游 upstream</b>：名称、作用域（http / stream）、负载均衡策略
 *       （轮询 / least_conn / ip_hash / hash / random / least_time）、
 *       keepalive、zone 与后端节点（地址、weight、max_fails、fail_timeout、max_conns、backup、down）；</li>
 *   <li><b>四层转发 stream server</b>：listen 地址 / 端口、proxy_pass 目标、udp / ssl_preread 标记；</li>
 *   <li><b>SSL 证书</b>：ssl_certificate / ssl_certificate_key 路径、使用它的站点、Let's Encrypt 路径识别与缺 key 告警；</li>
 *   <li><b>体检提示</b>：空 upstream、全部节点 down、HTTPS 站点缺证书等只读提示。</li>
 * </ul>
 *
 * <p>不落库、不改配置；所有「在配置中编辑」动作由宿主跳到配置页签完成。</p>
 *
 * @author CH
 * @since 4.0.0.44
 */
import type { NginxConfigNode, NginxSite } from "../../../api/nginx/api";

export type UpstreamScope = "http" | "stream";

/** 上游后端节点（upstream { server ... } 一行） */
export interface UpstreamServerView {
  address: string;
  weight: string;
  maxFails: string;
  failTimeout: string;
  maxConns: string;
  backup: boolean;
  down: boolean;
  extra: string[];
}

/** 一条 upstream 块 */
export interface UpstreamView {
  id: string;
  name: string;
  scope: UpstreamScope;
  /** 负载均衡策略中文说明（轮询 / least_conn（最少连接）…） */
  policy: string;
  servers: UpstreamServerView[];
  keepalive: string;
  zone: string;
  extra: string[];
  file: string;
  nodeId: string;
  /** 引用该 upstream 的站点展示名（来自 /sites 的 upstreamRefs） */
  usedBy: string[];
  warnings: string[];
}

/** 四层（stream）server 块 */
export interface StreamServerView {
  id: string;
  listen: string;
  target: string;
  udp: boolean;
  sslPreread: boolean;
  file: string;
  nodeId: string;
}

/** 一张被 ssl_certificate 引用的证书 */
export interface CertificateView {
  id: string;
  certPath: string;
  keyPath: string;
  /** 使用该证书的 server_name（未写 server_name 时为「(未命名站点)」） */
  sites: string[];
  file: string;
  nodeId: string;
  letsEncrypt: boolean;
  warnings: string[];
}

/** 只读体检提示 */
export interface GatewayIssue {
  text: string;
  file: string;
  nodeId?: string;
}

export interface GatewayModel {
  upstreams: UpstreamView[];
  streams: StreamServerView[];
  certificates: CertificateView[];
  issues: GatewayIssue[];
}

/** ACME 证书最小形状（来自 @pages/acme 的 AcmeCertificate，只取匹配与展示需要的字段） */
export interface AcmeCertLike {
  acmeCertId?: number;
  acmeCertPrimaryDomain: string;
  acmeCertSan?: string | null;
  acmeCertStatus?: string | null;
  acmeCertNotAfter?: string | null;
  acmeCertRenewAt?: string | null;
}

/** 域名归一：小写、去协议、去端口、去尾部点号 */
export function normalizeDomain(input?: string | null): string {
  return String(input ?? "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/:\d+$/, "")
    .replace(/\.$/, "")
    .replace(/:\d+$/, "");
}

/** 一张 ACME 证书覆盖的全部域名（主域名 + SAN） */
export function acmeDomainsOf(cert: AcmeCertLike): string[] {
  const out = [normalizeDomain(cert.acmeCertPrimaryDomain)];
  for (const part of String(cert.acmeCertSan ?? "").split(/[,\s]+/)) {
    const d = normalizeDomain(part);
    if (d) out.push(d);
  }
  return Array.from(new Set(out.filter(Boolean)));
}

/**
 * ACME 域名是否覆盖给定域名：
 * 精确相等，或通配符 `*.example.com` 覆盖同一级子域（`a.example.com`，不含 `example.com` 自身与多级子域）。
 */
export function domainMatches(acmeDomain: string, candidate: string): boolean {
  const a = normalizeDomain(acmeDomain);
  const b = normalizeDomain(candidate);
  if (!a || !b) return false;
  if (a === b) return true;
  if (!a.startsWith("*.")) return false;
  const base = a.slice(2);
  if (!b.endsWith(`.${base}`)) return false;
  return b.slice(0, -(base.length + 1)).split(".").length === 1;
}

/** 从 Nginx 证书引用里提取可用于匹配 ACME 证书的域名候选（server_name + 证书路径里的域名段） */
export function certDomainCandidates(cert: CertificateView): string[] {
  const out: string[] = [];
  for (const site of cert.sites || []) {
    const d = normalizeDomain(site);
    if (d && d !== "(未命名站点)") out.push(d);
  }
  const path = String(cert.certPath || "").replace(/\\/g, "/");
  // /etc/letsencrypt/live/<domain>/fullchain.pem、/etc/nginx/ssl/<domain>.crt 之类的路径
  const matches = path.match(/(?:^|\/)((?:\*\.)?[a-z0-9][a-z0-9-]*(?:\.[a-z0-9][a-z0-9-]*)+)(?:\.(?:pem|crt|cer|key)|\/|$)/gi) || [];
  for (const raw of matches) {
    const d = normalizeDomain(raw.replace(/^.*\//, "").replace(/\.(?:pem|crt|cer|key)$/i, ""));
    if (d.includes(".")) out.push(d);
  }
  return Array.from(new Set(out));
}

/** 给一条 Nginx 证书引用匹配 ACME 托管证书（任一域名命中即算同一张证书的托管记录） */
export function matchAcmeCert<T extends AcmeCertLike>(cert: CertificateView, acmeCerts: T[]): T | null {
  const candidates = certDomainCandidates(cert);
  if (!candidates.length) return null;
  for (const acme of acmeCerts) {
    const domains = acmeDomainsOf(acme);
    if (candidates.some((cand) => domains.some((d) => domainMatches(d, cand)))) {
      return acme;
    }
  }
  return null;
}

/** 单文件配置树（file 为绝对路径） */
export interface GatewayTreeSource {
  file: string;
  tree: NginxConfigNode | null;
}

function lowerName(node: NginxConfigNode): string {
  return String(node.name || "").trim().toLowerCase();
}

function nodeValue(node: NginxConfigNode | undefined): string {
  return (node?.value ?? "").trim();
}

function stripQuotes(text: string): string {
  const t = text.trim();
  if (t.length >= 2 && ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'")))) {
    return t.slice(1, -1);
  }
  return t;
}

function liveChildren(node: NginxConfigNode): NginxConfigNode[] {
  return (node.children || []).filter((child) => !child.removed);
}

/** 解析 upstream 内的 `server 127.0.0.1:8080 weight=2 max_fails=3 fail_timeout=10s backup down` */
export function parseUpstreamServer(line: string): UpstreamServerView {
  const tokens = line.trim().split(/\s+/).filter(Boolean);
  const view: UpstreamServerView = {
    address: tokens.shift() || "(未填写地址)",
    weight: "",
    maxFails: "",
    failTimeout: "",
    maxConns: "",
    backup: false,
    down: false,
    extra: [],
  };
  for (const token of tokens) {
    if (token === "backup") {
      view.backup = true;
      continue;
    }
    if (token === "down") {
      view.down = true;
      continue;
    }
    const eq = token.indexOf("=");
    const key = eq >= 0 ? token.slice(0, eq) : token;
    const val = eq >= 0 ? token.slice(eq + 1) : "";
    switch (key) {
      case "weight":
        view.weight = val;
        break;
      case "max_fails":
        view.maxFails = val;
        break;
      case "fail_timeout":
        view.failTimeout = val;
        break;
      case "max_conns":
        view.maxConns = val;
        break;
      default:
        view.extra.push(token);
    }
  }
  return view;
}

/** 识别 upstream 块内的负载均衡策略指令 */
function readPolicy(block: NginxConfigNode): string {
  for (const child of liveChildren(block)) {
    const name = lowerName(child);
    const val = nodeValue(child);
    if (name === "least_conn") return "least_conn（最少连接）";
    if (name === "ip_hash") return "ip_hash（按客户端 IP 哈希）";
    if (name === "hash") return `hash ${val}`.trim() + "（哈希）";
    if (name === "random") return `random ${val}`.trim() + "（随机）";
    if (name === "least_time") return `least_time ${val}`.trim() + "（最少响应时间）";
  }
  return "轮询（round-robin）";
}

function parseUpstreamBlock(
  block: NginxConfigNode,
  scope: UpstreamScope,
  file: string,
  sites: NginxSite[],
): UpstreamView {
  const name = stripQuotes(block.headArg ?? "") || "(未命名上游)";
  const servers: UpstreamServerView[] = [];
  const extra: string[] = [];
  let keepalive = "";
  let zone = "";
  for (const child of liveChildren(block)) {
    const childName = lowerName(child);
    if (childName === "server") {
      servers.push(parseUpstreamServer(nodeValue(child)));
    } else if (childName === "keepalive") {
      keepalive = nodeValue(child);
    } else if (childName === "zone") {
      zone = nodeValue(child);
    } else if (!["least_conn", "ip_hash", "hash", "random", "least_time"].includes(childName)) {
      extra.push(`${childName} ${nodeValue(child)}`.trim());
    }
  }
  const warnings: string[] = [];
  if (servers.length === 0) {
    warnings.push("未配置任何后端节点（server）");
  }
  if (servers.length > 0 && servers.every((server) => server.down)) {
    warnings.push("全部后端节点都标记为 down，流量不会转发到任何节点");
  }
  if (servers.some((server) => server.address.includes(" ") || /[\u4e00-\u9fa5]/.test(server.address))) {
    warnings.push("存在无法识别的后端地址，请检查 server 行");
  }
  const usedBy = sites
    .filter((site) => Array.isArray(site.upstreamRefs) && site.upstreamRefs.includes(name))
    .map((site) => site.displayName);
  return {
    id: `${file}#${block.id ?? name}`,
    name,
    scope,
    policy: readPolicy(block),
    servers,
    keepalive,
    zone,
    extra,
    file,
    nodeId: block.id ?? "",
    usedBy,
    warnings,
  };
}

function parseStreamServer(block: NginxConfigNode, file: string): StreamServerView {
  let listen = "";
  let target = "";
  let udp = false;
  let sslPreread = false;
  for (const child of liveChildren(block)) {
    const childName = lowerName(child);
    const val = nodeValue(child);
    if (childName === "listen") {
      listen = listen || val;
      if (/\budp\b/i.test(val)) udp = true;
    } else if (childName === "proxy_pass") {
      target = target || stripQuotes(val);
    } else if (childName === "ssl_preread") {
      sslPreread = /\bon\b/i.test(val) || val === "1" || val === "";
    }
  }
  return {
    id: `${file}#${block.id ?? listen}`,
    listen: listen || "(未配置 listen)",
    target,
    udp,
    sslPreread,
    file,
    nodeId: block.id ?? "",
  };
}

interface CertDraft {
  certPath: string;
  keyPath: string;
  sites: string[];
  file: string;
  nodeId: string;
}

function firstDirectiveValue(block: NginxConfigNode, name: string): string {
  const hit = liveChildren(block).find((child) => lowerName(child) === name);
  return hit ? stripQuotes(nodeValue(hit)) : "";
}

/**
 * 把多份配置树 + 站点清单推导成网关资源视图模型。
 *
 * @param sources 每份配置文件的语法树（读取失败的文件传 `tree: null`，忽略即可）
 * @param sites   `/sites` 返回的站点清单（用于关联 upstream 引用与 HTTPS 体检）
 */
export function buildGatewayModel(sources: GatewayTreeSource[], sites: NginxSite[]): GatewayModel {
  const upstreams: UpstreamView[] = [];
  const streams: StreamServerView[] = [];
  const certDrafts: CertDraft[] = [];
  const issues: GatewayIssue[] = [];

  const visit = (node: NginxConfigNode, inStream: boolean, file: string): void => {
    const name = lowerName(node);
    if (node.block && name === "upstream") {
      upstreams.push(parseUpstreamBlock(node, inStream ? "stream" : "http", file, sites));
    } else if (node.block && name === "server") {
      if (inStream) {
        streams.push(parseStreamServer(node, file));
      } else {
        // http server：收集 ssl_certificate / ssl_certificate_key 与 server_name
        const certPath = firstDirectiveValue(node, "ssl_certificate");
        const keyPath = firstDirectiveValue(node, "ssl_certificate_key");
        if (certPath) {
          const serverNames = firstDirectiveValue(node, "server_name").split(/\s+/).filter(Boolean);
          certDrafts.push({
            certPath,
            keyPath,
            sites: serverNames.length ? serverNames : ["(未命名站点)"],
            file,
            nodeId: node.id ?? "",
          });
        } else if (keyPath) {
          issues.push({
            text: "配置了 ssl_certificate_key 但缺少 ssl_certificate",
            file,
            nodeId: node.id ?? undefined,
          });
        }
      }
    }
    const nextInStream = inStream || (node.block && name === "stream");
    for (const child of liveChildren(node)) {
      visit(child, nextInStream, file);
    }
  };

  for (const source of sources) {
    if (!source.tree) continue;
    visit(source.tree, false, source.file);
  }

  // 证书按 certPath + keyPath 归并（同一张证书被多台 server 引用只列一条）
  const certMap = new Map<string, CertificateView>();
  for (const draft of certDrafts) {
    const key = `${draft.certPath}||${draft.keyPath}`;
    const existing = certMap.get(key);
    if (existing) {
      for (const site of draft.sites) {
        if (!existing.sites.includes(site)) existing.sites.push(site);
      }
      continue;
    }
    const warnings: string[] = [];
    if (!draft.keyPath) {
      warnings.push("缺少 ssl_certificate_key，HTTPS 握手会失败");
    }
    certMap.set(key, {
      id: key,
      certPath: draft.certPath,
      keyPath: draft.keyPath,
      sites: [...draft.sites],
      file: draft.file,
      nodeId: draft.nodeId,
      letsEncrypt: /letsencrypt|\/live\//i.test(draft.certPath),
      warnings,
    });
  }
  const certificates = Array.from(certMap.values());

  // 站点级体检：HTTPS 站点缺证书 / 站点引用了不存在的 upstream
  const upstreamNames = new Set(upstreams.map((item) => item.name));
  for (const site of sites) {
    if (site.https && !site.hasCertificate) {
      issues.push({
        text: `站点 ${site.displayName} 启用了 HTTPS，但未找到 ssl_certificate`,
        file: site.file,
        nodeId: site.nodePath,
      });
    }
    for (const ref of site.upstreamRefs || []) {
      if (!upstreamNames.has(ref)) {
        issues.push({
          text: `站点 ${site.displayName} 引用的 upstream「${ref}」在扫描到的配置里不存在`,
          file: site.file,
          nodeId: site.nodePath,
        });
      }
    }
  }

  // 排序：http 上游在前、stream 在后；同名保持文件顺序稳定
  upstreams.sort((a, b) => (a.scope === b.scope ? 0 : a.scope === "http" ? -1 : 1));

  return { upstreams, streams, certificates, issues };
}
