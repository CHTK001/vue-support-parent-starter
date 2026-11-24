<template>
    <!-- 流式 Markdown：按帧合并后直接渲染，可靠支持同屏多个流式气泡 -->
    <div class="markdown-content">
        <div ref="markdownContainerRef"></div>
        <!-- 结果图灯箱：点击 Markdown 里的图片放大查看（web 上色等大图结果） -->
        <ElImageViewer
            v-if="lightbox.visible && !lightbox.compare"
            :url-list="[lightbox.url]"
            :z-index="3000"
            @close="closeLightbox"
        />
        <!-- 前后对比滑块：同轮用户附件为原图，左原图 / 右结果，拖动中缝手柄比变化 -->
        <div
            v-if="lightbox.visible && lightbox.compare"
            class="md-compare-overlay"
            @pointerdown="onComparePointerDown"
        >
            <div class="md-compare-stage">
                <img
                    class="md-compare-img md-compare-img--before"
                    :src="lightbox.before"
                    :alt="t('common.original')"
                    draggable="false"
                />
                <img
                    class="md-compare-img md-compare-img--after"
                    :src="lightbox.url"
                    :alt="lightbox.alt"
                    draggable="false"
                    :style="{ clipPath: 'inset(0 0 0 ' + comparePos + '%)' }"
                />
                <div class="md-compare-divider" :style="{ left: comparePos + '%' }"></div>
                <div class="md-compare-handle" :style="{ left: comparePos + '%' }">
                    <span>‹</span>
                    <span>›</span>
                </div>
                <span class="md-compare-label md-compare-label--before">{{ t('common.original') }}</span>
                <span class="md-compare-label md-compare-label--after">{{ t('common.colorized') }}</span>
            </div>
            <button type="button" class="md-compare-close" aria-label="close" @click="closeLightbox">×</button>
        </div>
        <div v-if="lightbox.visible" class="md-lightbox-toolbar">
            <button
                v-if="lightbox.before"
                type="button"
                class="md-lightbox-download md-lightbox-toggle"
                @click="toggleCompare"
            >
                {{ lightbox.compare ? t('common.viewLarge') : t('common.compare') }}
            </button>
            <button type="button" class="md-lightbox-download" @click="downloadLightbox">
                ⬇ {{ t('common.download') }}
            </button>
        </div>
    </div>
</template>
<script setup lang="ts">
import { watch, ref, reactive, onMounted, onBeforeUnmount, defineAsyncComponent } from 'vue';
import { useI18n } from 'vue-i18n';
import { useMarkdown } from "../../composables/useMarkdown";
import { usePopup } from "../../composables/usePopup";
import { previewUrl } from "../../utils/workspacePreview";

// 灯箱按需异步加载，不给首屏增加 element-plus 图片查看器体积
const ElImageViewer = defineAsyncComponent(() =>
    import('element-plus').then((m) => m.ElImageViewer));

const { marked } = useMarkdown()
const { t } = useI18n();
const { toast } = usePopup();

// 定义 Props - 类型化
const props = defineProps<{
    content: string;
}>();

const markdownContainerRef = ref<HTMLElement | null>(null);
let rafId = 0;

/**
 * 直接解析并渲染最新 Markdown。
 * 流式增量场景下每帧只渲染一次，内容仅追加，不会产生可见闪烁。
 */
const render = () => {
    const el = markdownContainerRef.value;
    if (!el) return;
    const raw = props.content ?? '';
    if (!raw.trim()) {
        if (el.innerHTML) el.innerHTML = '';
        return;
    }
    try {
        const parsed = marked.parse(raw);
        if (typeof parsed === 'string') {
            if (parsed !== el.innerHTML) el.innerHTML = parsed;
            ensurePreviewButtons(el);
        } else if (parsed instanceof Promise) {
            parsed.then((h) => {
                if (typeof h === 'string' && h !== el.innerHTML) el.innerHTML = h;
                ensurePreviewButtons(el);
            }).catch(() => { el.innerText = raw; });
        }
    } catch (error) {
        console.error('[Markdown] 解析错误:', error);
        el.innerText = raw;
    }
};

/** 合并同一帧内的多次内容更新，避免过度解析 */
const scheduleRender = () => {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => { rafId = 0; render(); });
};

// ── HTML / SVG 代码块内建预览 ──

/** 可直接预览的代码语言 */
const PREVIEWABLE_LANGS = new Set(['html', 'svg']);
/** 超过该字符数的代码块不生成预览（data URL 过大没有意义） */
const MAX_PREVIEW_CHARS = 200 * 1024;

