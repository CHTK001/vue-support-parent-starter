/** Microsoft Fluent UI file-type SVGs, bundled locally with their original colors. */
import { FILE_ICON_EXTENSIONS } from "./extensions";

const icons: Readonly<Record<string, string>> = {
  folder: new URL("./folder.svg", import.meta.url).href,
  genericfile: new URL("./genericfile.svg", import.meta.url).href,
  docx: new URL("./docx.svg", import.meta.url).href,
  dotx: new URL("./dotx.svg", import.meta.url).href,
  xlsx: new URL("./xlsx.svg", import.meta.url).href,
  xltx: new URL("./xltx.svg", import.meta.url).href,
  pptx: new URL("./pptx.svg", import.meta.url).href,
  ppsx: new URL("./ppsx.svg", import.meta.url).href,
  potx: new URL("./potx.svg", import.meta.url).href,
  pdf: new URL("./pdf.svg", import.meta.url).href,
  txt: new URL("./txt.svg", import.meta.url).href,
  code: new URL("./code.svg", import.meta.url).href,
  xml: new URL("./xml.svg", import.meta.url).href,
  zip: new URL("./zip.svg", import.meta.url).href,
  archive: new URL("./archive.svg", import.meta.url).href,
  photo: new URL("./photo.svg", import.meta.url).href,
  audio: new URL("./audio.svg", import.meta.url).href,
  video: new URL("./video.svg", import.meta.url).href,
  exe: new URL("./exe.svg", import.meta.url).href,
  font: new URL("./font.svg", import.meta.url).href,
  model: new URL("./model.svg", import.meta.url).href,
  vector: new URL("./vector.svg", import.meta.url).href,
  rtf: new URL("./rtf.svg", import.meta.url).href,
  email: new URL("./email.svg", import.meta.url).href,
  csv: new URL("./csv.svg", import.meta.url).href,
  html: new URL("./html.svg", import.meta.url).href,
  md: new URL("./md.svg", import.meta.url).href,
  accdb: new URL("./accdb.svg", import.meta.url).href,
};

const kindFallback: Readonly<Record<string, string>> = {
  folder: "folder", package: "exe", archive: "archive", image: "photo",
  text: "txt", code: "code", media: "video",
};

/** Extension matching only affects presentation; business classification stays with the API. */
export function fileIconUrl(name: string): string {
  return icons[name] ?? icons.genericfile;
}

/**
 * 解析图标名（`folder` / `code` / `md` / `xml` …），供需要自行换色 / 复用的宿主使用。
 *
 * <p>只做查表，不产出 URL；{@link resolveFileIcon} 与 ReFileIcon 的 `icon` 入参都走它。</p>
 */
export function resolveFileIconName(options: { name?: string; ext?: string; directory?: boolean; kind?: string }): string {
  if (options.directory || options.kind === "folder") return "folder";
  const parts = options.name?.split(".").slice(1) ?? [];
  const extension = (options.ext || parts[parts.length - 1] || "").replace(/^\./, "").toLowerCase();
  return FILE_ICON_EXTENSIONS[extension] ?? kindFallback[options.kind ?? ""] ?? "genericfile";
}

/** Extension matching only affects presentation; business classification stays with the API. */
export function resolveFileIcon(options: { name?: string; ext?: string; directory?: boolean; kind?: string }): string {
  return fileIconUrl(resolveFileIconName(options));
}
