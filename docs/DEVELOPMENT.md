# Development notes

How the site works and how to run it. For the project itself see the [README](../README.md);
every column of the dataset is described in [DATA_DICTIONARY.md](DATA_DICTIONARY.md).

## Overview

A single-page site without a framework, a few Netlify Functions and a MongoDB database.

```
public/                     The website (Netlify's publish directory)
  index.html                All views: home, survey, thank-you, insights, dataset, privacy, about,
                            each at its own address (/survey, /thanks, /insights, /dataset, /privacy, /about)
  insights.js               Charts on the Insights page
  share-card.js             The personal share card, drawn in the browser (img/example-card.webp on the
                            home page is drawn by it too; make it again when the card changes)
  theme.js                  Sets light or dark mode before the page is drawn
  styles.css                Styles on top of Tailwind
  lib/survey-schema.js      Every question, allowed answer and blurring rule
  lib/survey-stats.js       Statistics and the "how you compare" numbers
  lib/human-check.js        The trail check and the proof of work before submitting
  _headers                  Security headers, including a strict Content-Security-Policy
  fonts/, img/              Self-hosted fonts (SIL OFL) and images
netlify/functions/          submit, hike-code (look up and delete), feedback, trail-suggestion, two scheduled jobs
  utils/                    The request handlers, database, public dataset, insights, spam checks, rebuilds
scripts/                    Dev server, dataset export, database scripts, data dictionary
src/                        Tailwind theme, and the source of the link preview image
  app/                      The browser app as ES modules (bundled from main.js by scripts/build-js.js):
                            core (state, helpers), router, home, consent, controls, units, wizard,
                            botcheck, draft, results, dataset, privacy, insights-page, suggestions, theme-switch
test/                       npm test
```

Generated and not in the repository: `public/css/`, `public/js/` (all browser scripts in one
bundle) and `public/data/` (the dataset files).

## Styles

Tailwind v4 (`src/tailwind.css`, built to `public/css/tailwind.css`) plus `public/styles.css`.
The layer order is set once at the top of `styles.css`:

1. `theme` and `base`: Tailwind's variables and reset.
2. `site`: every colour, for both themes (`--page-bg`, `--surface`, …), sliders, views, scrollbars.
3. `components`: `.field` and `.field-compact`, the size of form fields (`@apply` in `src/tailwind.css`).
4. `utilities`: the Tailwind classes in the markup.
5. `design`: the look of the site (cards, buttons, fields, choice cards, pills, header, footer,
   home page), last so it wins over the classes in the markup.

Reuse the components instead of long class lists: `.card` for an outlined box, `.field` for an
input, select or textarea (plus a width like `w-full`), `.btn` with `.btn-primary`,
`.btn-secondary` or `.btn-callout`, `.choice-card` and `.select-pill`. Boxes inside a card have no
frame of their own: give them `border-transparent` if they have a `border`.

Colour classes use names that mean the same in both themes: `text-ink`, `text-muted`,
`bg-surface`, `bg-sunken`, `border-line`, `bg-brand`, `text-on-color` (on brand and red buttons),
and for each hue (blue, green, yellow, orange, red) a `-tint` background, an `-edge` border and
text in the plain name or `-strong`. `src/tailwind.css` lists the names; their values for both
themes are the `--color-*` variables at the top of `styles.css`. To add one, add it in both places
(`test/tailwind.test.js` checks this).

## The schema

`public/lib/survey-schema.js` defines every field once: type, unit, limits, allowed values, the
step and input it belongs to, and when it applies. The browser uses it to check the form, the
server to validate and store, and the scripts to write the CSV columns, the synthetic hikers and
the data dictionary.

To add a question: add it to `FIELDS` in the schema, add the input to `index.html` (and to
`UNIT_INPUTS` in `src/app/units.js` if it has a unit), then run `npm run docs` and `npm test`.
`test/html-sync.test.js` fails if the form and the schema disagree.

## What is stored

What is stored is exactly what is published. The server validates the exact answers, works out
the derived values and then saves only the blurred version:

| Answer | Stored as |
|---|---|
| Start and end date | calendar week and month, number of days on trail |
| Small trails and "Other" | months only, distance to 10 mi, days to whole weeks |
| Age | a range: 20 and under, 21–24, 5-year ranges from 25–29 to 65–69, then 70 and over |
| Country | a world region |
| Submission time, names, free text | not collected |

- Numbers are stored in imperial units; the form converts metric input.
- Every question is required and nothing is preselected.
- Hard-to-remember numbers can be answered "Don't know": the value is `null` and the field is
  listed in `unknownAnswers`.
- `null` or `[]` means "does not apply" (for example week 3 of a two-week hike), never 0.
- Every record carries the `schemaVersion` and `consentVersion` it was collected under.

After submitting, a hiker gets a personal code. Only its SHA-256 hash is stored, in a separate
collection, so the code can show the hiker's own comparison later or delete the hike. The
optional feedback boxes on the thank-you page and the Insights page are stored apart from the answers, without a
timestamp, and never published. Trail suggestions ("Don't see your trail?" on the home page and
in step 1 for the "Other" trails) are stored the same way, and anyone can send one; so are the
suggested categories from the boxes under every other "Other" answer in the survey, in the same
collection with a `kind` (the field; `CATEGORY_KINDS` in `utils/trail-suggestion.js`).

## Free tiers