/** 读取代码块语言；xml 内联 svg 也按 svg 预览 */
function previewLangOf(codeEl: Element): string {
    const lang = Array.from(codeEl.classList)
        .find((cls) => cls.startsWith('language-'))
        ?.slice('language-'.length) ?? '';
    if (PREVIEWABLE_LANGS.has(lang)) {
        return lang;
    }
    if (lang === 'xml' && /<svg[\s>]/i.test(codeEl.textContent ?? '')) {
        return 'svg';
    }
    return '';
}

/**
 * 渲染后为可预览的代码块头部补充「预览」按钮。
 * 点击用文档级委托监听（onDelegatedClick），无需逐按钮绑定。
 */
function ensurePreviewButtons(root: HTMLElement): void {
    const blocks = root.querySelectorAll('.custom-code-block');
    blocks.forEach((block) => {
        if (block.querySelector('.md-preview-button, .md-preview-open')) {
            return;
        }
        const codeEl = block.querySelector('pre code');
        if (!codeEl || !previewLangOf(codeEl)) {
            return;
        }
        const header = block.querySelector('.code-header');
        if (!header) {
            return;
        }
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'md-preview-button';
        btn.title = t('chat.workspace.codePreview');
        btn.setAttribute('aria-label', t('chat.workspace.codePreview'));
        btn.textContent = '▣';
        header.appendChild(btn);
        const openBtn = document.createElement('button');
        openBtn.type = 'button';
        openBtn.className = 'md-preview-open';
        openBtn.title = t('chat.workspace.openInNewTab');
        openBtn.setAttribute('aria-label', t('chat.workspace.openInNewTab'));
        openBtn.textContent = '↗';
        header.appendChild(openBtn);
    });
}

/** 把代码源码包成独立 HTML 文档（SVG 居中在白底上展示） */
function buildPreviewDocument(source: string, lang: string): string {
    if (lang === 'svg') {
        return `<!doctype html><html><head><meta charset="utf-8"><style>`
            + `html,body{margin:0;height:100%;display:flex;align-items:center;justify-content:center;background:#fff}`
            + `svg{max-width:96%;max-height:96%}</style></head><body>${source}</body></html>`;
    }
    return `<!doctype html><html><head><meta charset="utf-8"></head><body>${source}</body></html>`;
}

