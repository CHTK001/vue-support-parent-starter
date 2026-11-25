/**
 * 饰品状态（单例）
 *
 * <p>与壁纸同一套「服务端为准 + 本地快路径」：</p>
 * <ul>
 *   <li>目录从 {@code /v2/ornament/list} 拉，失败时用 {@link BUILTIN_ORNAMENTS} 兜底；</li>
 *   <li>佩戴关系从 {@code /v2/ornament/mine} 拉，领取记录从 {@code /v2/ornament/grants} 拉；</li>
 *   <li>佩戴/取下走 {@code PUT /v2/ornament/mine}，领取走 {@code POST /v2/ornament/acquire}；</li>
 *   <li>localStorage 只做首屏不闪：佩戴快照 + 领取快照各一份。</li>
 * </ul>
 *
 * <p>开关口径：{@code other.ornament.enable} 未开时 {@link syncOrnaments} 直接返回，
 * 一个请求都不发；组件里也只读本地兜底，不触发任何网络。</p>
 *
 * <p>过期口径：目录项自带 {@code expire}，领取记录也可能带 {@code expireAt}；
 * 任一过期即视为「不可佩戴」，已戴的自动从渲染与下发结果里消失。</p>
 */
import { reactive, ref } from "vue";
import { getConfig } from "@repo/config";
import { getAccessToken, sessionStore } from "@repo/utils";
import { userCacheKey } from "../userCacheKey";
import { BUILTIN_ORNAMENTS } from "./builtinOrnaments";
import {
  isOrnamentAnchor,
  isOrnamentSlot,
  ORNAMENT_SLOTS,
  type Ornament,
  type OrnamentAnchor,
  type OrnamentSlot,
} from "./types";

/** 本地佩戴快照（版本化，改结构时换 v2 自动回落默认） */
const WEAR_KEY = "koi:ornament:wear:v1";
/** 本地领取快照：ornamentId -> 过期时间（null = 永久） */
const GRANT_KEY = "koi:ornament:grants:v1";
/** 接口地址：app.yaml url.* 可覆盖，未配置时回落内置默认（与 config 包 defaultAppConfig 一致） */
const apiListUrl = (): string => getConfig()?.url?.ornamentList || "/v2/ornament/list";
const apiMineUrl = (): string => getConfig()?.url?.ornamentMine || "/v2/ornament/mine";
const apiGrantsUrl = (): string => getConfig()?.url?.ornamentGrants || "/v2/ornament/grants";
const apiAcquireUrl = (): string => getConfig()?.url?.ornamentAcquire || "/v2/ornament/acquire";

/** 开关：app.yaml other.ornament.enable（默认关闭） */
export function isOrnamentEnabled(): boolean {
  return getConfig()?.other?.ornament?.enable === true;
}

/** 取应用 base（vite BASE_URL，末位不带斜杠）；与头像框 resolveAvatarFrameUrl 同一口径 */
function assetBase(): string {
  // 必须是字面量 import.meta.env：vite 按该文本做常量替换，写成可选链会替换不到
  const env = (import.meta as unknown as { env: { BASE_URL?: string } }).env;
  return (env?.BASE_URL ?? "/").replace(/\/+$/, "");
}

/**
 * 饰品位图地址拼上应用 base。
 * <p>库里存的是 `/assets/...`，静态目录挂在 base 之下（system 应用 base=/system/），
 * 直接引用会 404；绝对地址原样返回。</p>
 */
export function resolveOrnamentUrl(image: string): string {
  if (/^(https?:|data:|blob:)/.test(image)) return image;
  const base = assetBase();
  return `${base}${image.startsWith("/") ? "" : "/"}${image}`;
}

/**
 * 按编码补锚点：服务端目录暂无 anchor 列，先按编码查这张表；
 * 目录加了 anchor 列后以服务端下发为准。
 */
const ANCHOR_BY_CODE: Record<string, OrnamentAnchor> = {
  "avatar-butterfly": "top-right",
  "avatar-note": "top-left",
  "avatar-flame": "bottom-right",
  "avatar-starburst": "top-right",
  "avatar-clover": "bottom-left",
  "avatar-orb": "top-left",
};

/** 目录：默认用静态兜底，拉到服务端后整体替换 */
export const ornamentCatalog = ref<Ornament[]>([...BUILTIN_ORNAMENTS]);

