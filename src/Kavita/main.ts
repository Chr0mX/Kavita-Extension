/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Kavita Extension Contributors */

import {
  BasicRateLimiter,
  ContentRating,
  DiscoverSectionType,
  type AdvancedSearchForm,
  type Chapter,
  type ChapterDetails,
  type ChapterReadActionQueueProcessingResult,
  type DiscoverSection,
  type DiscoverSectionItem,
  type ExtensionImpl,
  type Form,
  type MangaProgress,
  type PagedResults,
  type SearchQuery,
  type SearchResultItem,
  type SortingOption,
  type SourceManga,
  type Tag,
  type TagSection,
  type TrackedMangaChapterReadAction,
} from "@paperback/types";

import { buildChapterEntries, furthestRead, kavitaDate, type KavitaVolume } from "./chapters";
import { KavitaAdvancedSearchForm, KavitaProgressManagementForm, SettingsForm } from "./forms";
import {
  FILTER_FIELD,
  COMPARISON,
  KAVITA_PERSON_ROLES,
  KAVITA_PUBLICATION_STATUS,
  SORT_FIELD,
  type KavitaLibrary,
  type KavitaMetadataItem,
  type KavitaPerson,
  type KavitaSearchMetadata,
  type KavitaSeries,
  type KavitaSeriesMetadata,
} from "./models";
import type KavitaConfig from "./pbconfig";
import { apiGet, apiPost, imageUrl, isUnavailable, KavitaError } from "./requests";
import {
  defaultSortOptions,
  exclusionStatements,
  getExcludedLibraryIds,
  performSearch,
  seriesFilter,
  seriesId,
  unsupportedLibraryIds,
} from "./search";
import { getOptions, isConfigured, purgeRetiredSecrets } from "./settings";

// How many pages of nothing but hidden series to skip in one go.
const MAX_HIDDEN_PAGES = 10;

// Kavita AgeRating: 9-11 are the mature ratings, 12-14 are adults only.
function contentRatingFor(ageRating = 0): ContentRating {
  if (ageRating >= 12) return ContentRating.ADULT;
  return ageRating >= 9 ? ContentRating.MATURE : ContentRating.EVERYONE;
}

function plainText(html: string): string {
  const text = html.replace(/<br\s*\/?>|<\/p>/gi, "\n").replace(/<[^>]+>/g, "");
  return Application.decodeHTMLEntities(text).trim();
}

export class KavitaExtension implements ExtensionImpl<typeof KavitaConfig> {
  // Kavita reader/image page requests have no file extension, so they are not
  // detected as images; a higher allowance keeps long-chapter prefetch smooth.
  mainRateLimiter = new BasicRateLimiter("main", {
    numberOfRequests: 20,
    bufferInterval: 1,
    ignoreImages: true,
  });

  async initialise(): Promise<void> {
    purgeRetiredSecrets();
    this.mainRateLimiter.registerInterceptor();
  }

  async getSettingsForm(): Promise<Form> {
    return new SettingsForm();
  }

  // ----- Discover -----

  async getDiscoverSections(): Promise<DiscoverSection[]> {
    if (!isConfigured()) {
      return [];
    }

    let libraries: KavitaLibrary[];
    try {
      libraries = await apiGet<KavitaLibrary[]>("/Library/libraries");
    } catch (error) {
      if (!isUnavailable(error)) throw error;
      console.log(`Kavita home sections skipped: ${String(error)}`);
      return [];
    }

    const { showOnDeck, showRecentlyUpdated, showNewlyAdded, excludeUnsupportedLibrary } =
      getOptions();
    const excluded = excludeUnsupportedLibrary
      ? unsupportedLibraryIds(libraries)
      : new Set<number>();
    const section = (id: string, title: string): DiscoverSection => ({
      id,
      title,
      type: DiscoverSectionType.simpleCarousel,
    });

    return [
      ...(showOnDeck ? [section("ondeck", "On Deck")] : []),
      ...(showRecentlyUpdated ? [section("recentlyupdated", "Recently Updated")] : []),
      ...(showNewlyAdded ? [section("newlyadded", "Newly Added")] : []),
      ...libraries
        .filter((library) => !excluded.has(library.id))
        .map((library) => section(`library-${library.id}`, library.name)),
    ];
  }

