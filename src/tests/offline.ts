// Behaviour tests that need no network. They drive the extension's public methods.
import { DiscoverSectionType, type Request, type SourceManga } from "@paperback/types";
import { expect } from "chai";

import { login } from "../Kavita/auth.js";
import { Kavita } from "../Kavita/main.js";
import { API_KEY, BASE_URL, raw, withFakeKavita, type Call } from "./fake-kavita.js";
import { LIBRARIES, METADATA, SERIES, VOLUMES, summary } from "./fixtures.js";
import type { TestSuite } from "./suite.js";

const manga = { mangaId: "3" } as SourceManga;

type Statement = { field: number; comparison: number; value: string };
type FilterBody = {
  statements: Statement[];
  combination: number;
  sortOptions: { sortField: number; isAscending: boolean };
};

const statements = (call: Call | undefined) =>
  ((call?.body as FilterBody | undefined)?.statements ?? [])
    .map((s) => `${s.field}:${s.comparison}:${s.value}`)
    .sort();

const paths = (calls: Call[]) => calls.map((c) => `${c.method} ${c.path}`);

// Loose view of a form's rows, enough to read ids and values back.
type Row = { id: string; value?: unknown; form?: { getSections(): { items: Row[] }[] } };
const rows = (form: { getSections(): unknown[] }) =>
  (form.getSections() as { items: Row[] }[]).flatMap((section) => section.items);

async function rejection(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return String(error);
  }
  return "";
}

const user = (kavitaVersion: string) => ({
  username: "tester",
  apiKey: API_KEY,
  token: "jwt",
  kavitaVersion,
});