/** 每个槽位当前佩戴的一件（null = 不佩戴） */
export const ornamentWear = reactive<Record<OrnamentSlot, Ornament | null>>({
  avatar: null,
  nameplate: null,
});

/** 已领取记录：ornamentId -> 过期时间（null = 永久；未知格式按原样存，读取时统一解析） */
export const ornamentGrants = ref<Record<number, unknown>>({});

/** 是否正在同步（面板用于 loading） */
export const ornamentLoading = ref(false);

/**
 * 时间解析：兼容 ISO 字符串与 Jackson 的数组格式。
 *
 * @param value 服务端下发的日期
 * @returns 毫秒时间戳；无法解析时为 NaN
 */
function parseTime(value: unknown): number {
  if (value === null || value === undefined || value === "") return Number.NaN;
  if (typeof value === "number") return value;
  if (Array.isArray(value)) {
    const parts = value as number[];
    const [year, month = 1, day = 1, hour = 0, minute = 0, second = 0] = parts;
    if (!Number.isFinite(year)) return Number.NaN;
    return new Date(year, month - 1, day, hour, minute, second).getTime();
  }
  if (typeof value === "string") return Date.parse(value);
  return Number.NaN;
}

/** 把服务端行归一成 Ornament */
function toOrnament(row: Record<string, unknown>): Ornament | null {
  const slot = row.sysOrnamentSlot;
  if (!isOrnamentSlot(slot)) return null;
  const id = Number(row.sysOrnamentId);
  if (!Number.isFinite(id)) return null;
  const glyph = typeof row.sysOrnamentGlyph === "string" ? row.sysOrnamentGlyph : undefined;
  const image = typeof row.sysOrnamentImage === "string" ? row.sysOrnamentImage : undefined;
  const css = typeof row.sysOrnamentCss === "string" ? row.sysOrnamentCss : undefined;
  const effect = row.sysOrnamentEffect;
  return {
    id,
    code: typeof row.sysOrnamentCode === "string" ? row.sysOrnamentCode : `ornament-${id}`,
    name: typeof row.sysOrnamentName === "string" && row.sysOrnamentName ? row.sysOrnamentName : "饰品",
    slot,
    kind: row.sysOrnamentKind === "css" ? "css" : "glyph",
    glyph,
    image,
    css,
    color: typeof row.sysOrnamentColor === "string" ? row.sysOrnamentColor : undefined,
    acquire: row.sysOrnamentAcquire === "limited" ? "limited" : "default",
    effect:
      effect === "pulse" || effect === "spin" || effect === "glow"
        ? effect
        : "none",
    anchor: isOrnamentAnchor(row.sysOrnamentAnchor)
      ? row.sysOrnamentAnchor
      : ANCHOR_BY_CODE[typeof row.sysOrnamentCode === "string" ? row.sysOrnamentCode : ""],
    expire: typeof row.sysOrnamentExpire === "string" ? row.sysOrnamentExpire : null,
    createTime: typeof row.createTime === "string" ? row.createTime : null,
  };
}

/** 读本地佩戴快照 */
function readWear(): Record<OrnamentSlot, Ornament | null> {
  const empty: Record<OrnamentSlot, Ornament | null> = { avatar: null, nameplate: null };
  if (typeof window === "undefined" || !window.localStorage) return empty;
  try {
    const raw = window.localStorage.getItem(WEAR_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    for (const slot of ORNAMENT_SLOTS) {
      const item = parsed?.[slot];
      if (!item || typeof item !== "object") continue;
      const one = item as Record<string, unknown>;
      const id = Number(one.id);
      if (!Number.isFinite(id)) continue;
      empty[slot] = {
        id,
        code: typeof one.code === "string" ? one.code : "",
        name: typeof one.name === "string" && one.name ? one.name : "饰品",
        slot,
        kind: one.kind === "css" ? "css" : "glyph",
        glyph: typeof one.glyph === "string" ? one.glyph : undefined,
        image: typeof one.image === "string" ? one.image : undefined,
        css: typeof one.css === "string" ? one.css : undefined,
        color: typeof one.color === "string" ? one.color : undefined,
        acquire: one.acquire === "limited" ? "limited" : "default",
        effect:
          one.effect === "pulse" || one.effect === "spin" || one.effect === "glow"
            ? one.effect
            : "none",
        anchor: isOrnamentAnchor(one.anchor) ? one.anchor : undefined,
        expire: typeof one.expire === "string" ? one.expire : null,
      };
    }
    return empty;
  } catch {
    return empty;
  }
}

/** 落盘佩戴快照 */
function persistWear(): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    window.localStorage.setItem(WEAR_KEY, JSON.stringify(ornamentWear));
  } catch {
    /* 存不下不影响本次会话 */
  }
}