  async getDiscoverSectionItems(
    section: DiscoverSection,
    metadata: { page: number } | undefined,
  ): Promise<PagedResults<DiscoverSectionItem>> {
    const { pageSize, excludeUnsupportedLibrary } = getOptions();
    // A library's own section holds nothing from any other library.
    const excluded = section.id.startsWith("library-")
      ? new Set<number>()
      : await getExcludedLibraryIds(excludeUnsupportedLibrary);
    const visible = (series: KavitaSeries[]) =>
      series.filter((s) => !excluded.has(s.libraryId ?? -1));
    let page = metadata?.page ?? 1;

    if (section.id === "recentlyupdated") {
      // Kavita groups this list in a way that repeats series across its own
      // pages, so fetch it whole and slice it here.
      const all = visible(await apiPost<KavitaSeries[]>("/Series/recently-updated-series", {}));
      return {
        items: all.slice((page - 1) * pageSize, page * pageSize).map(discoverItem),
        metadata: page * pageSize < all.length ? { page: page + 1 } : undefined,
      };
    }

    const fetchPage = () => {
      const paging = `?PageNumber=${page}&PageSize=${pageSize}`;
      // On Deck, Recently Added and the library listing are POST endpoints.
      if (section.id === "ondeck") {
        return apiPost<KavitaSeries[]>(`/Series/on-deck${paging}`, {});
      }
      if (section.id === "newlyadded") {
        return apiPost<KavitaSeries[]>(
          `/Series/recently-added-v2${paging}`,
          seriesFilter(exclusionStatements(excluded)),
        );
      }
      const libraryId = section.id.replace("library-", "");
      return apiPost<KavitaSeries[]>(
        `/Series/v2${paging}`,
        seriesFilter(
          [{ comparison: COMPARISON.equal, field: FILTER_FIELD.libraries, value: libraryId }],
          { sortField: SORT_FIELD.sortName, isAscending: true },
        ),
      );
    };

    // Hidden series are removed here, so read on until there is something to
    // show, within reason.
    let series: KavitaSeries[];
    let shown: KavitaSeries[];
    let requests = 0;
    do {
      series = await fetchPage();
      shown = visible(series);
      page++;
    } while (shown.length === 0 && series.length >= pageSize && ++requests < MAX_HIDDEN_PAGES);

    return {
      items: shown.map(discoverItem),
      metadata: series.length < pageSize ? undefined : { page },
    };
  }

  // ----- Search -----

  async getAdvancedSearchForm(
    query: SearchQuery<KavitaSearchMetadata>,
  ): Promise<AdvancedSearchForm> {
    const selected = query.metadata?.includedTags ?? [];

    const [genres, tags, roles] = await Promise.all([
      apiGet<KavitaMetadataItem[]>("/Metadata/genres"),
      apiGet<KavitaMetadataItem[]>("/Metadata/tags"),
      // Kavita only says who has a role when asked one role at a time.
      Promise.all(
        KAVITA_PERSON_ROLES.map(async ({ role, label }) => ({
          role,
          label,
          people: await apiGet<KavitaPerson[]>(`/Metadata/people-by-role?role=${role}`),
        })),
      ),
    ]);

    const tagSection = (id: string, title: string, items: KavitaMetadataItem[]): TagSection => ({
      id,
      title,
      tags: items.map((item) => ({ id: `${id}-${item.id}`, title: item.title })),
    });

    const appearances = new Map<number, number>();
    for (const { people } of roles) {
      for (const { id } of people) appearances.set(id, (appearances.get(id) ?? 0) + 1);
    }
    const peopleTags: Tag[] = roles.flatMap(({ role, label, people }) =>
      people.map((person) => ({
        id: `people-${role}.${person.id}`,
        // Name the role only for people who have more than one.
        title: (appearances.get(person.id) ?? 0) > 1 ? `${person.name} (${label})` : person.name,
      })),
    );
    peopleTags.sort((a, b) => a.title.localeCompare(b.title));

    return new KavitaAdvancedSearchForm(
      tagSection("genres", "Genres", genres),
      tagSection("tags", "Tags", tags),
      { id: "people", title: "People", tags: peopleTags },
      selected,
    );
  }

  async getSortingOptions(): Promise<SortingOption[]> {
    return defaultSortOptions();
  }

  async getSearchResults(
    query: SearchQuery<KavitaSearchMetadata>,
    metadata?: KavitaSearchMetadata,
    sortingOption?: SortingOption,
  ): Promise<PagedResults<SearchResultItem>> {
    return performSearch(query, metadata, sortingOption);
  }

  // ----- Manga details -----

  async getMangaDetails(mangaId: string): Promise<SourceManga> {
    const [series, meta] = await Promise.all([
      apiGet<KavitaSeries>(`/Series/${mangaId}`),
      apiGet<KavitaSeriesMetadata>(`/Series/metadata?seriesId=${mangaId}`),
    ]);

    const tagGroups: TagSection[] = (["genres", "tags"] as const).map((group) => ({
      id: group,
      title: group === "genres" ? "Genres" : "Tags",
      tags: (meta[group] ?? []).map((t) => ({ id: `${group}-${t.id}`, title: t.title })),
    }));

    const name = series.name ?? "Unknown Title";
    const otherNames = [series.localizedName, series.originalName].filter(
      (title): title is string => !!title && title !== name,
    );
    const cover = imageUrl(`/image/series-cover?seriesId=${mangaId}`);

    return {
      mangaId,
      mangaInfo: {
        thumbnailUrl: cover,
        synopsis: plainText(meta.summary ?? "") || "No synopsis.",
        primaryTitle: name,
        secondaryTitles: [...new Set(otherNames)],
        contentRating: contentRatingFor(meta.ageRating),
        status: KAVITA_PUBLICATION_STATUS[meta.publicationStatus ?? -1] ?? "Unknown",
        author: (meta.writers ?? []).map((w) => w.name).join(", "),
        artist: (meta.pencillers ?? []).map((p) => p.name).join(", "),
        rating: series.userRating,
        tagGroups,
        artworkUrls: [cover],
      },
    };
  }

