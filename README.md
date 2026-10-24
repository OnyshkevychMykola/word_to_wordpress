# word-to-wp

Importer that turns a Word `.docx` article, or one public HTML page, into WordPress Gutenberg
content. The Word path does not call a model. `rewrite` and `import-url` paraphrase text through an
OpenAI-compatible API. Block names and ACF field keys come from a built-in theme (`tc-review`,
`jupiter`) or from values supplied for that run. A draft is never published. `fill-draft` only
plans a page whose status is `draft`. `fill-draft-apply` keeps a draft as a draft; a page that is
already published is updated without a status change.

There are three ways to use it, depending on the situation:

| Situation | Use |
|---|---|
| Target page already has real content/custom blocks to preserve | `dry-run` + `apply` |
| Empty draft, or an existing draft with `--force` | `fill-draft` + `fill-draft-apply` |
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

## rewrite - paraphrase one public page

Reads a single public `http(s)` URL, keeps the article text (headings, paragraphs, lists, tables),
and asks an OpenAI-compatible chat model to paraphrase each text leaf without adding or dropping
sections. Images are ignored. Nothing is written to WordPress.

```bash
npx tsx src/cli/index.ts rewrite --url "https://example.com/page" --out artifacts/rewrite-1
```

Requires `WORD_TO_WP_LLM_BASE_URL`, `WORD_TO_WP_LLM_API_KEY`, and `WORD_TO_WP_LLM_MODEL` in `.env`.
Optional `--lang` forces the output language; otherwise the source language is kept.

The command writes `article-ir.json`. Pass that file to `fill-draft --ir` when you are ready to
fill an empty draft, or use `import-url` to paraphrase and write the draft in one step.
`rewrite`, `fill-draft`, and `fill-draft-apply` stay as separate commands.

```bash
npx tsx src/cli/index.ts import-url \
  --url "https://example.com/page" \
  --target "https://developsnow.com/wp-admin/post.php?post=74&action=edit" \
  --out artifacts/import-1
```

`import-url` still refuses a published page or a draft that already has content, and it never publishes.

## inspect - read a DOCX only

No WordPress access at all; just parses the file and prints/report what it found.

```bash
npx tsx src/cli/index.ts inspect --docx article.docx --out artifacts/inspect-test
```

## dry-run / apply - merge into a page that already has content

For a page whose custom blocks (Section, Media Block, FAQ, etc.) already exist and must be
preserved outside a specific managed region. Requires a site profile YAML with that site's real block names.

```bash
npx tsx src/cli/index.ts dry-run \
  --docx article.docx \
  --target "https://example.com/wp-admin/post.php?post=123&action=edit" \
  --profile site.yaml \
  --out artifacts/run-1

npx tsx src/cli/index.ts apply --plan artifacts/run-1/import-plan.json --confirm <plan-hash>
```

`dry-run` makes zero writes and prints a plan hash. `apply` refuses to run unless `--confirm`
matches that hash exactly, and refuses a published target unless the profile explicitly allows it.
`apply` currently requires a verified Yoast/ACF meta write path per site (see FR-013/FR-015 in the
requirements doc) - until one exists for a given site, content blocks can be planned but the CLI
will report `meta-write-unverified` and stop short of a full apply.

## fill-draft / fill-draft-apply - write one page from a DOCX or ArticleIR

This is the path the desktop app uses. It does not merge into existing custom blocks; that is
still `dry-run` / `apply`. Pass exactly one of `--docx` or `--ir`.

```bash
npx tsx src/cli/index.ts fill-draft --docx article.docx --target "<edit-url-or-page-id>" --out artifacts/run-1

npx tsx src/cli/index.ts fill-draft --ir artifacts/rewrite-1/article-ir.json --target "<edit-url-or-page-id>" --out artifacts/run-1

npx tsx src/cli/index.ts fill-draft-apply --run artifacts/run-1 --confirm <plan-hash-from-above>
```

`fill-draft` only plans. It refuses a page that is not a draft, and it refuses a page that already
has content unless `--force`. `--force` still requires status `draft`.

`fill-draft-apply` writes that plan. It never turns a draft into a published page. If the page is
already `publish`, the write omits `status` and the page stays published. Any other status is
refused.

Lines before the first Heading 1 can set:

- `MT:` or `Meta Title:` — Yoast SEO title. It must appear before `MD:`. An empty value is an error.
- `MD:` or `Meta Description:` — Yoast meta description.
- `slug:` — page slug. The literal value `new` is a slug, not a create-page flag. The first
  non-empty slug is kept.

The Heading 1 is the Welcome title, not the WordPress page title. The text under it, up to the next
heading, is the Welcome text, not the excerpt. The page title and excerpt are left as they are.

Welcome is written to ACF only when the page REST `acf` object has exactly one key ending in
`title` and exactly one ending in `text`. If `acf` is missing or the keys are ambiguous, those
fields are not guessed: the H1 and the text under it are prepended to the page content instead.

Yoast is written from non-empty `MT:` / `MD:` values: page meta `_yoast_wpseo_title` and
`_yoast_wpseo_metadesc`, then `POST /wp-json/yoast/v1/bulk_editor/update_search`. An empty SEO field
is not sent. The site user needs permission for that Yoast endpoint. If the site does not keep the
values, the content write still stands and the report says so.

By default the body is flat core blocks (heading, paragraph, list, table). Two themes are built in
and selected with `--theme`:

- `tc-review` — container `hc/container`, section `hc/alternate-group-section`, plus that theme's
  FAQ and media markup.
- `jupiter` — no container, section `hb/g-section`, plus that theme's FAQ and media markup.

FAQ field keys for those two themes live in `src/theme/presets.ts` (`THEME_FAQ_KEYS`). The plan
report prints the keys actually used for that run.

For a site that is neither theme, pass the block names for that run:

- `--container-block` and `--section-block` — either, both, or neither. The shape is
  `namespace/block-name` (for example `hc/container`), not the CSS class `wp-block-...`.
- `--acf-faq-repeater-key`, `--acf-faq-question-key`, `--acf-faq-answer-key` — all three or none.
- `--media-block jupiter` or `--media-block tc-review` — media markup only. Built-in themes already
  include their own.

`fill-draft` checks the shape of `--container-block` and `--section-block` and refuses a CSS class.
Take the real name from the `<!-- wp:namespace/block-name -->` comment in a page's raw content
(`?context=edit`), not from a UI label.

## Desktop app

Electron wraps the same `fill-draft` / `fill-draft-apply` path. Pick a `.docx`, paste the edit URL,
choose a theme, preview, then write. The window is Ukrainian. Because the plan step refuses a page
that is not a draft, preview of a published page fails even though apply itself can update one.
The Page-to-page tab and the model settings are hidden in the window; the commands behind them are
still there.

Site URL, username, and Application Password are saved in `settings.json` under Electron
`userData`, with the model settings, custom themes, and the last target URL, theme, and
media-block checkbox. Nothing from that file is bundled into the installer.

Custom themes are created on the Themes tab (form or JSON) and stored only in that local file.
Built-in TC review and Jupiter stay in the theme dropdown and are not edited there. A custom theme
can reuse Jupiter or TC review media markup; its container, section, and FAQ keys stay as entered.

```bash
npm run app:start    # run locally
npm run app:build     # build a Windows installer into ./release
```

The installer is unsigned, so Windows SmartScreen warns on first run ("Докладніше" → "Виконати
все одно").

## Project layout

```
src/cli/          command entry points (inspect, rewrite, dry-run, apply, verify, fill-draft, fill-draft-apply)
src/docx/         DOCX parsing and preflight validation
src/html/         public page fetch and article extraction
src/ai/           paraphrase provider and leaf checks
src/model/        canonical, site-neutral ArticleIR
src/theme/        built-in tc-review and jupiter presets, including FAQ field keys
src/transform/    ArticleIR -> Gutenberg block HTML
src/wordpress/    REST read/write, Welcome ACF, Yoast bulk editor
src/security/     credential loading, log redaction
electron/         desktop app (main/preload/renderer); local settings live in Electron userData
tests/unit, tests/integration
```

## Limitations

- Images are never uploaded or referenced.
- Welcome ACF is written only when REST already exposes one title key and one text key. Otherwise
  the H1 and the text under it go into the page content. Field keys are not invented.
- Yoast depends on the bulk editor endpoint and the user's permission. A failed Yoast write does
  not roll back the content.
- `fill-draft` will not plan a page that is not a draft, even though `fill-draft-apply` can update
  a page that is already published.
- A custom block name or field key still has to match that site. A wrong value can look fine on
  the front end and be empty or invalid in the editor.
