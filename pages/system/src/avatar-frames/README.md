# 页面模块头像框接入

主题包提供注册契约与渲染，页面包提供素材。`@repo/theme` 不引用任何 `pages/*`。
本包包含十二星座、十二生肖、生日蛋糕和四款 MC 像素风素材，共 29 款。

## Vue 公共区域

全套素材已同步到工作区共享目录 `public/assets/avatar-frames/q-series/`，
包含 29 款设计、58 个 APNG（大图和顶栏各 29 个）、58 个同画布静帧及资源清单。
[打开全部素材预览](../../../../public/assets/avatar-frames/q-series/index.html)。
服务地址为 `/assets/avatar-frames/q-series/`，非根 base 应加当前应用前缀。
页面包保留生成源及 install，公共区域由 `publish-avatar-frames.mjs` 同步；
不需要在各 app 的 public 复制。`catalog.json` 描述每款名称、系列、孔径与资源路径。

## 工作区预览与素材

双击打开 [白羊顶部动画预览](./preview/index.html) 即可查看新版羊头与旧版对比，
支持播放/暂停、明暗背景和换头像试戴，无需启动服务。页面使用相对路径引用工作区的正式素材和系统令牌，
不依赖临时目录或外部预览服务。

- 顶栏动图：[assets/aries-compact.apng](./assets/aries-compact.apng)
- 大图动图：[assets/aries.apng](./assets/aries.apng)
- 静帧：[assets/aries.png](./assets/aries.png)、[assets/aries-compact.png](./assets/aries-compact.png)
- 生成源文件：`pages/system/scripts/avatar-frame-art.html` 与 `build-avatar-frames.mjs`。

## 通过 install 装配

```ts
// pages/xx/src/install.ts
import { defineAvatarFrameContribution } from "@repo/theme/koi/components/avatarFrameRegistry";

export default defineAvatarFrameContribution([{
  key: "xx:constellation:aries",
  name: "白羊座",
  category: "constellation",
  frameId: 301, // 必须是后端已提供的 ID
  apertureRatio: 0.5,
  breakout: true,
  image: new URL("./assets/aries.apng", import.meta.url).href,
  poster: new URL("./assets/aries.png", import.meta.url).href,
  compactImage: new URL("./assets/aries-compact.apng", import.meta.url).href,
  compactPoster: new URL("./assets/aries-compact.png", import.meta.url).href,
}]);
```

```ts
// app shell：与 home widget / 页面命令共用 mount 前的贡献通道。
import installXx from "@pages/xx/install";
createContextApp().widgets([installXx]).mount("#app");

// 同一 install 也支持 Vue Plugin 通道，二选一即可。
createContextApp().use(installXx).mount("#app");
```

`pages/system/src/install.ts` 在保留已有页面命令的同时安装本包素材，monitor 已有
该 install 装配，因此无需再复制资源或增加第二套入口。system 壳显式安装
`@pages/system/avatar-frames/install`。其他 pages 包可贡献自己的列表。

注入在主题安装与页面挂载之前执行，沿用 `@repo/app` 的 `AppContribution`
（`namespace` + `register()`）契约，和主页 widget、页面命令一致；注册表使用响应式
版本号通知展示层，方式与主题配置分区注册表一致。不要在业务页面 mounted 时重复装配整包。

## 接口与归属约束

- `frameId` 只能引用后端实际目录 ID，也可用 `matchFiles` 匹配服务端下发的图片文件名。
  文件名匹配忽略部署 base 和域名。缺少后端目录项的素材只出现在图鉴，不允许保存。
- 注册表只替换视觉资源，不增加服务端目录、不修改 `acquire`、不实现生日窗口或解锁资格。
  `GET /v2/avatar-frame/list` 决定可选目录，`/user` 决定持有记录，`/acquire` 决定获取结果。
- MC 四款没有臆造的 ID。后端未来提供 `mc-creeper.apng`、`mc-pig.apng`、
  `mc-diamond.apng`、`mc-grass.apng` 目录项后可自动匹配；此前明确标「仅供试戴」。
- 生日素材可在图鉴中查看，能否实际佩戴必须匹配后端当前下发的目录，不在前端推算生日。
- `key` 必须有模块命名空间；不同 key 不得占用同一 frameId 或同一匹配文件名。
  注册原子校验，失败不写入半包。相同 key 可用于 HMR 替换，返回的注销函数不会删除更新的注册。
- 素材 URL 使用字面量 `new URL("./assets/文件", import.meta.url).href`，由 Vite 纳入构建。
  禁止 `javascript:`、运行期 `blob:` 或内联 `data:`。不把页面包资源复制到各 app 的 public。
- 这是 Web 的 PNG/APNG 视觉契约，不依赖小程序运行时，不向页面包注入业务数据库能力。

## 尺寸与动效约束

- 正方形透明画布，中心孔与画布同心。`apertureRatio` 是圆孔直径 / 画布边长，允许 0.5–0.85。
  本套全部为 0.5，为顶部主题主体及摆动预留更多画布。
  整帧逐像素验证孔内透明，外侧四边保留透明像素。
- 实际渲染边长 = `avatarSize / apertureRatio`。104px 个人中心使用 208px 图层，
  32px 顶栏使用 64px 图层，圆孔仍精确对齐 104px / 32px 头像。
  36px 弹出卡片也使用 compact。不改变头像本身尺寸；顶栏限制垂直留白，避免透明画布撑高 56px 工具栏。
- `breakout: true` 保留方形画布内的羊角、耳朵、生日蜡烛等饰品，共享 hook 为完整画布预留外溢空间。
  小尺寸素材默认在头像 ≤40px 时启用；`compactAt` 可在 16–64px 内调整。
- 大图 384×384，顶栏 128×128；两种尺寸均为 48 帧、50ms/帧，2.4 秒无缝循环。
  主体包含点头、左右摇摆、眼睛眨动（带独立眼睛组的角色）与顶部星光，环框不跟随转动。
  静帧必须与动图同画布、同孔径；`prefers-reduced-motion: reduce` 时使用对应静帧。
- 图鉴卡片只加载静帧，打开试戴才加载 APNG；顶栏不会加载个人中心大图。
  同一用户的目录和图片 URL 来自共享状态，不在每个业务页面重复请求。

## 生成与检查

```powershell
node pages/system/scripts/build-avatar-frames.mjs
```

源图使用本地确定性的 Three.js 造型生成，Three.js 不进入应用运行时模块图。
生成器输出 29×4 个资源文件及 `catalog.ts`，检查孔径透明与边界，然后自动同步 Vue 公共区域；
原有服务端数据不被修改。只同步现有素材可执行 `node pages/system/scripts/publish-avatar-frames.mjs`。
仅重做某款可传 `--only=aries`；`--resume` 保留已完成的资源，仅用于断点续生成。
`--only` 仍同步生成目录中的孔径参数，确保素材修改与渲染契约一致。