export function registerOfflineTests(suite: TestSuite): void {
  // ----- Chapters and progress -----

  suite.test("specials are numbered in order and keep their full titles", async () => {
    await withFakeKavita({ "GET /Series/volumes": VOLUMES }, async () => {
      const chapters = await Kavita.getChapters(manga);
      const specials = chapters.filter((c) => c.chapterId === "6" || c.chapterId === "7");
      expect(specials.map((c) => [c.chapterId, c.chapNum, c.title])).to.deep.equal([
        ["6", 1, "Alpha Quest SP01 Summer Festival"],
        ["7", 2, "Alpha Quest SP02 Winter Tale"],
      ]);
    });
  });

  suite.test("volumes, then loose chapters, then specials", async () => {
    await withFakeKavita({ "GET /Series/volumes": VOLUMES }, async () => {
      const chapters = await Kavita.getChapters(manga);
      expect(chapters.map((c) => c.chapterId)).to.deep.equal(["1", "2", "3", "4", "5", "6", "7"]);
    });
  });

  suite.test("chapters carry their release date and language", async () => {
    await withFakeKavita({ "GET /Series/volumes": VOLUMES }, async () => {
      const [first] = await Kavita.getChapters(manga);
      expect(first?.langCode).to.equal("fr");
      expect(first?.publishDate?.getFullYear()).to.equal(2020);
    });
  });

  suite.test("progress is the furthest chapter read, gaps included", async () => {
    await withFakeKavita({ "GET /Series/volumes": VOLUMES }, async () => {
      const progress = await Kavita.getMangaProgress(manga);
      expect(progress?.lastReadChapter.chapterId).to.equal("3");
    });
  });

  suite.test("marking chapters read sends one request per series", async () => {
    await withFakeKavita({ "POST /Reader/mark-multiple-read": raw(200) }, async (calls) => {
      const actions = ["1", "2", "3"].map((chapterId) => ({
        id: `action-${chapterId}`,
        chapterId,
        sourceManga: manga,
      }));
      const result = await Kavita.processChapterReadActionQueue(actions as never);
      expect(result.successfulItems).to.deep.equal(["action-1", "action-2", "action-3"]);
      expect(paths(calls)).to.deep.equal(["POST /Reader/mark-multiple-read"]);
      expect(calls[0]?.body).to.deep.include({ seriesId: 3, chapterIds: [1, 2, 3] });
    });
  });

  // ----- Search -----

  suite.test("filters and title are combined by the server", async () => {
    await withFakeKavita(
      { "GET /Library/libraries": LIBRARIES, "POST /Series/all-v2": [summary(3, "Alpha Quest")] },
      async (calls) => {
        const result = await Kavita.getSearchResults({
          title: "alpha",
          metadata: { includedTags: ["genres-1", "tags-2", "people-3.2"] },
        });
        expect(result.items.map((i) => i.mangaId)).to.deep.equal(["3"]);
        const call = calls.find((c) => c.path === "/Series/all-v2");
        // name matches, genre, tag, writer, and not in the book library
        expect(statements(call)).to.deep.equal(
          ["1:7:alpha", "18:5:1", "6:5:2", "17:5:2", "19:8:2"].sort(),
        );
        expect((call?.body as FilterBody | undefined)?.combination).to.equal(1);
      },
    );
  });

  suite.test("the chosen sort order is sent to the server", async () => {
    await withFakeKavita(
      { "GET /Library/libraries": LIBRARIES, "POST /Series/all-v2": [] },
      async (calls) => {
        await Kavita.getSearchResults({ title: "" }, undefined, { id: "1-desc", label: "Z-A" });
        const body = calls.find((c) => c.path === "/Series/all-v2")?.body as FilterBody;
        expect(body.sortOptions).to.deep.equal({ sortField: 1, isAscending: false });
      },
    );
  });

  suite.test("recursive search adds related series with one query", async () => {
    Application.setState(true, "kavita.enableRecursiveSearch");
    try {
      await withFakeKavita(
        {
          "GET /Library/libraries": LIBRARIES,
          "GET /Search/search": {
            series: [{ seriesId: 3, name: "Alpha Quest", libraryId: 1 }],
            genres: [{ id: 1 }],
            tags: [{ id: 2 }],
            persons: [],
          },
          "POST /Series/all-v2": [
            summary(3, "Alpha Quest"),
            summary(1, "Gamma Run"),
            summary(4, "Delta Book", 2),
          ],
        },
        async (calls) => {
          const result = await Kavita.getSearchResults({ title: "quest" });
          expect(result.items.map((i) => i.mangaId)).to.deep.equal(["3", "1"]);
          const queries = calls.filter((c) => c.path === "/Series/all-v2");
          expect(queries.length).to.equal(1);
          expect((queries[0]?.body as FilterBody | undefined)?.combination).to.equal(0);
        },
      );
    } finally {
      Application.setState(false, "kavita.enableRecursiveSearch");
    }
  });

  suite.test("people filter options carry their role", async () => {
    await withFakeKavita(
      {
        "GET /Metadata/genres": [],
        "GET /Metadata/tags": [],
        "GET /Metadata/people": [
          { id: 2, name: "Jane Writer", roles: [] },
          { id: 1, name: "Art Person", roles: [] },
        ],
        "GET /Metadata/people-by-role": (call: Call) =>
          call.query === "role=3"
            ? [{ id: 2, name: "Jane Writer" }]
            : call.query === "role=4"
              ? [{ id: 1, name: "Art Person" }]
              : [],
      },
      async () => {
        const form = await Kavita.getAdvancedSearchForm({ title: "" });
        const people = rows(form).find((row) => row.id === "people");
        const ids = people?.form?.getSections().flatMap((s) => s.items.map((i) => i.id));
        expect(ids).to.have.members(["people-3.2", "people-4.1"]);
      },
    );
  });

  // ----- Details, home, tracking -----

  suite.test("details map age rating, entities and localized name", async () => {
    await withFakeKavita(
      { "GET /Series/3": SERIES, "GET /Series/metadata": METADATA },
      async () => {
        const { mangaInfo } = await Kavita.getMangaDetails("3");
        expect(mangaInfo.contentRating).to.equal("MATURE");
        expect(mangaInfo.synopsis).to.equal('Cats & dogs "fight".');
        expect(mangaInfo.secondaryTitles).to.deep.equal(["Arufa Kuesto"]);
      },
    );
  });

  suite.test("home sections leave out book series when excluded", async () => {
    await withFakeKavita(
      {
        "GET /Library/libraries": LIBRARIES,
        "POST /Series/on-deck": [summary(3, "Alpha Quest"), summary(4, "Delta Book", 2)],
      },
      async () => {
        const result = await Kavita.getDiscoverSectionItems(
          { id: "ondeck", title: "On Deck", type: DiscoverSectionType.simpleCarousel },
          undefined,
        );
        expect(result.items.map((i) => (i as { mangaId: string }).mangaId)).to.deep.equal(["3"]);
      },
    );
  });

  suite.test("rating and review save to the current endpoints", async () => {
    await withFakeKavita(
      {
        "GET /Series/3": SERIES,
        "GET /Review/my-series": { rating: 4, review: "Old words" },
        "POST /Rating/series": raw(200),
        "POST /Review/series": {},
      },
      async (calls) => {
        const form = await Kavita.getMangaProgressManagementForm(manga);
        expect(rows(form).find((row) => row.id === "review")?.value).to.equal("Old words");

        const editable = form as unknown as {
          setRating(value: number): Promise<void>;
          setReview(value: string): Promise<void>;
        };
        await editable.setRating(5);
        await editable.setReview("New words");

        const writes = calls.filter((c) => c.method === "POST");
        expect(writes.map((c) => [c.path, c.body])).to.deep.equal([
          ["/Rating/series", { seriesId: 3, userRating: 5 }],
          ["/Review/series", { seriesId: 3, body: "New words" }],
        ]);
      },
    );
  });

  suite.test("servers without my-review still show the saved review", async () => {
    await withFakeKavita(
      {
        "GET /Series/3": SERIES,
        "GET /Account": { id: 7 },
        "GET /Review/all": (call: Call) =>
          call.query === "userId=7"
            ? [
                { seriesId: 3, chapterId: 9, body: "About one chapter" },
                { seriesId: 8, body: "Another series" },
                { seriesId: 3, chapterId: null, body: "Kept words" },
              ]
            : [],
      },
      async () => {
        const form = await Kavita.getMangaProgressManagementForm(manga);
        expect(rows(form).find((row) => row.id === "review")?.value).to.equal("Kept words");
      },
    );
  });

  suite.test("review edits reach the server in the order they were made", async () => {
    const saved: unknown[] = [];
    await withFakeKavita(
      {
        "GET /Series/3": SERIES,
        "GET /Review/my-series": { review: "" },
        "POST /Review/series": {},
      },
      async () => {
        const form = (await Kavita.getMangaProgressManagementForm(manga)) as unknown as {
          setReview(value: string): Promise<void>;
        };
        const send = Application as unknown as {
          scheduleRequest: (r: Request) => Promise<unknown>;
        };
        const fake = send.scheduleRequest;
        send.scheduleRequest = async (request) => {
          const { body } = JSON.parse(request.body as string) as { body: string };
          // The first save is the slow one (the test sandbox has no timers).
          if (body === "first") for (let turn = 0; turn < 50; turn++) await Promise.resolve();
          saved.push(body);
          return fake(request);
        };
        await Promise.all([form.setReview("first"), form.setReview("second")]);
        expect(saved).to.deep.equal(["first", "second"]);
      },
    );
  });

  suite.test("home stops asking for pages when everything is hidden", async () => {
    Application.setState(1, "kavita.pageSize");
    try {
      await withFakeKavita(
        {
          "GET /Library/libraries": LIBRARIES,
          "POST /Series/on-deck": [summary(4, "Delta Book", 2)],
        },
        async (calls) => {
          await Kavita.getDiscoverSectionItems(
            { id: "ondeck", title: "On Deck", type: DiscoverSectionType.simpleCarousel },
            undefined,
          );
          expect(calls.filter((c) => c.path === "/Series/on-deck").length).to.equal(10);
        },
      );
    } finally {
      Application.setState(40, "kavita.pageSize");
    }
  });

  // ----- Sign in and transport -----

  suite.test("requests carry the API key header, with no token exchange", async () => {
    await withFakeKavita({ "GET /Series/volumes": VOLUMES }, async (calls) => {
      await Kavita.getChapters(manga);
      expect(paths(calls)).to.deep.equal(["GET /Series/volumes"]);
      expect(calls[0]?.headers["x-api-key"]).to.equal(API_KEY);
    });
  });

  suite.test("sign in takes the key from authKeys when apiKey is empty", async () => {
    // What Kavita 0.8.9 replies.
    const reply = {
      ...user("0.8.9.0"),
      apiKey: null,
      authKeys: [
        { name: "image-only", key: "not-this-one" },
        { name: "opds", key: API_KEY },
      ],
    };
    await withFakeKavita({ "POST /Account/login": reply }, async () => {
      await login(BASE_URL, "tester", "secret");
      expect(Application.getSecureState("kavita.apiKey")).to.equal(API_KEY);
    });
  });

  suite.test("signing in does not keep the password", async () => {
    await withFakeKavita({ "POST /Account/login": user("0.9.2.0") }, async () => {
      Application.setSecureState("left over", "kavita.password");
      await login(BASE_URL, "tester", "secret");
      expect(Application.getSecureState("kavita.password") ?? "").to.equal("");
    });
  });

  suite.test("sign in refuses a server older than 0.8.9", async () => {
    await withFakeKavita({ "POST /Account/login": user("0.8.7.0") }, async () => {
      expect(await rejection(login(BASE_URL, "tester", "secret"))).to.contain("0.8.9");
    });
  });

  suite.test("sign in asks for http:// or https://", async () => {
    await withFakeKavita({ "POST /Account/login": user("0.9.2.0") }, async (calls) => {
      expect(await rejection(login("kavita.test:5000", "a", "b"))).to.contain("https://");
      expect(calls).to.have.length(0);
    });
  });

  suite.test("a pasted web page address is trimmed to the server", async () => {
    await withFakeKavita({ "POST /Account/login": user("0.9.2.0") }, async (calls) => {
      await login(`${BASE_URL}/library/1/series/5`, "tester", "secret");
      expect(paths(calls)).to.deep.equal(["POST /Account/login"]);
      expect(Application.getSecureState("kavita.serverUrl")).to.equal(BASE_URL);
    });
  });

  suite.test("Test Connection works without retyping the password", async () => {
    await withFakeKavita({ "GET /Library/libraries": LIBRARIES }, async (calls) => {
      const form = (await Kavita.getSettingsForm()) as unknown as {
        handleLogin(): Promise<void>;
        getSections(): unknown[];
      };
      await form.handleLogin();
      expect(paths(calls)).to.deep.equal(["GET /Library/libraries"]);
    });
  });

  suite.test("a web page instead of JSON gives a readable error", async () => {
    await withFakeKavita({ "GET /Series/volumes": raw(200, "<html>Sign in</html>") }, async () => {
      expect(await rejection(Kavita.getChapters(manga))).to.contain("not JSON");
    });
  });

  suite.test("home and search stay quiet when the server is unreachable", async () => {
    const offline = () => {
      throw new Error("offline");
    };
    await withFakeKavita(
      { "GET /Library/libraries": offline, "GET /Search/search": offline },
      async () => {
        expect(await Kavita.getDiscoverSections()).to.deep.equal([]);
        expect((await Kavita.getSearchResults({ title: "zzz" })).items).to.deep.equal([]);
      },
    );
  });
}