/** 读本地领取快照 */
function readGrants(): Record<number, unknown> {
  if (typeof window === "undefined" || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(GRANT_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<number, unknown>) : {};
  } catch {
    return {};
  }
}

/** 落盘领取快照 */
function persistGrants(): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    window.localStorage.setItem(GRANT_KEY, JSON.stringify(ornamentGrants.value));
  } catch {
    /* 存不下不影响本次会话 */
  }
}

// 模块加载即恢复一次，首屏不会先没有挂件再跳出来
Object.assign(ornamentWear, readWear());
ornamentGrants.value = readGrants();

function hasToken(): boolean {
  try {
    return Boolean(getAccessToken());
  } catch {
    return false;
  }
}

/** 动态取接口实例：避免 theme ↔ core 的静态循环依赖（与壁纸 / 头像框同一写法） */
async function api(): Promise<{
  get: (url: string) => any;
  put: (url: string) => any;
  post: (url: string) => any;
}> {
  const { getApiHttp } = await import("@repo/core");
  return getApiHttp();
}

let syncPromise: Promise<void> | null = null;
/** 是否已经成功跑过一次同步（避免每次 Header 重挂载都重复拉目录） */
let syncedOnce = false;
/**
 * 装扮版本号：本地每改一次（佩戴 / 领取）+1。
 *
 * <p>连续操作会并发多个请求，响应到达顺序不保证；早期响应里带的是旧的整体列表，
 * 直接套用会把后一次操作抹掉。请求发出时记下版本，回来时版本变了就丢弃这次响应。</p>
 */
let wearVersion = 0;

/** 用服务端返回的整体佩戴列表覆盖本地 */
function applyWorn(list: Ornament[]): void {
  for (const slot of ORNAMENT_SLOTS) {
    ornamentWear[slot] = list.find((item) => item.slot === slot) || null;
  }
  persistWear();
}

/** 用服务端返回的领取记录覆盖本地 */
function applyGrants(rows: Record<string, unknown>[]): void {
  const next: Record<number, unknown> = {};
  for (const row of rows) {
    const id = Number(row.sysOrnamentId);
    if (!Number.isFinite(id)) continue;
    next[id] = row.expireAt ?? null;
  }
  ornamentGrants.value = next;
  persistGrants();
}

/** 会话缓存 TTL：目录（字典类）30 分钟；佩戴 / 领取（用户级）10 分钟。 */
const LIST_CACHE_TTL_MS = 30 * 60 * 1000;
const USER_CACHE_TTL_MS = 10 * 60 * 1000;
/** 饰品目录会话缓存键（全局数据，不带 userId）；佩戴 / 领取为用户级键，经 userCacheKey 拼接 */
const ORNAMENT_LIST_CACHE_KEY = "koi:cache:ornament-list";

/**
 * 拉目录 + 我的佩戴 + 领取记录
 *
 * <p>任何一步失败都静默：后端未部署时继续用兜底目录与本地快照，功能不降级成不可用。</p>
 *
 * <p>各 GET 结果另存 sessionStorage（目录 30 分钟、佩戴/领取 10 分钟），F5/重挂载不再重付慢接口；
 * 佩戴 / 领取成功即失效对应缓存，语义仍是服务端为准。{@code force=true} 绕过缓存读。</p>
 */
