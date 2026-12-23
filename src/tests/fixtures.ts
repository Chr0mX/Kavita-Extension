// Trimmed from the responses of a real Kavita 0.9.2 server.
type ChapterFixture = Record<string, unknown>;

export function chapter(id: number, overrides: ChapterFixture = {}): ChapterFixture {
  return {
    id,
    number: "-100000",
    range: "-100000",
    title: "-100000",
    titleName: "",
    isSpecial: false,
    pages: 2,
    pagesRead: 0,
    sortOrder: -100000,
    language: "fr",
    releaseDate: "2020-03-04T00:00:00",
    lastReadingProgressUtc: "0001-01-01T00:00:00",
    ...overrides,
  };
}

const loose = (id: number, number: string, overrides: ChapterFixture = {}) =>
  chapter(id, {
    number,
    range: number,
    title: number,
    sortOrder: Number(number),
    ...overrides,
  });

const special = (id: number, name: string, sortOrder: number) =>
  chapter(id, { range: name, title: name, isSpecial: true, sortOrder });

// Volume 1 and chapter 5 are read, volume 2 is not.
export const VOLUMES = [
  {
    name: "-100000",
    chapters: [
      loose(3, "5", { pagesRead: 2, lastReadingProgressUtc: "2026-01-02T00:00:00" }),
      loose(4, "5.5"),
      loose(5, "6"),
    ],
  },
  { name: "1", chapters: [chapter(1, { pagesRead: 2 })] },
  { name: "2", chapters: [chapter(2)] },
  {
    name: "100000",
    chapters: [
      special(7, "Alpha Quest SP02 Winter Tale", 1),
      special(6, "Alpha Quest SP01 Summer Festival", 0),
    ],
  },
];

export const SERIES = {
  id: 3,
  name: "Alpha Quest",
  originalName: "Alpha Quest",
  localizedName: "Arufa Kuesto",
  libraryId: 1,
  userRating: 4,
  pages: 16,
  pagesRead: 4,
};

export const METADATA = {
  summary: "<p>Cats &amp; dogs &quot;fight&quot;.</p>",
  ageRating: 10,
  publicationStatus: 0,
  genres: [{ id: 1, title: "Action" }],
  tags: [{ id: 2, title: "Ghost" }],
  writers: [{ id: 2, name: "Jane Writer" }],
  pencillers: [{ id: 1, name: "Art Person" }],
};

export const LIBRARIES = [
  { id: 1, name: "Manga", type: 0 },
  { id: 2, name: "Books", type: 2 },
];

export const summary = (id: number, name: string, libraryId = 1) => ({ id, name, libraryId });
