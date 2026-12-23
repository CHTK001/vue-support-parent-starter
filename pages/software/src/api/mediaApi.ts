/**
 * 无 Key 影音检索 API（@pages/software → /v2/media/search，spring-support-datasearch-starter）。
 *
 * <p>真实请求，不内置 mock；上游不可用时由后端返回空列表与原因。</p>
 */
import { http, unwrapResult } from "@repo/utils";

export type MediaCategory = "music" | "movie" | "tv";

export interface MediaItem {
  id: string | null;
  title: string | null;
  artist: string | null;
  album: string | null;
  genre: string | null;
  releaseDate: string | null;
  durationMillis: number | null;
  score: number | null;
  coverUrl: string | null;
  previewUrl: string | null;
  detailUrl: string | null;
  price: number | null;
  currency: string | null;
  description: string | null;
}

export interface MediaSearchResult {
  source: string | null;
  category: string;
  keyword: string;
  total: number;
  items: MediaItem[];
  unavailableReason: string | null;
}

export async function searchMedia(params: {
  category: MediaCategory;
  keyword: string;
  limit?: number;
  country?: string;
}): Promise<MediaSearchResult> {
  return unwrapResult<MediaSearchResult>(
    await http().get("/v2/media/search").query({
      category: params.category,
      keyword: params.keyword,
      limit: params.limit ?? 20,
      ...(params.country ? { country: params.country } : {}),
    }),
  );
}
