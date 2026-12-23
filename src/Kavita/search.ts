/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Kavita Extension Contributors */

import type { PagedResults, SearchQuery, SearchResultItem, SortingOption } from "@paperback/types";

import {
  COMBINATION,
  COMPARISON,
  FILTER_FIELD,
  KAVITA_PERSON_ROLES,
  SORT_FIELD,
  UNSUPPORTED_LIBRARY_TYPES,
  type FilterStatement,
  type KavitaLibrary,
  type KavitaSearchMetadata,
  type KavitaSeries,
  type SeriesFilter,
} from "./models";
import { apiGet, apiPost, imageUrl, isUnavailable } from "./requests";
import { getOptions, isConfigured } from "./settings";

type KavitaSearchResponse = {
  series?: KavitaSeries[];
  genres?: { id: number }[];
  tags?: { id: number }[];
  persons?: { id: number }[];
};

type Sort = { sortField: number; isAscending: boolean };

export const seriesId = (series: KavitaSeries) => series.seriesId ?? series.id ?? 0;

function seriesTile(series: KavitaSeries): SearchResultItem {
  const id = seriesId(series);
  return {
    mangaId: `${id}`,
    title: series.name ?? "Unknown Title",
    imageUrl: imageUrl(`/image/series-cover?seriesId=${id}`),
  };
}

export function unsupportedLibraryIds(libraries: KavitaLibrary[]): Set<number> {
  return new Set(
    libraries.filter((l) => UNSUPPORTED_LIBRARY_TYPES.includes(l.type)).map((l) => l.id),
  );
}

// Library ids to hide when "exclude unsupported" is on.
export async function getExcludedLibraryIds(exclude: boolean): Promise<Set<number>> {
  return exclude
    ? unsupportedLibraryIds(await apiGet<KavitaLibrary[]>("/Library/libraries"))
    : new Set();
}

const statement = (field: number, comparison: number, value: string): FilterStatement => ({
  field,
  comparison,
  value,
});

export function exclusionStatements(excluded: Set<number>): FilterStatement[] {
  return excluded.size === 0
    ? []
    : [statement(FILTER_FIELD.libraries, COMPARISON.notContains, [...excluded].join(","))];
}

export function seriesFilter(
  statements: FilterStatement[],
  sortOptions?: Sort,
  combination: number = COMBINATION.and,
): SeriesFilter {
  return { statements, combination, sortOptions, limitTo: 0 };
}

// One "is any of" statement for each kind of tag that was selected.
function tagStatements(includedTags: string[]): FilterStatement[] {
  const idsByField = new Map<number, string[]>();
  const add = (field: number | undefined, id: string | undefined) => {
    if (field === undefined || id === undefined) return;
    idsByField.set(field, [...(idsByField.get(field) ?? []), id]);
  };

  for (const tag of includedTags) {
    const [, group, id] = /^(genres|tags)-(\d+)$/.exec(tag) ?? [];
    if (group) {
      add(group === "genres" ? FILTER_FIELD.genres : FILTER_FIELD.tags, id);
      continue;
    }
    const [, role, personId] = /^people-(\d+)\.(\d+)$/.exec(tag) ?? [];
    add(KAVITA_PERSON_ROLES.find((r) => r.role === Number(role))?.field, personId);
  }

  return [...idsByField].map(([field, ids]) =>
    statement(field, COMPARISON.contains, ids.join(",")),
  );
}

// Statements matching series that share a genre, tag or person with a result.
function relatedStatements(result: KavitaSearchResponse): FilterStatement[] {
  const any = (field: number, items: { id: number }[] | undefined) =>
    items?.length
      ? [statement(field, COMPARISON.contains, items.map((item) => item.id).join(","))]
      : [];

  return [
    ...any(FILTER_FIELD.genres, result.genres),
    ...any(FILTER_FIELD.tags, result.tags),
    // Search results don't say which role a person has, so try every role.
    ...KAVITA_PERSON_ROLES.flatMap((r) => any(r.field, result.persons)),
  ];
}

