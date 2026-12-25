# Kavita Extension for Paperback

A [Paperback](https://paperback.moe) 0.9 extension that turns your
[Kavita](https://www.kavitareader.com) server into a content source. Browse your
libraries, search your collection, read chapters, and sync reading progress —
all from inside Paperback.

You sign in with your **server URL, username and password**. No API key needs to
be generated or copied by hand: the extension signs in once, keeps the API key
Kavita returns and does not store your password.

Requires **Kavita 0.8.9 or newer**.

## Features

- Username / password login (no manual API key)
- Discover sections: On Deck, Recently Updated, Newly Added, and one per library
- Title search + advanced filtering by genres, tags and people
- Series details, metadata and cover art
- Volume / chapter browsing with images
- Reading progress sync and per-series rating / review
- Optional recursive search and the ability to hide book / novel libraries

## Installation

1. Open Paperback and go to **Settings → Extensions → Add Repository**.
2. Add the GitHub Pages URL for this repository:

   ```
   https://chr0mx.github.io/Kavita-Extension/0.9/stable
   ```

3. Install the **Kavita** extension from the list.
4. Open the extension settings, enter your **Server URL**, **Username** and
   **Password**, then tap **Log In / Test Connection**. Start the URL with
   `https://` (or `http://`, which sends your password and key unencrypted).

Upgrading from 1.0.x: you stay signed in, and the stored password is deleted.

> Demo server you can try: URL `https://demo.kavitareader.com`, username
> `demouser`, password `Demouser64` (values are case-sensitive).

## Building from source

Requirements: Node.js 24+.

```bash
npm ci               # install dependencies
npm run conformance  # type-check, lint and format checks
npm run bundle       # produce the installable bundle in ./bundles
npm test             # run the tests
```

The tests in `src/tests` run offline against a fake server. A few more use the
public demo server, and are skipped when it does not accept a sign in.

`npm run bundle` writes the Paperback registry (`versioning.json`), an
`index.html` landing page, and the compiled extension into `./bundles`. The
contents of that directory are what gets published to GitHub Pages.

## Deployment (GitHub Pages)

Deployment is automated by `.github/workflows/bundle-deploy.yaml`:

- On every push to a branch matching `MAJOR.MINOR/*` (e.g. `0.9/stable`) the
  workflow bundles the extension and publishes `./bundles` to the `gh-pages`
  branch under a folder named after the branch.
- Enable GitHub Pages for the repository with **Source: Deploy from a branch**,
  branch `gh-pages`, folder `/ (root)`.
- The published registry is then available at
  `https://<user>.github.io/<repo>/<branch>` — for this repository,
  `https://chr0mx.github.io/Kavita-Extension/0.9/stable`.

`conformance.yaml` runs type / lint / format checks on pull requests.
`test.yaml` runs the tests on pull requests, after each deploy and weekly. GitHub
keeps some workflows off in a fork until you enable them in the **Actions** tab.

## How authentication works

1. You provide the server URL, username and password in the settings form.
2. The extension calls `POST /api/Account/login` once, then stores the server
   URL, username and **API key** in Paperback's secure storage. The password is
   not stored.
3. Requests send the key in the `x-api-key` header.
4. Cover and page images carry the key in their URL, because Kavita requires it
   there, so it can show up in app, server and proxy logs.
5. If Kavita rejects the key, for example after you rotate it, sign in again from
   the extension settings.

## Troubleshooting

| Message or symptom                | What to check                                                                       |
| --------------------------------- | ----------------------------------------------------------------------------------- |
| Invalid username or password      | Both are case-sensitive. After 5 failures Kavita locks the account for 10 minutes.  |
| Could not reach the Kavita server | The scheme, host and port, and that your device can reach the server.               |
| The server redirected the request | `http` against `https`, or the wrong port.                                          |
| Kavita's reply was not JSON       | A proxy with its own sign in page in front of Kavita. The extension cannot pass it. |
| Kavita rejected the sign in       | Sign in again from the extension settings.                                          |
| A chapter reports no pages        | Scan the series on the server.                                                      |
| Books or light novels are missing | They are hidden by default because Paperback cannot show text.                      |

Before sharing a log, remove every `apiKey=` value from it.

## License

GPL-3.0-or-later.