export function syncOrnaments(force = false): Promise<void> {
  if (!isOrnamentEnabled() || typeof window === "undefined") return Promise.resolve();
  if (!force && syncedOnce) return Promise.resolve();
  if (syncPromise) return syncPromise;
  syncPromise = (async () => {
    ornamentLoading.value = true;
    const version = wearVersion;
    try {
      const http = await api();

      // 目录：会话缓存 30 分钟，命中直接重放下方映射，不再打慢接口。
      // 空目录不写缓存，保持「后端没数据时用兜底目录」的原语义。
      let rows: Array<Record<string, unknown>> = [];
      if (!force) {
        const cachedList = sessionStore.get<{ rows: Array<Record<string, unknown>> }>(ORNAMENT_LIST_CACHE_KEY);
        if (cachedList?.rows?.length) rows = cachedList.rows;
      }
      if (!rows.length) {
        const listBody = await http
          .get(apiListUrl())
          .loading(false)
          .noToast(true)
          .then((r: any) => r.data);
        rows = Array.isArray(listBody?.data) ? listBody.data : [];
        if (rows.length) {
          sessionStore.set(ORNAMENT_LIST_CACHE_KEY, { rows }, LIST_CACHE_TTL_MS);
        }
      }
      const items = rows
        .map((row: Record<string, unknown>) => toOrnament(row))
        .filter((item: Ornament | null): item is Ornament => Boolean(item));
      if (items.length) {
        ornamentCatalog.value = items;
      }

      if (!hasToken()) return;

      // 我的佩戴：会话缓存 10 分钟（用户级键），缓存服务端权威行（含空数组 = 没戴）。
      let mineRows: Array<Record<string, unknown>> | null = null;
      if (!force) {
        const cachedMine = sessionStore.get<{ rows: Array<Record<string, unknown>> }>(
          userCacheKey("ornament-mine"),
        );
        if (cachedMine?.rows) mineRows = cachedMine.rows;
      }
      if (!mineRows) {
        const mineBody = await http
          .get(apiMineUrl())
          .loading(false)
          .noToast(true)
          .then((r: any) => r.data);
        if (Array.isArray(mineBody?.data)) {
          mineRows = mineBody.data;
          sessionStore.set(userCacheKey("ornament-mine"), { rows: mineRows }, USER_CACHE_TTL_MS);
        }
      }
      // 空数组是服务端的权威结论（当前没戴任何饰品），此时清掉本地快照。
      // 但同步期间用户又改过装扮（版本变了）就以本地为准，不拿旧快照回退。
      if (mineRows && version === wearVersion) {
        applyWorn(
          mineRows
            .map((row: Record<string, unknown>) => toOrnament(row))
            .filter((item: Ornament | null): item is Ornament => Boolean(item)),
        );
      }

      // 领取记录：会话缓存 10 分钟（用户级键），缓存服务端权威行（含空数组 = 无领取）。
      let grantRows: Array<Record<string, unknown>> | null = null;
      if (!force) {
        const cachedGrants = sessionStore.get<{ rows: Array<Record<string, unknown>> }>(
          userCacheKey("ornament-grants"),
        );
        if (cachedGrants?.rows) grantRows = cachedGrants.rows;
      }
      if (!grantRows) {
        const grantBody = await http
          .get(apiGrantsUrl())
          .loading(false)
          .noToast(true)
          .then((r: any) => r.data);
        if (Array.isArray(grantBody?.data)) {
          grantRows = grantBody.data;
          sessionStore.set(userCacheKey("ornament-grants"), { rows: grantRows }, USER_CACHE_TTL_MS);
        }
      }
      if (grantRows && version === wearVersion) {
        applyGrants(grantRows);
      }
    } catch {
      /* 静默：继续用兜底目录与本地快照 */
    } finally {
      syncedOnce = true;
      ornamentLoading.value = false;
      syncPromise = null;
    }
  })();
  return syncPromise;
}

/** 推送单个槽位的佩戴结果（失败保留本地，不回滚） */
async function pushWear(slot: OrnamentSlot, ornamentId: number | null, version: number): Promise<void> {
  if (!isOrnamentEnabled() || !hasToken()) return;
  try {
    const http = await api();
    const body = await http
      .put(apiMineUrl())
      .data({ slot, ornamentId })
      .loading(false)
      .noToast(true)
      .then((r: any) => r.data);
    // 这次响应返回时本地又改过装扮：丢弃，避免用旧列表覆盖新选择
    if (version !== wearVersion) return;
    if (Array.isArray(body?.data)) {
      // 佩戴关系已变化：失效会话缓存
      sessionStore.remove(userCacheKey("ornament-mine"));
      applyWorn(
        body.data
          .map((row: Record<string, unknown>) => toOrnament(row))
          .filter((item: Ornament | null): item is Ornament => Boolean(item)),
      );
    }
  } catch {
    /* 静默：本地先戴着，下次同步以服务端为准 */
  }
}

/**
 * 是否已过期（目录级或领取记录级）
 *
 * @param item 饰品
 * @returns 任一过期时间为过去时返回 true
 */