// Title searches use /Search/search, which also matches ignoring punctuation.
async function searchByTitle(
  title: string,
  excluded: Set<number>,
  recursive: boolean,
  sort: Sort | undefined,
): Promise<KavitaSeries[]> {
  const result = await apiGet<KavitaSearchResponse>(
    `/Search/search?queryString=${encodeURIComponent(title)}`,
  );
  let matches = result.series ?? [];

  const statements = recursive ? relatedStatements(result) : [];
  if (statements.length > 0) {
    const related = await apiPost<KavitaSeries[]>(
      "/Series/all-v2",
      seriesFilter(statements, undefined, COMBINATION.or),
    );
    const seen = new Set(matches.map(seriesId));
    matches = matches.concat(related.filter((series) => !seen.has(seriesId(series))));
  }

  matches = matches.filter((series) => !excluded.has(series.libraryId ?? -1));
  if (sort) {
    const name = (series: KavitaSeries) => series.sortName ?? series.name ?? "";
    matches.sort((a, b) => (sort.isAscending ? 1 : -1) * name(a).localeCompare(name(b)));
  }
  return matches;
}

async function search(
  query: SearchQuery<KavitaSearchMetadata>,
  page: number,
  sort: Sort | undefined,
): Promise<PagedResults<SearchResultItem>> {
  const { pageSize, excludeUnsupportedLibrary, enableRecursiveSearch } = getOptions();
  const includedTags = query.metadata?.includedTags ?? [];
  const excluded = await getExcludedLibraryIds(excludeUnsupportedLibrary);

  if (query.title && includedTags.length === 0) {
    const matches = await searchByTitle(query.title, excluded, enableRecursiveSearch, sort);
    const items = matches.slice(page * pageSize, (page + 1) * pageSize).map(seriesTile);
    return {
      items,
      metadata: (page + 1) * pageSize < matches.length ? { page: page + 1 } : undefined,
    };
  }

  // Everything else is filtered, sorted and paged by the server. With nothing
  // to search for or sort by, show what was added recently.
  const paging = `?PageNumber=${page + 1}&PageSize=${pageSize}`;
  const browsing = !query.title && includedTags.length === 0 && !sort;
  const statements = [
    ...(query.title ? [statement(FILTER_FIELD.seriesName, COMPARISON.matches, query.title)] : []),
    ...tagStatements(includedTags),
    ...exclusionStatements(excluded),
  ];
  const series = await apiPost<KavitaSeries[]>(
    `${browsing ? "/Series/recently-added-v2" : "/Series/all-v2"}${paging}`,
    seriesFilter(
      statements,
      browsing ? undefined : (sort ?? { sortField: SORT_FIELD.sortName, isAscending: true }),
    ),
  );

  return {
    items: series.map(seriesTile),
    metadata: series.length < pageSize ? undefined : { page: page + 1 },
  };
}

export async function performSearch(
  query: SearchQuery<KavitaSearchMetadata>,
  metadata: KavitaSearchMetadata | undefined,
  sortingOption: SortingOption | undefined,
): Promise<PagedResults<SearchResultItem>> {
  // Called for global search too; must not throw when the server is unavailable.
  if (!isConfigured()) {
    return { items: [] };
  }

  const [, field, direction] = /^(\d+)-(asc|desc)$/.exec(sortingOption?.id ?? "") ?? [];
  const sort = field ? { sortField: Number(field), isAscending: direction === "asc" } : undefined;

  try {
    return await search(query, metadata?.page ?? 0, sort);
  } catch (error) {
    if (isUnavailable(error)) {
      console.log(`Kavita search skipped: ${String(error)}`);
      return { items: [] };
    }
    throw error;
  }
}

// Sorting options offered to Paperback's search UI.
export function defaultSortOptions(): SortingOption[] {
  return [
    { id: "default", label: "Best Match" },
    { id: `${SORT_FIELD.sortName}-asc`, label: "Name (A-Z)" },
    { id: `${SORT_FIELD.sortName}-desc`, label: "Name (Z-A)" },
  ];
}