/** 文档级委托点击：图片灯箱 + 代码块复制 + HTML/SVG 预览（渲染器只产出 DOM，交互统一在这里挂） */
function onDelegatedClick(event: MouseEvent): void {
    const target = event.target as HTMLElement | null;
    if (!target) {
        return;
    }
    // Markdown 图片 → 灯箱放大（只认本组件渲染出来的图，避免劫持页面其它区域的点击）
    const img = target instanceof Element ? (target.closest('img') as HTMLImageElement | null) : null;
    if (img && markdownContainerRef.value?.contains(img)) {
        event.preventDefault();
        openLightbox(img);
        return;
    }
    // 代码块一键复制（useMarkdown 渲染器在 .code-header 里内置 .copy-code-button）
    const copyButton = target instanceof Element ? target.closest('.copy-code-button') : null;
    if (copyButton) {
        copyCodeBlock(copyButton as HTMLElement);
        return;
    }
    const isPreviewButton = target.classList?.contains('md-preview-button') ?? false;
    const isOpenButton = target.classList?.contains('md-preview-open') ?? false;
    if (!isPreviewButton && !isOpenButton) {
        return;
    }
    const block = target.closest('.custom-code-block');
    const codeEl = block?.querySelector('pre code');
    const source = codeEl?.textContent ?? '';
    // 不可预览时明确告知，不再静默失败
    if (!source.trim()) {
        pushPreviewHint(t('chat.workspace.previewEmpty'));
        return;
    }
    if (source.length > MAX_PREVIEW_CHARS) {
        pushPreviewHint(t('chat.workspace.previewTooLarge'));
        return;
    }
    const html = buildPreviewDocument(source, previewLangOf(codeEl as Element));
    if (isOpenButton) {
        openPreviewInNewTab(html);
        return;
    }
    const url = `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
    void previewUrl(url);
}

/** 预览不可用时的轻提示（动态引入 element-plus，避免新增顶部静态依赖） */
function pushPreviewHint(message: string): void {
    import('element-plus').then(({ ElMessage }) => {
        ElMessage.warning(message);
    });
}

/** 在新标签页打开预览：data: URL 会被浏览器拦截顶层导航，改用同源 Blob URL */
function openPreviewInNewTab(html: string): void {
    let blobUrl = '';
    try {
        blobUrl = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    } catch {
        return;
    }
    const win = window.open(blobUrl, '_blank');
    if (win) {
        // 切断 opener，避免模型生成的页面反向操纵本页
        win.opener = null;
    } else {
        // 弹窗被拦截时退回内建预览
        void previewUrl(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    }
}

/** 复制代码块内容到剪贴板，轻提示告知结果 */
function copyCodeBlock(button: HTMLElement): void {
    const block = button.closest('.custom-code-block');
    const codeEl = block?.querySelector('pre code') ?? block?.querySelector('code');
    const text = codeEl?.textContent ?? '';
    if (!text.trim()) {
        return;
    }
    navigator.clipboard.writeText(text).then(() => {
        toast.success(t('chat.turn.codeCopied'));
    }).catch(() => {
        toast.error(t('common.copyFailed'));
    });
}

// ── 图片灯箱与下载（web 上色等结果图：点开放大、前后对比、一键保存） ──

const lightbox = reactive({ visible: false, url: '', alt: '', before: '', compare: false });
/** 对比滑块位置（0~100，百分比；50 = 中缝） */
const comparePos = ref(50);
let compareDragging = false;

function openLightbox(img: HTMLImageElement): void {
    const src = img.currentSrc || img.src;
    if (!src) {
        return;
    }
    lightbox.url = src;
    lightbox.alt = img.getAttribute('alt') ?? '';
    // 同一轮次里的用户上传附件作为「原图」：找到就默认进入前后对比模式
    lightbox.before = findBeforeImage(img, src);
    lightbox.compare = !!lightbox.before;
    comparePos.value = 50;
    lightbox.visible = true;
}

/** 在同一轮次（.turn-wrapper）里找用户上传的原图附件，作为对比基线。
 *  只认附件容器 .file-list 里的图——user-section 里还有用户头像，不能误当原图。 */
function findBeforeImage(img: HTMLImageElement, resultSrc: string): string {
    const turn = img.closest('.turn-wrapper');
    if (!turn) {
        return '';
    }
    let found = '';
    turn.querySelectorAll('.user-section .file-list img').forEach((node) => {
        const el = node as HTMLImageElement;
        const src = el.currentSrc || el.src;
        if (!found && src && src !== resultSrc) {
            found = src;
        }
    });
    return found;
}

/** 灯箱在「前后对比滑块」与「放大查看器」之间切换 */
function toggleCompare(): void {
    if (!lightbox.before) {
        return;
    }
    lightbox.compare = !lightbox.compare;
}

function closeLightbox(): void {
    lightbox.visible = false;
}

/** 按下任意处开始拖动对比中缝（关闭按钮除外） */
function onComparePointerDown(event: PointerEvent): void {
    if ((event.target as HTMLElement | null)?.closest('.md-compare-close')) {
        return;
    }
    compareDragging = true;
    updateComparePos(event.clientX);
    window.addEventListener('pointermove', onComparePointerMove);
    window.addEventListener('pointerup', onComparePointerUp);
}

function onComparePointerMove(event: PointerEvent): void {
    if (compareDragging) {
        updateComparePos(event.clientX);
    }
}

function onComparePointerUp(): void {
    compareDragging = false;
    window.removeEventListener('pointermove', onComparePointerMove);
    window.removeEventListener('pointerup', onComparePointerUp);
}

function updateComparePos(clientX: number): void {
    const stage = document.querySelector('.md-compare-stage') as HTMLElement | null;
    if (!stage) {
        return;
    }
    const rect = stage.getBoundingClientRect();
    if (!rect.width) {
        return;
    }
    const pct = ((clientX - rect.left) / rect.width) * 100;
    comparePos.value = Math.min(100, Math.max(0, pct));
}

/** 对比覆盖层的 Esc 关闭（放大查看器模式的 Esc 由 ElImageViewer 自带处理） */
function onGlobalKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && lightbox.visible && lightbox.compare) {
        closeLightbox();
    }
}

/** 下载文件名：优先用图片 alt，附加时间戳，扩展名按 data: MIME / URL 路径推断 */
function lightboxFileName(): string {
    const src = lightbox.url || '';
    let ext = 'png';
    const mime = /^data:image\/([a-z0-9+.-]+);/i.exec(src);
    if (mime) {
        ext = mime[1].toLowerCase() === 'jpeg' ? 'jpg' : mime[1].toLowerCase();
    } else {
        try {
            const m = /\.([a-z0-9]+)$/i.exec(new URL(src, location.href).pathname);
            if (m) ext = m[1].toLowerCase();
        } catch { /* 非法 URL 时保持默认扩展名 */ }
    }
    const pad = (n: number) => String(n).padStart(2, '0');
    const d = new Date();
    const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
    const base = (lightbox.alt || 'image').replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'image';
    return `${base}-${stamp}.${ext}`;
}

function triggerDownload(href: string, name: string): void {
    const a = document.createElement('a');
    a.href = href;
    a.download = name;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
}

async function downloadLightbox(): Promise<void> {
    const src = lightbox.url;
    if (!src) {
        return;
    }
    const name = lightboxFileName();
    // data: URL 直接落盘；http(s) 先取 blob（跨域直接设 download 会被浏览器忽略）
    if (/^data:/i.test(src)) {
        triggerDownload(src, name);
        return;
    }
    try {
        const resp = await fetch(src);
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        const blob = await resp.blob();
        const objectUrl = URL.createObjectURL(blob);
        triggerDownload(objectUrl, name);
        setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
    } catch {
        triggerDownload(src, name);
    }
}

onMounted(() => {
    render();
    document.addEventListener('click', onDelegatedClick);
    document.addEventListener('keydown', onGlobalKeydown);
});

watch(
    () => props.content,
    () => scheduleRender(),
);

onBeforeUnmount(() => {
    if (rafId) cancelAnimationFrame(rafId);
    document.removeEventListener('click', onDelegatedClick);
    document.removeEventListener('keydown', onGlobalKeydown);
    onComparePointerUp();
});
</script>

<style>
/* 预览按钮是运行时动态创建的，scoped 样式不生效，这里用全局样式；
   只挂在 .code-header 下，不影响其它区域。 */
.md-preview-button,
.md-preview-open {
    appearance: none;
    border: 1px solid var(--el-border-color-lighter);
    background: transparent;
    color: var(--el-text-color-secondary);
    font-size: 11px;
    line-height: 1;
    padding: 2px 6px;
    border-radius: 4px;
    cursor: pointer;
    transition: color 0.15s ease, border-color 0.15s ease;
}

.md-preview-button:hover,
.md-preview-open:hover {
    color: var(--el-color-primary);
    border-color: var(--el-color-primary-light-5);
}

/* 图片灯箱顶部的下载工具条：浮在遮罩上（viewer z-index 3000，工具条再高一级） */
.md-lightbox-toolbar {
    position: fixed;
    top: 18px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 3100;
    display: flex;
    align-items: center;
    gap: 10px;
}

.md-lightbox-download {
    appearance: none;
    border: 1px solid color-mix(in srgb, var(--media-white) 35%, transparent);
    background: color-mix(in srgb, var(--media-black) 45%, transparent);
    color: var(--media-white);
    font-size: 13px;
    line-height: 1;
    padding: 7px 14px;
    border-radius: 6px;
    cursor: pointer;
    transition: background 0.15s ease, border-color 0.15s ease;
}

.md-lightbox-download:hover {
    background: color-mix(in srgb, var(--media-black) 65%, transparent);
    border-color: color-mix(in srgb, var(--media-white) 60%, transparent);
}

/* 前后对比覆盖层：左原图 / 右结果，拖动中缝手柄比较变化 */
.md-compare-overlay {
    position: fixed;
    inset: 0;
    z-index: 3000;
    background: color-mix(in srgb, var(--media-black) 88%, transparent);
    display: flex;
    align-items: center;
    justify-content: center;
    user-select: none;
}

.md-compare-stage {
    position: relative;
    max-width: 92vw;
    max-height: 82vh;
    cursor: ew-resize;
}

.md-compare-img {
    display: block;
    max-width: 92vw;
    max-height: 82vh;
    width: auto;
    height: auto;
    pointer-events: none;
}

/* 结果图与原图同比例（上色只缩放不裁剪），绝对定位铺满同一盒子即精确重合 */
.md-compare-img--after {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
}

.md-compare-divider {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2px;
    margin-left: -1px;
    background: color-mix(in srgb, var(--media-white) 90%, transparent);
    box-shadow: 0 0 8px color-mix(in srgb, var(--media-black) 60%, transparent);
    pointer-events: none;
}

.md-compare-handle {
    position: absolute;
    top: 50%;
    transform: translate(-50%, -50%);
    width: 40px;
    height: 40px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--media-white) 92%, transparent);
    color: color-mix(in srgb, var(--media-black) 80%, var(--media-white));
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 2px;
    font-size: 16px;
    line-height: 1;
    box-shadow: 0 2px 10px color-mix(in srgb, var(--media-black) 50%, transparent);
    pointer-events: none;
}

.md-compare-label {
    position: absolute;
    bottom: 14px;
    padding: 4px 12px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--media-black) 55%, transparent);
    color: var(--media-white);
    font-size: 12px;
    line-height: 1.4;
    pointer-events: none;
}

.md-compare-label--before {
    left: 14px;
}

.md-compare-label--after {
    right: 14px;
}

.md-compare-close {
    position: absolute;
    top: 18px;
    right: 22px;
    width: 36px;
    height: 36px;
    border: none;
    border-radius: 50%;
    background: color-mix(in srgb, var(--media-white) 14%, transparent);
    color: var(--media-white);
    font-size: 22px;
    line-height: 1;
    cursor: pointer;
    transition: background 0.15s ease;
}

.md-compare-close:hover {
    background: color-mix(in srgb, var(--media-white) 28%, transparent);
}
</style>