export function isOrnamentExpired(item: Ornament): boolean {
  const now = Date.now();
  const catalog = parseTime(item.expire);
  const grant = parseTime(ornamentGrants.value[item.id]);
  return (Number.isFinite(catalog) && catalog <= now) || (Number.isFinite(grant) && grant <= now);
}

/** 临近过期提示窗口：7 天内才在卡片上打角标 */
const EXPIRE_SOON_MS = 7 * 24 * 3600 * 1000;

/**
 * 临近过期的角标文案（如「3 天后过期」）；永久有效、已过期或超过 7 天返回 null。
 *
 * <p>目录级 expire 与领取记录 expireAt 取更近的一个，口径与 {@link isOrnamentExpired} 一致。</p>
 */
export function ornamentExpireHint(item: Ornament): string | null {
  const now = Date.now();
  const times = [parseTime(item.expire), parseTime(ornamentGrants.value[item.id])].filter((t) =>
    Number.isFinite(t),
  );
  if (!times.length) return null;
  const diff = Math.min(...times) - now;
  if (diff <= 0 || diff > EXPIRE_SOON_MS) return null;
  const days = Math.ceil(diff / (24 * 3600 * 1000));
  return days <= 1 ? "即将过期" : `${days}天后过期`;
}

/**
 * 是否拥有（默认款人人有；限定款看领取记录）
 *
 * @param item 饰品
 * @returns 可佩戴时为 true
 */
export function isOrnamentOwned(item: Ornament): boolean {
  if ((item.acquire ?? "default") !== "limited") return true;
  const granted = Object.prototype.hasOwnProperty.call(ornamentGrants.value, item.id);
  return granted && !isOrnamentExpired(item);
}

/**
 * 佩戴一件；传 null 表示取下该槽位。
 *
 * @returns 未拥有或已过期时返回 false，调用方据此提示
 */
export function wearOrnament(slot: OrnamentSlot, ornament: Ornament | null): boolean {
  if (ornament && (!isOrnamentOwned(ornament) || isOrnamentExpired(ornament))) {
    return false;
  }
  ornamentWear[slot] = ornament;
  persistWear();
  wearVersion += 1;
  void pushWear(slot, ornament ? ornament.id : null, wearVersion);
  return true;
}

/**
 * 领取一件限定饰品
 *
 * <p>未登录（纯本地预览）时直接记到本地，方便兜底目录也能试戴；
 * 登录后走服务端，返回值是操作后的领取列表。</p>
 *
 * @returns 领取是否成功
 */
export async function acquireOrnament(item: Ornament): Promise<boolean> {
  if (!isOrnamentEnabled()) return false;
  if (!hasToken()) {
    ornamentGrants.value = { ...ornamentGrants.value, [item.id]: item.expire ?? null };
    persistGrants();
    wearVersion += 1;
    return true;
  }
  try {
    const http = await api();
    const body = await http
      .post(apiAcquireUrl())
      .data({ ornamentId: item.id })
      .loading(false)
      .noToast(true)
      .then((r: any) => r.data);
    if (Array.isArray(body?.data)) {
      wearVersion += 1;
      // 领取记录已变化：失效会话缓存
      sessionStore.remove(userCacheKey("ornament-grants"));
      applyGrants(body.data);
    }
    return true;
  } catch {
    // 服务端不可用（未部署 / 404 / 网络）：与未登录一致，先记在本机，
    // 接口恢复后由 /mine 与 /grants 覆盖。不要让兜底目录连试戴都做不了。
    ornamentGrants.value = { ...ornamentGrants.value, [item.id]: item.expire ?? null };
    persistGrants();
    wearVersion += 1;
    return true;
  }
}

/** 某槽位可用饰品 */
export function ornamentsForSlot(slot: OrnamentSlot): Ornament[] {
  return ornamentCatalog.value.filter((item) => item.slot === slot);
}

/** 某件是否正戴着 */
export function isOrnamentWorn(ornament: Ornament): boolean {
  return ornamentWear[ornament.slot]?.id === ornament.id;
}

/** 昵称牌的行内样式；未佩戴、未拥有或已过期时返回空对象 */
export function nameplateStyle(): Record<string, string> {
  const item = ornamentWear.nameplate;
  if (!item || !isOrnamentOwned(item) || isOrnamentExpired(item)) return {};
  const style: Record<string, string> = {
    display: "inline-block",
    padding: "1px 10px",
    borderRadius: "999px",
  };
  if (item.css) style.background = item.css;
  if (item.color) style.color = item.color;
  return style;
}
