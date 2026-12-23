/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Kavita Extension Contributors */

// Kavita publication status codes mapped to human readable strings.
export const KAVITA_PUBLICATION_STATUS: Record<number, string> = {
  0: "Ongoing",
  1: "Hiatus",
  2: "Completed",
  3: "Cancelled",
  4: "Ended",
};

// Kavita's PersonRole ids, each with the series filter field that searches it.
export const KAVITA_PERSON_ROLES = [
  { role: 3, label: "Writer", field: 17 },
  { role: 4, label: "Penciller", field: 16 },
  { role: 5, label: "Inker", field: 15 },
  { role: 6, label: "Colorist", field: 14 },
  { role: 7, label: "Letterer", field: 13 },
  { role: 8, label: "Cover Artist", field: 12 },
  { role: 9, label: "Editor", field: 11 },
  { role: 10, label: "Publisher", field: 10 },
  { role: 11, label: "Character", field: 9 },
  { role: 12, label: "Translator", field: 8 },
  { role: 13, label: "Imprint", field: 29 },
  { role: 14, label: "Team", field: 30 },
  { role: 15, label: "Location", field: 31 },
] as const;

// Values of the enums used by Kavita's series filter.
export const FILTER_FIELD = { seriesName: 1, tags: 6, genres: 18, libraries: 19 } as const;
export const COMPARISON = { equal: 0, contains: 5, matches: 7, notContains: 8 } as const;
export const COMBINATION = { or: 0, and: 1 } as const;
export const SORT_FIELD = { sortName: 1 } as const;

// Book (2) and Light Novel (4) libraries are EPUB/text and cannot be rendered
// by Paperback's image reader.
export const UNSUPPORTED_LIBRARY_TYPES: readonly number[] = [2, 4];

export type FilterStatement = { field: number; comparison: number; value: string };

export type SeriesFilter = {
  statements: FilterStatement[];
  combination: number;
  sortOptions?: { sortField: number; isAscending: boolean };
  limitTo: number;
};

export type KavitaLibrary = { id: number; name: string; type: number };

// The parts of SeriesDto, GroupedSeriesDto and SearchResultDto that are used.
export type KavitaSeries = {
  id?: number;
  seriesId?: number;
  name?: string;
  seriesName?: string;
  sortName?: string;
  originalName?: string;
  localizedName?: string;
  libraryId?: number;
  userRating?: number;
  pages?: number;
  pagesRead?: number;
};

export type KavitaMetadataItem = { id: number; title: string };
export type KavitaPerson = { id: number; name: string };

export type KavitaSeriesMetadata = {
  summary?: string;
  ageRating?: number;
  publicationStatus?: number;
  genres?: KavitaMetadataItem[];
  tags?: KavitaMetadataItem[];
  writers?: KavitaPerson[];
  pencillers?: KavitaPerson[];
};

// Stored, non secure source options.
export type KavitaOptions = {
  pageSize: number;
  showOnDeck: boolean;
  showRecentlyUpdated: boolean;
  showNewlyAdded: boolean;
  excludeUnsupportedLibrary: boolean;
  enableRecursiveSearch: boolean;
};

export const MAX_PAGE_SIZE = 100;

export const DEFAULT_OPTIONS: KavitaOptions = {
  pageSize: 40,
  showOnDeck: true,
  showRecentlyUpdated: true,
  showNewlyAdded: true,
  // Hide EPUB/text (Book, Light Novel) libraries by default since Paperback's
  // image reader cannot render them; users can opt back in from settings.
  excludeUnsupportedLibrary: true,
  enableRecursiveSearch: false,
};

// Securely stored connection details. The password is never stored.
export type KavitaCredentials = {
  // Normalized base server URL, e.g. "https://demo.kavitareader.com".
  serverUrl: string;
  username: string;
  // Kavita auth key: sent as a header, and as a query parameter on image URLs.
  apiKey: string;
};

// Subset of Kavita's UserDto returned by /Account/login.
export type KavitaUserDto = {
  username?: string;
  apiKey?: string | null;
  // Kavita 0.8.9 leaves apiKey empty on login and lists the keys here instead.
  authKeys?: { name: string; key: string }[];
  kavitaVersion?: string;
};

// Search metadata flowing between the advanced search form and getSearchResults.
export type KavitaSearchMetadata = {
  page?: number;
  // Tag ids selected in the advanced search form: "genres-<id>", "tags-<id>"
  // or "people-<role>.<id>".
  includedTags?: string[];
};
