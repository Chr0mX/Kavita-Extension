import { type TestLogger } from "@paperback/types";

import { login } from "../Kavita/auth.js";
import { Kavita } from "../Kavita/main.js";
import sourceInfo from "../Kavita/pbconfig.js";
import { registerOfflineTests } from "./offline.js";
import { TestSuite, registerDefaultTests } from "./suite.js";

// Public Kavita demo server used for end to end tests.
const DEMO_URL = "https://demo.kavitareader.com";
const DEMO_USER = "demouser";
const DEMO_PASSWORD = "Demouser64";

export async function runTests(logger: TestLogger) {
  const suite = new TestSuite("Kavita tests", logger);
  const signInToDemo = async () => {
    await login(DEMO_URL, DEMO_USER, DEMO_PASSWORD);
  };

  await Kavita.initialise();
  registerOfflineTests(suite);

  // The demo server is outside this repository's control (it can be down or
  // behind a bot check), so its tests run only when it can be signed in to.
  try {
    await signInToDemo();
    // The offline tests replace the stored session, so sign in again.
    suite.test("sign in to the demo server", signInToDemo);

    registerDefaultTests(suite, Kavita, sourceInfo, {
      searchResultsProviding: {
        getSearchResults: [{ title: "a" }, undefined, undefined],
      },
    });

    // Exercise every discover section (On Deck / Recently Added / Recently
    // Updated / per-library) to ensure none of them error.
    suite.test("getDiscoverSectionItems", async () => {
      const sections = await Kavita.getDiscoverSections();
      for (const section of sections) {
        await Kavita.getDiscoverSectionItems(section, undefined);
      }
    });
  } catch (error) {
    logger.log("skipped", `Demo server tests skipped: ${String(error)}`);
  }

  await suite.run();
}
