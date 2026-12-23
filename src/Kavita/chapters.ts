/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Kavita Extension Contributors */

import type { Chapter, SourceManga } from "@paperback/types";

// Kavita's placeholder for "no chapter number" and "not in a volume".
const NONE = "-100000";

// Kavita strips these from names itself; older scans may still carry one.
const FILE_EXTENSION = /\.(cbz|cbr|cb7|cbt|zip|rar|7z|tar\.gz|epub|pdf)$/i;

export type KavitaChapter = {
  id: number;
  number: string;
  range: string;
  titleName?: string;
  isSpecial: boolean;
  pages: number;
  pagesRead: number;
  sortOrder?: number;
  language?: string;
  releaseDate?: string;
  lastReadingProgressUtc?: string;
};

export type KavitaVolume = { name: string; chapters: KavitaChapter[] };

export type ChapterEntry = { chapter: Chapter; source: KavitaChapter };

function chapterTitle(c: KavitaChapter): string | undefined {
  if (c.isSpecial) {
    return (c.titleName || c.range).replace(FILE_EXTENSION, "") || undefined;
  }
  // A range such as "1-3" says more than the chapter number alone.
  if (c.range && c.range !== NONE && c.range !== c.number) {
    return c.titleName ? `${c.range} - ${c.titleName}` : c.range;
  }
  return c.titleName || undefined;
}

// Kavita writes an unset date as year 1. Its UTC fields carry no zone.
export function kavitaDate(value: string | undefined, utc = false): Date | undefined {
  if (!value || value.startsWith("0001")) return undefined;
  return new Date(utc && !/(Z|[+-]\d\d:\d\d)$/.test(value) ? `${value}Z` : value);
}

function toChapter(sourceManga: SourceManga, volumeName: string, c: KavitaChapter): Chapter {
  const volume = c.isSpecial || volumeName === NONE ? 0 : parseFloat(volumeName) || 0;

  return {
    chapterId: `${c.id}`,
    sourceManga,
    langCode: c.language?.split("-")[0]?.toLowerCase() || "en",
    // A file with no chapter number is a whole volume: chapter 1 of it.
    chapNum: c.number === NONE ? 1 : parseFloat(c.number) || 0,
    title: chapterTitle(c),
    volume,
    publishDate: kavitaDate(c.releaseDate),
  };
}

// Volume 0 (no volume) sorts after the numbered volumes.
const volumeRank = (chapter: Chapter) => chapter.volume || Number.MAX_SAFE_INTEGER;

// The series in reading order: volumes, loose chapters, then specials.
export function buildChapterEntries(
  sourceManga: SourceManga,
  volumes: KavitaVolume[],
): ChapterEntry[] {
  const all = volumes.flatMap((volume) =>
    volume.chapters.map((source) => ({
      source,
      chapter: toChapter(sourceManga, volume.name, source),
    })),
  );

  const regular = all
    .filter((entry) => !entry.source.isSpecial)
    .sort(
      (a, b) =>
        volumeRank(a.chapter) - volumeRank(b.chapter) || a.chapter.chapNum - b.chapter.chapNum,
    );
  const specials = all
    .filter((entry) => entry.source.isSpecial)
    .sort((a, b) => (a.source.sortOrder ?? 0) - (b.source.sortOrder ?? 0));

  specials.forEach((entry, i) => (entry.chapter.chapNum = i + 1));
  const ordered = regular.concat(specials);
  ordered.forEach((entry, i) => (entry.chapter.sortingIndex = i));
  return ordered;
}

const isRead = ({ source }: ChapterEntry) => source.pages > 0 && source.pagesRead >= source.pages;

// The furthest chapter that has been read. Specials only count for a series
// that has nothing else, so reading an extra does not mark the whole series.
export function furthestRead(entries: ChapterEntry[]): ChapterEntry | undefined {
  const regular = entries.filter((entry) => !entry.source.isSpecial);
  return (regular.length > 0 ? regular : entries).filter(isRead).pop();
}
