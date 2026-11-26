<template>
  <section v-if="avatarFrameAssets.length" class="frame-gallery" aria-label="头像框图鉴">
    <div class="frame-gallery__heading">
      <div><h4>头像框图鉴</h4><p>先试戴喜欢的款式，再从当前账号可用的头像框中选择佩戴。</p></div>
      <span class="frame-gallery__count">{{ avatarFrameAssets.length }} 款</span>
    </div>
    <div class="frame-gallery__filters" role="group" aria-label="素材分类">
      <button v-for="category in categories" :key="category.key" type="button"
        :aria-pressed="activeCategory === category.key" @click="activeCategory = category.key">{{ category.label }}</button>
    </div>
    <div class="frame-gallery__grid">
      <button v-for="item in filtered" :key="item.key" type="button" class="frame-gallery__item"
        :aria-label="`试戴${item.name}`" @click="selected = item">
        <span class="frame-gallery__preview">
          <img class="frame-gallery__avatar" :src="avatar" alt="" />
          <img class="frame-gallery__art" :src="item.poster" :alt="item.name" loading="lazy"
            :style="{ width: `${52 / item.apertureRatio}px`, height: `${52 / item.apertureRatio}px` }" />
        </span>
        <span>{{ item.name }}</span><small>{{ backendFrame(item) ? '可佩戴' : '仅供试戴' }}</small>
      </button>
    </div>
    <ReDialog :model-value="!!selected" title="头像框尺寸试戴" width="560px" layout="modern" append-to-body
      @update:model-value="(value: boolean) => { if (!value) selected = undefined; }">
      <template v-if="selected">
        <p class="frame-gallery__title">{{ selected.name }}</p>
        <div class="frame-gallery__sizes">
          <div v-for="size in [32, 104]" :key="size" class="frame-gallery__size">
            <div class="frame-gallery__try" :style="{ width: `${size / selected.apertureRatio}px`, height: `${size / selected.apertureRatio}px` }">
              <img class="frame-gallery__try-avatar" :src="avatar" alt="试戴头像" :style="{ width: `${size}px`, height: `${size}px` }" />
              <img class="frame-gallery__try-art" :src="selectAvatarFrameAsset(selected, size, reducedMotion)" :alt="selected.name" />
            </div>
            <span>{{ size === 104 ? '个人中心 · 104px' : '顶部头像 · 32px · 自动播放' }}</span>
          </div>
        </div>
        <p class="frame-gallery__availability">{{ backendFrame(selected) ? '当前账号可选择此款，获取与佩戴条件以保存结果为准。' : '当前账号暂不可佩戴此款，可先预览试戴。' }}</p>
      </template>
      <template #footer>
        <el-button @click="selected = undefined">关闭</el-button>
        <el-button v-if="selected && backendFrame(selected)" type="primary" @click="wearSelected">佩戴此款</el-button>
      </template>
    </ReDialog>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import ReDialog from "@repo/ui/re-dialog";
import { avatarFrameAssets, resolveAvatarFrameRegistration, selectAvatarFrameAsset, type AvatarFrameRegistration } from "./avatarFrameRegistry";
import type { AvatarFrame } from "./avatarFrames";

const props = defineProps<{ avatar?: string; frames: readonly AvatarFrame[] }>();
const emit = defineEmits<{ wear: [frame: AvatarFrame] }>();
const selected = ref<AvatarFrameRegistration>();
const activeCategory = ref("all");
const labels: Record<string, string> = { constellation: "十二星座", zodiac: "十二生肖", birthday: "生日", mc: "MC 像素" };
const categories = computed(() => [{ key: "all", label: "全部" }, ...[...new Set(avatarFrameAssets.value.map(item => item.category))].map(key => ({ key, label: labels[key] ?? key }))]);
const filtered = computed(() => avatarFrameAssets.value.filter(item => activeCategory.value === "all" || item.category === activeCategory.value));
const reducedMotion = ref(false);
const media = typeof window !== "undefined" ? window.matchMedia("(prefers-reduced-motion: reduce)") : undefined;
const updateMotion = () => { reducedMotion.value = media?.matches ?? false; };
updateMotion();media?.addEventListener("change", updateMotion);
onBeforeUnmount(() => media?.removeEventListener("change", updateMotion));

/** 匹配真实目录的视觉绑定，不根据素材清单创造可保存的业务记录。 */
function backendFrame(item: AvatarFrameRegistration): AvatarFrame | undefined {
  return props.frames.find(frame => resolveAvatarFrameRegistration(frame)?.key === item.key);
}

function wearSelected(): void {
  const frame = selected.value && backendFrame(selected.value);
  if (!frame) return;
  selected.value = undefined;emit("wear", frame);
}
</script>

<style scoped>
.frame-gallery{display:grid;gap:14px;margin-top:24px;border-top:1px solid var(--border-default);padding-top:18px}
.frame-gallery__heading{display:flex;justify-content:space-between;align-items:center;gap:12px}.frame-gallery__heading h4{margin:0;font-size:14px;font-weight:600;color:var(--text-primary)}.frame-gallery__heading p{margin:6px 0 0;font-size:12px;color:var(--text-tertiary)}.frame-gallery__count{font-size:12px;color:var(--text-secondary);white-space:nowrap}
.frame-gallery__filters{display:flex;gap:8px;flex-wrap:wrap}.frame-gallery__filters button{border:1px solid var(--border-default);border-radius:var(--radius-md);padding:6px 11px;background:var(--bg-container);color:var(--text-secondary);cursor:pointer}.frame-gallery__filters button[aria-pressed=true]{color:var(--brand-500);border-color:var(--brand-400);background:var(--brand-50)}
.frame-gallery__grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(100px,1fr));gap:10px}.frame-gallery__item{display:flex;flex-direction:column;align-items:center;gap:7px;border:1px solid var(--border-default);border-radius:var(--radius-lg);background:var(--bg-container);color:var(--text-primary);padding:8px 4px 12px;cursor:pointer;font-size:12px}.frame-gallery__item:hover{background:var(--bg-hover);border-color:var(--brand-400)}.frame-gallery__item small{color:var(--text-tertiary);font-size:10px}.frame-gallery__preview{position:relative;display:flex;align-items:center;justify-content:center;width:92px;height:92px}.frame-gallery__avatar{width:52px;height:52px;border-radius:50%;object-fit:cover}.frame-gallery__art{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);pointer-events:none}
.frame-gallery__title{font-size:16px;font-weight:600;text-align:center;color:var(--text-primary);margin:0}.frame-gallery__sizes{display:flex;justify-content:center;gap:54px;align-items:flex-end}.frame-gallery__size{display:flex;flex-direction:column;align-items:center;gap:16px;color:var(--text-secondary);font-size:12px}.frame-gallery__try{position:relative;display:flex;align-items:center;justify-content:center}.frame-gallery__try-avatar{border-radius:50%;object-fit:cover}.frame-gallery__try-art{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}.frame-gallery__availability{margin:0;color:var(--text-tertiary);font-size:12px;line-height:1.8;text-align:center}
button:focus-visible{outline:none;box-shadow:var(--focus-ring)}@media(max-width:520px){.frame-gallery__sizes{gap:24px}}
</style>
