# word-to-wp

Deterministic importer that turns a Word `.docx` article into WordPress Gutenberg content. No AI,
no guessing block schemas - every custom block name/attribute shape it writes was captured from a
real reference page on the target site first. Nothing is ever published automatically; every write
path only ever produces or updates a **draft**.

There are three ways to use it, depending on the situation:

| Situation | Use |
|---|---|
| Target page already has real content/custom blocks to preserve | `dry-run` + `apply` |
| Target page is a brand-new, empty draft | `fill-draft` + `fill-draft-apply` |
| Non-technical user, no command line | Desktop app (Electron) |

## Setup

```bash
npm install
copy .env.example .env
```

Fill in `.env` with a WordPress **Application Password** (Users → Profile → Application Passwords
in wp-admin), not the account login password. `.env` is only used by the CLI; the desktop app takes
credentials from its form instead.

```bash
npm test
npm run typecheck
```

## inspect - read a DOCX only

No WordPress access at all; just parses the file and prints/report what it found.

```bash
npx tsx src/cli/index.ts inspect --docx test.docx --out artifacts/inspect-test
```

## dry-run / apply - merge into a page that already has content

For a page whose custom blocks (Section, Media Block, FAQ, etc.) already exist and must be
preserved outside a specific managed region. Requires a **site profile** (`profiles/*.yaml`)
capturing that site's real block names/attributes - see `profiles/example-site.example.yaml`.

```bash
npx tsx src/cli/index.ts dry-run \
  --docx test.docx \
  --target "https://example.com/wp-admin/post.php?post=123&action=edit" \
  --profile profiles/example-site.yaml \
  --out artifacts/run-1

npx tsx src/cli/index.ts apply --plan artifacts/run-1/import-plan.json --confirm <plan-hash>
```

`dry-run` makes zero writes and prints a plan hash. `apply` refuses to run unless `--confirm`
matches that hash exactly, and refuses a published target unless the profile explicitly allows it.
`apply` currently requires a verified Yoast/ACF meta write path per site (see FR-013/FR-015 in the
requirements doc) - until one exists for a given site, content blocks can be planned but the CLI
will report `meta-write-unverified` and stop short of a full apply.

## fill-draft / fill-draft-apply - fill a brand-new empty draft

For a page with no existing content, there's nothing to merge, so this renders the DOCX as plain
Gutenberg blocks instead and refuses to touch anything that isn't an empty (or `--force`d) draft:

```bash
npx tsx src/cli/index.ts fill-draft --docx test.docx --target "<edit-url-or-page-id>" --out artifacts/run-1

npx tsx src/cli/index.ts fill-draft-apply --run artifacts/run-1 --confirm <plan-hash-from-above>
```

`fill-draft-apply` only ever writes `content` with `status: "draft"` - it never publishes and never
touches SEO/ACF meta fields (no verified write path exists for those without the site's own REST
API for that plugin). If the target site has a verified `acf/faq` field-key mapping (see
`VERIFIED_ACF_FAQ_FIELDS` in `src/cli/fill-draft.ts`), FAQ content is written as a real, editable
`acf/faq` block; otherwise it falls back to a plain heading/paragraph section.

## Desktop app - for non-technical users

A minimal Electron GUI wraps `fill-draft`/`fill-draft-apply`: pick a `.docx` file, paste the page's
edit URL, username, and Application Password, click "Переглянути" to preview, review the report,
then click "Записати в WordPress" to write it. Always writes as a draft, same as the CLI.

```bash
npm run app:start    # run locally
npm run app:build     # build a Windows installer into ./release
```

Credentials only ever flow from the form into environment variables for that one run - never
written to disk, never bundled into the built app. The built installer is unsigned, so Windows
SmartScreen will warn on first run ("Докладніше" → "Виконати все одно").

## Project layout

```
src/cli/          command entry points (inspect, dry-run, apply, verify, fill-draft, fill-draft-apply)
src/docx/         DOCX parsing and preflight validation
src/model/        canonical, site-neutral ArticleIR
src/transform/    ArticleIR -> Gutenberg block HTML
src/wordpress/    REST read/write, block parsing, managed-region logic, site profiles
src/security/     credential loading, log redaction
electron/         desktop app (main/preload/renderer)
profiles/         per-site block-schema profiles for dry-run/apply
tests/unit, tests/integration
```

## Limitations

- Images are never uploaded or referenced (out of scope for v1).
- Yoast SEO title/description and ACF meta fields are reported but not written unless a verified
  REST write path exists for that specific site (most sites don't expose one by default).
- A site's custom block schema (block names, `acf/*` field keys) must be verified against a real
  reference page before it can be used - see the requirements doc, section 10 ("Mandatory site
  discovery phase"). Guessing is explicitly out of scope; wrong guesses either silently render
  fine on the front end while showing empty/broken in the WordPress editor, or trip an "invalid
  block" warning.