  // ----- Chapters -----

  async getChapters(sourceManga: SourceManga, sinceDate?: Date): Promise<Chapter[]> {
    void sinceDate;
    const volumes = await apiGet<KavitaVolume[]>(`/Series/volumes?seriesId=${sourceManga.mangaId}`);
    return buildChapterEntries(sourceManga, volumes).map((entry) => entry.chapter);
  }

  async getChapterDetails(chapter: Chapter): Promise<ChapterDetails> {
    const info = await apiGet<{ pages?: number }>(`/Series/chapter?chapterId=${chapter.chapterId}`);
    if (!info.pages) {
      throw new KavitaError(
        "Kavita reports no pages for this chapter. Try scanning the series on the server.",
      );
    }

    return {
      id: chapter.chapterId,
      mangaId: chapter.sourceManga.mangaId,
      pages: Array.from({ length: info.pages }, (_, i) =>
        imageUrl(`/Reader/image?chapterId=${chapter.chapterId}&page=${i}&extractPdf=true`),
      ),
    };
  }

  // ----- Reading progress -----

  async getMangaProgress(sourceManga: SourceManga): Promise<MangaProgress | undefined> {
    const volumes = await apiGet<KavitaVolume[]>(`/Series/volumes?seriesId=${sourceManga.mangaId}`);
    const last = furthestRead(buildChapterEntries(sourceManga, volumes));
    if (!last) {
      return undefined;
    }

    return {
      sourceManga,
      lastReadChapter: last.chapter,
      lastReadTime: kavitaDate(last.source.lastReadingProgressUtc, true),
    };
  }

  async getMangaProgressManagementForm(sourceManga: SourceManga): Promise<Form> {
    const { mangaId } = sourceManga;
    const [series, review] = await Promise.all([
      apiGet<KavitaSeries>(`/Series/${mangaId}`),
      // The form still works if the review cannot be read.
      ownReview(parseInt(mangaId, 10)).catch(() => ""),
    ]);
    return new KavitaProgressManagementForm(mangaId, {
      title: series.name ?? "Unknown Title",
      pagesRead: series.pagesRead ?? 0,
      pages: series.pages ?? 0,
      rating: series.userRating ?? 0,
      review,
    });
  }

  // Marks chapters read with one request per series.
  async processChapterReadActionQueue(
    actions: TrackedMangaChapterReadAction[],
  ): Promise<ChapterReadActionQueueProcessingResult> {
    const successfulItems: string[] = [];
    const failedItems: string[] = [];

    const bySeries = new Map<string, TrackedMangaChapterReadAction[]>();
    for (const action of actions) {
      const { mangaId } = action.sourceManga;
      bySeries.set(mangaId, [...(bySeries.get(mangaId) ?? []), action]);
    }

    for (const [mangaId, group] of bySeries) {
      const ids = group.map((action) => action.id);
      try {
        await apiPost("/Reader/mark-multiple-read", {
          seriesId: parseInt(mangaId, 10),
          volumeIds: [],
          chapterIds: group.map((action) => parseInt(action.chapterId, 10)),
          generateReadingSession: true,
        });
        successfulItems.push(...ids);
      } catch {
        failedItems.push(...ids);
      }
    }

    return { successfulItems, failedItems };
  }
}

// The signed in user's review of a series. Kavita added /Review/my-series after
// 0.9.0, so older servers are asked for all of the user's reviews instead.
async function ownReview(seriesId: number): Promise<string> {
  try {
    const mine = await apiGet<{ review?: string }>(`/Review/my-series?seriesId=${seriesId}`);
    return mine.review ?? "";
  } catch (error) {
    if (!(error instanceof KavitaError) || error.status !== 404) throw error;
  }
  const { id } = await apiGet<{ id: number }>("/Account");
  const all = await apiGet<{ seriesId: number; chapterId?: number | null; body?: string }[]>(
    `/Review/all?userId=${id}`,
  );
  return all.find((r) => r.seriesId === seriesId && !r.chapterId)?.body ?? "";
}

function discoverItem(series: KavitaSeries): DiscoverSectionItem {
  const id = seriesId(series);
  return {
    type: "simpleCarouselItem",
    mangaId: `${id}`,
    title: series.seriesName ?? series.name ?? "Unknown Title",
    imageUrl: imageUrl(`/image/series-cover?seriesId=${id}`),
  };
}

export const Kavita = new KavitaExtension();
