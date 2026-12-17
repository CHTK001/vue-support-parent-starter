/**
 * 头像框视觉素材注册表。pages 模块通过 install 贡献，主题不反向引用页面包。
 *
 * 注册项只描述图片与几何参数；目录、生日资格、解锁和佩戴仍取后端契约。
 * 未匹配服务端目录的素材可供图鉴试戴，不会生成可写入的虚构头像框 ID。
 */
import { computed, shallowRef, type Plugin } from "vue";

/** 同一视觉素材的输出版本。URL 必须来自 Vite 资源导入或可信静态资源路径。 */
export interface AvatarFrameAssets {
  readonly image: string;
  readonly poster: string;
  /** 顶栏专用版本，省去大图的细碎装饰。 */
  readonly compactImage?: string;
  readonly compactPoster?: string;
}

/** 由页面包提供的视觉注册项，不携带任何用户资格判定函数。 */
export interface AvatarFrameRegistration extends AvatarFrameAssets {
  /** 全局唯一键，必须包含模块命名空间，如 <模块>:<系列>:<名称>。 */
  readonly key: string;
  readonly name: string;
  readonly category: string;
  /** 仅绑定后端已定义的稳定 ID，不得为新素材臆造 ID。 */
  readonly frameId?: number;
  /** 或按服务端 image 的文件名绑定，如 mc-creeper.apng。 */
  readonly matchFiles?: readonly string[];
  /** 透明圆孔直径 / 正方形画布边长；当前集合为 0.72。 */
  readonly apertureRatio: number;
  /** 允许保留方形画布内的破框饰品，不做圆形裁切。 */
  readonly breakout?: boolean;
  /** 小于等于此头像尺寸时使用 compact 资源，默认 40px。 */
  readonly compactAt?: number;
}

interface RegistrationOwner {
  readonly token: symbol;
  readonly item: AvatarFrameRegistration;
}

const registry = new Map<string, RegistrationOwner>();
const version = shallowRef(0);

/** 仅比较文件名，忽略应用 base、域名、查询串和 fragment。 */
function fileName(path: string): string {
  return path.split(/[?#]/, 1)[0].replace(/\\/g, "/").split("/").pop() ?? "";
}

/**
 * 是否是不可信的图片地址。
 *
 * <p>禁止脚本类协议；`data:` 只放行图片（构建会把小体积内置素材内联成
 * `data:image/...`，拦掉它会让整包注册失败、生产构建里头像框全部消失）。</p>
 */
function isUntrustedUrl(url: string): boolean {
  if (/^(?:javascript|vbscript|blob):/i.test(url)) return true;
  return /^data:/i.test(url) && !/^data:image\//i.test(url);
}

/**
 * 原子注册一个素材包。相同 key 可热替换；不同 key 不允许抢占同一 ID/文件名。
 * @returns 仅移除本次注册的注销函数，旧 HMR 清理不会删掉较新的注册。
 */
export function registerAvatarFrames(list: readonly AvatarFrameRegistration[]): () => void {
  const next = new Map(registry);
  const token = Symbol("avatar-frame-pack");
  for (const registration of list) {
    const ratio = registration.apertureRatio;
    if (!/^[^\s:]+:[^\s]+$/.test(registration.key) || !registration.name.trim() || !registration.category.trim()) {
      throw new Error("[avatar-frames] key 必须包含模块命名空间，name/category 不能为空");
    }
    if (!Number.isFinite(ratio) || ratio < 0.5 || ratio > 0.85) {
      throw new Error(`[avatar-frames] ${registration.key} 的 apertureRatio 必须在 0.5–0.85 内`);
    }
    if (!registration.image || !registration.poster ||
        [registration.image, registration.poster, registration.compactImage, registration.compactPoster]
          .some((url) => url && isUntrustedUrl(url))) {
      throw new Error(`[avatar-frames] ${registration.key} 必须提供可信图片与静帧 URL`);
    }
    if (registration.frameId !== undefined &&
        (!Number.isSafeInteger(registration.frameId) || registration.frameId <= 0)) {
      throw new Error(`[avatar-frames] ${registration.key} 的 frameId 必须为后端正整数 ID`);
    }
    if (registration.compactAt !== undefined &&
        (!Number.isFinite(registration.compactAt) || registration.compactAt < 16 || registration.compactAt > 64)) {
      throw new Error(`[avatar-frames] ${registration.key} 的 compactAt 必须在 16–64 内`);
    }
    const item = Object.freeze({ ...registration, matchFiles: Object.freeze([...(registration.matchFiles ?? [])]) });
    next.set(item.key, { token, item });
  }
  const ids = new Map<number, string>();
  const files = new Map<string, string>();
  for (const { item } of next.values()) {
    if (item.frameId !== undefined) {
      if (ids.has(item.frameId)) throw new Error(`[avatar-frames] ID ${item.frameId} 被重复注册`);
      ids.set(item.frameId, item.key);
    }
    for (const file of item.matchFiles ?? []) {
      if (!file || fileName(file) !== file || files.has(file)) {
        throw new Error(`[avatar-frames] 文件名 ${file} 无效或被重复注册`);
      }
      files.set(file, item.key);
    }
  }
  registry.clear();
  for (const [key, owner] of next) registry.set(key, owner);
  version.value++;
  return () => {
    for (const [key, owner] of registry) if (owner.token === token) registry.delete(key);
    version.value++;
  };
}

/** 响应式素材图鉴；它不等于服务端可佩戴目录。 */
export const avatarFrameAssets = computed<readonly AvatarFrameRegistration[]>(() => {
  void version.value;
  return [...registry.values()].map(({ item }) => item);
});

/** 优先按稳定 ID 匹配，再按服务端 image 文件名匹配。 */
export function resolveAvatarFrameRegistration(
  frame: { id: number; image?: string },
): AvatarFrameRegistration | undefined {
  const all = avatarFrameAssets.value;
  return all.find((item) => item.frameId === frame.id) ??
    all.find((item) => item.matchFiles?.includes(fileName(frame.image ?? "")));
}

/** 页面包 install 可作为 app contribution，也可用 createContextApp().use(plugin)。 */
export function defineAvatarFrameContribution(list: readonly AvatarFrameRegistration[]): Plugin & {
  namespace: string;
  register: () => void;
} {
  return {
    namespace: "avatar-frame-assets",
    register: () => { registerAvatarFrames(list); },
    install: () => { registerAvatarFrames(list); },
  };
}

/** 统一选择个人中心 / 顶栏以及正常 / 减少动态对应的资源。 */
export function selectAvatarFrameAsset(
  registration: AvatarFrameRegistration,
  avatarSize: number,
  still = false,
): string {
  const compact = avatarSize <= (registration.compactAt ?? 40);
  if (still) return compact ? registration.compactPoster ?? registration.poster : registration.poster;
  return compact ? registration.compactImage ?? registration.image : registration.image;
}