- Page views never touch a function or the database. Everything the pages show comes from
  prebuilt files in `public/data/` (`buildSnapshot()` in `netlify/functions/utils/dataset.js`).
- These files are rebuilt with every deploy. New answers start a rebuild through a Netlify build
  hook: after 5 changes, at most every 6 hours, plus one nightly catch-up if anything is waiting
  (`netlify/functions/utils/rebuild.js`).
- The database is only used to submit, delete, look up a code and rebuild the files.
- Public rows are ordered by trail, year and start month, never by submission time.

## Spam

Hidden honeypot fields, a minimum time on the form, a short trail question, a proof of work in
the browser, Cloudflare Turnstile and at most 10 submissions per network and hour. The network
is stored only as a keyed hash, apart from the answers, and is deleted after an hour.

Before any of that, Netlify itself turns a network away after 5 submissions a minute, or after
10 lookups and deletions a minute together (`rateLimit` in the `config` of
`netlify/functions/submit.js` and `hike-code.js`; the free plan allows two such rules per site).
The functions are only reachable at their `/api/…` paths.

Cloudflare Turnstile runs when the hiker presses Submit (`src/app/botcheck.js`). Its script is
loaded when the hiker starts the survey (never just from visiting the site), so a browser that
blocks it gets a banner and a locked form on step 1 instead of failing at the end. The CSP allows `challenges.cloudflare.com` for it and nothing
else. The server checks the token (`netlify/functions/utils/turnstile.js`) and refuses a missing
or invalid one; if Cloudflare can't be reached, the other checks decide. Without
`TURNSTILE_SECRET_KEY` the check is skipped, and away from opentrailscience.org the page uses
Cloudflare's test key, so local development works without an account.

## Running it locally

Needs Node.js 20.19 or newer (Netlify builds with Node 22, see `.nvmrc`).

```bash
npm install
npm run dev:offline   # http://127.0.0.1:3000 with 65 synthetic hikers, no database needed
npm run dev:real      # the same with the real hikes of the live site, no database needed
npm test              # never touches a real database
```

For a real database, put the connection string in `.env`:

```bash
MONGODB_URI="mongodb+srv://<user>:<password>@<cluster>/?appName=<name>"
MONGODB_DB="hikersurvey"   # optional, this is the default
```

Add `-- --host` to any of the dev commands to open the site on your phone in the same Wi-Fi
(the server prints the address); only on a network you trust.

| Command | What it does |
|---|---|
| `npm run dev` | Dev server with the database from `.env` (offline without one) |
| `npm run dev:offline` | Dev server with an in-memory database; `-- --hikers=60` for another number |
| `npm run dev:real` | Dev server with an in-memory database holding the live site's public dataset (fetched once at startup, a copy kept in `.cache/`); never connects to MongoDB. Personal codes don't work there |
| `npm test` | All tests |
| `npm run build` | Tailwind CSS, the JS bundle, the dataset files, and one copy of `index.html` per page with its own title and description (`scripts/build-pages.js`; on Netlify also the current counts in the page and dates in the sitemap) |
| `npm run docs` | Rewrites `docs/DATA_DICTIONARY.md` after schema changes |
| `npm run db:setup` | Creates the database indexes; safe to run again |
| `npm run db:check` | Connection check and record counts |
| `npm run feedback` | Prints the feedback messages |
| `npm run new-entries` | Entries in the database not yet on the live site: trail, distance hiked, home region, survey time, anything worth a second look; `-- --all` lists every entry |
| `npm run trail-suggestions` | Prints the trail suggestions grouped by trail, then the suggested categories; `-- --clear` deletes them after review |
| `npm run seed` / `npm run db:remove-synthetic` | Adds or removes synthetic hikers in the real database |

## Deploying

The site runs on Netlify; the build settings are in `netlify.toml`.

1. Run `npm run db:setup` once against the database.
2. Set these environment variables in Netlify (Builds and Functions scopes):
   - `MONGODB_URI`: the database connection string;
   - `BUILD_HOOK_URL`: a Netlify build hook for the `main` branch, so new answers get published;
   - `THROTTLE_SECRET`: a random string, the key for hashing networks;
   - `TURNSTILE_SECRET_KEY`: the secret key of the Turnstile widget (its site key is in
     `public/index.html`, `data-sitekey` on `#turnstile-box`).
3. Deploy. If the database can't be read during a build, the build fails and the previous
   version of the site stays live.

## API

| Endpoint | |
|---|---|
| `POST /api/submit` | The answers, keyed by field name. 201 with the stored record and the comparison, 400 with the errors, 429 when throttled, 503 if the database is down. |
| `POST /api/my-hike` | `{ "code": "XXXX-XXXX-XXXX-XXXX" }`. 200 with the hike and today's comparison, 404 for unknown codes. |
| `POST /api/delete` | `{ "code": "XXXX-XXXX-XXXX-XXXX" }`. 200 when deleted, 404 for unknown codes. |
| `POST /api/feedback` | `{ "message": "…" }`, up to 1000 characters. 201 when saved. |
| `POST /api/trail-suggestion` | `{ "trail": "…" }`, or `{ "kind": "<field>", "suggestion": "…" }` for a field in `CATEGORY_KINDS`, up to 100 characters. 201 when saved, 429 when throttled or 500 are waiting for review. |
| `/data/*.json`, `/data/*.csv` | The static dataset files and page data. |
