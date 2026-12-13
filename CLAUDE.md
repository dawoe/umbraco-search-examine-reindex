# CLAUDE.md

Guidance for Claude Code when working in this repository.

## Project overview

`Umbraco.Community.Search.Examine.Reindex` is an add-on for Umbraco Search (the search
abstraction built into Umbraco CMS 19) with the Examine provider. It adds a **Reindex** detail box to
the index workspace in the backoffice. Reindex flushes the database cache of index values and
re-collects them from content; the optional rebuild flushes the cache and triggers Umbraco
Search's own index rebuild.

Design spec: `docs/superpowers/specs/2026-09-15-reindex-detail-box-design.md`.
Implementation plan: `docs/superpowers/plans/2026-09-15-reindex-detail-box.md`.
Design spec (Umbraco 18 upgrade): `docs/superpowers/specs/2026-09-16-umbraco-18-upgrade-design.md`.
Implementation plan (Umbraco 18 upgrade): `docs/superpowers/plans/2026-09-16-umbraco-18-upgrade.md`.
Design spec (Umbraco 19 upgrade): `docs/superpowers/specs/2026-12-12-umbraco-19-upgrade-design.md`.
Implementation plan (Umbraco 19 upgrade): `docs/superpowers/plans/2026-12-12-umbraco-19-upgrade.md`.

## Solution layout

- `src/Umbraco.Community.Search.Examine.Reindex.slnx` — solution (slnx format)
- `src/code/Umbraco.Community.Search.Examine.Reindex/` — NuGet package (Razor SDK project, ships
  `wwwroot/App_Plugins/searchreindex` built by the client)
- `src/code/Umbraco.Community.Search.Examine.Reindex.Client/` — backoffice client (TypeScript,
  Lit, Vite). Output goes to the package's `wwwroot/App_Plugins/searchreindex` (gitignored)
- `src/tests/Umbraco.Community.Search.Examine.Reindex.Tests/` — NUnit + Moq unit tests (26 tests)
- `src/tests/Umbraco.Community.Search.Examine.Reindex.E2E/` — Playwright end-to-end tests (6
  tests: 1 auth setup + 5 specs, including the reindex freshness spec)
- `test-sites/Website-V19/` — Umbraco 19 test site referencing the package project (in the
  solution). It also carries the test-only reindex probe (`ReindexProbe/`) the E2E freshness spec
  drives. `test-sites/Website-V18/` and `test-sites/Website-V17/` are kept on disk for the 18.x
  and 17.x lines but are not in the solution, and no longer build on this branch: they pin older
  Umbraco versions while project-referencing a package that now requires Umbraco 19 / .NET 11.
- `src/assets/` — NuGet readme and icon

## Build and test

```bash
# Client (must run before dotnet build so App_Plugins exists)
cd src/code/Umbraco.Community.Search.Examine.Reindex.Client
npm ci
npm run build

# .NET
cd src
dotnet restore
dotnet build
dotnet test

# Test site (https://localhost:44310, admin@example.com / 1234567890). Needs the .NET 11 SDK.
cd test-sites/Website-V19
dotnet run

# Regenerate the TypeScript API client (test site must be running)
cd src/code/Umbraco.Community.Search.Examine.Reindex.Client
npm run generate-api

# E2E tests (test site must be running)
cd src/tests/Umbraco.Community.Search.Examine.Reindex.E2E
npm ci && npx playwright install chromium
npm run test:e2e
```

## Coding conventions

### C#

- `src/.editorconfig` and `src/stylecop.json` are authoritative. Analyzer warnings must be fixed,
  not suppressed.
- Every file starts with the StyleCop header:
  `// <copyright file="X.cs" company="Umbraco community">` / copyright line / `// </copyright>`.
- Usings outside the namespace, file-scoped namespaces, expression-bodied members where possible,
  `var` when the type is built-in or apparent, braces always.
- XML documentation on all public and internal members (`documentInternalElements` is on).
- Service registration through `IUmbracoBuilder` extension methods plus an `IComposer`.
- Only depend on public Umbraco Search APIs. On Umbraco 19 they live in `Umbraco.Core`, under
  `Umbraco.Cms.Core.Search.Configuration` and `Umbraco.Cms.Core.Search.Indexing`.

### Client

- Follow the Umbraco Search client patterns: repository → server data via generated hey-api
  client, `tryExecute` for errors, `UmbLitElement` elements, localization through
  `this.localize.term('searchExamineReindex_...')`.
- Types and contexts for Umbraco Search (`ManifestSearchIndexDetailBox`, `UMB_SEARCH_CONTEXT`,
  `UMB_SEARCH_WORKSPACE_CONTEXT`) come from `@umbraco-cms/backoffice/search-management`. They stay
  external in the Vite build like every other `@umbraco-cms/backoffice` import.
- Interactive elements carry `data-mark` attributes for E2E selectors.

## Reference sources on disk

- Umbraco Search: since Umbraco 19 it lives in the Umbraco-CMS repository itself
  (`src/Umbraco.Cms.Search.Core`, `src/Umbraco.Cms.Search.Provider.Examine`, abstractions under
  `src/Umbraco.Core/Search`, client under `src/Umbraco.Web.UI.Client/src/packages/search-management`).
  There is no local copy; read the `release-19.0.0` tag on GitHub. The old standalone checkout at
  `C:\forks\Umbraco.Cms.Search` is gone.
- Umbraco CMS 17.4.2: `C:\forks\Umbraco-CMS-release-17.4.2\Umbraco-CMS-release-17.4.2` — this tree
  corresponds to the `v17/develop` maintenance line, not this branch's `develop`. It predates the
  Swashbuckle → `Microsoft.AspNetCore.OpenApi` migration, so it is not a reference for the
  Umbraco 18+ APIs this package now uses (`AddBackOfficeOpenApiDocument`,
  `WithBackOfficeAuthentication`, etc.). There is no Umbraco 18 or 19 source tree on this machine.

## Gotchas

- Umbraco Search's built-in "Rebuild" repopulates the Examine index from the **database cache**
  of index documents (`ContentIndexingDataCollectionService.CollectAsync` reads the cache first).
  Only flushing the cache makes handler changes visible. That is the reason this package exists.
  Re-verified on Umbraco 19.0.0, and guarded by the E2E freshness spec's canary step: if the
  built-in Rebuild ever refreshes values, that step fails with a message saying so.
- The client pins TypeScript 6.0: `@hey-api/openapi-ts` (now 0.99.0 — `@umbraco-cms/backoffice`
  18 and 19 peer-require `>=0.97.0 <1.0.0` / `>=0.99.0 <1.0.0`, so the old 0.85.2 pin fails `npm install` with ERESOLVE)
  still cannot run on TypeScript 7 (the native rewrite removes the classic compiler API), so
  `npm run generate-api` fails silently with it. The old TS2578 failure on 5.8/5.9 (`Unused
  '@ts-expect-error' directive` in the generated `client.gen.ts`) is gone under 0.99.0 — that was
  re-tested with TypeScript 5.9.3 installed outside the project's own `^6.0.3` pin, so if a future
  check against the pinned 6.0.3 itself gives a different result, that is a new data point, not a
  contradiction of this one — but the pin stays at 6.0.3 to match Umbraco 19's own backoffice client
  (`src/Umbraco.Web.UI.Client` pins `typescript` 6.0.3 at `release-19.0.0`).
- `@hey-api/openapi-ts` 0.99 resolves `runtimeConfigPath` relative to `process.cwd()`, not the
  output directory as earlier versions did; that is why `openapi-ts.config.ts` now points it at
  `./src/hey-api.ts`.
- The client build must run before `dotnet build`: the Razor SDK project ships whatever is in
  `wwwroot/App_Plugins/searchreindex`, which is gitignored.
- `npm run generate-api` needs the test site running on https://localhost:44310. The generated
  `src/api` folder is committed; `openapi.json` is not.
- Umbraco 18 replaced Swashbuckle with `Microsoft.AspNetCore.OpenApi`. The document is registered
  with `builder.AddBackOfficeOpenApiDocument(name, ...)`; `WithBackOfficeAuthentication()` replaces
  `BackOfficeSecurityRequirementsOperationFilterBase`, and operation IDs come from an
  `AddOperationTransformer` callback because `IOperationIdHandler` was removed. The transformer is
  scoped to this package's document, so unlike the old global `OperationIdHandler` it needs no
  controller-namespace check.
- A class library that registers an OpenAPI document needs
  `<InterceptorsNamespaces>$(InterceptorsNamespaces);Microsoft.AspNetCore.OpenApi.Generated</InterceptorsNamespaces>`
  in its csproj, or the build fails with `CS9137: The 'interceptors' feature is not enabled`.
- The OpenAPI document moved from `/umbraco/swagger/{name}/swagger.json` to
  `/umbraco/openapi/{name}.json`, and is now OpenAPI 3.1 rather than 3.0. It is pretty-printed, so
  any grep against it must tolerate whitespace after the colon (`'"operationId": *"..."'`, not
  `'"operationId":"..."'`). Generated integer fields also arrive typed as `number | string` — for
  example `ReindexStatus.processedItems`/`totalItems` (C# `long`) and `ProblemDetails.status` (C#
  `int?`) both come out as `"type": [..., "integer", "string"]` with a numeric-string `pattern`.
  This is not a 3.0 → 3.1 effect and not specific to `long`: the `pattern` is the giveaway that it
  is `JsonNumberHandling.AllowReadingFromString` in the JSON options used for schema generation,
  which applies to any C# integer property. `ReindexRepository#map` coerces the affected fields
  with `Number(...)`, while the app's own `ReindexStatus` in `src/types.ts` stays `number`.
- Moq and `out` parameters: set up with `out It.Ref<long>.IsAny` and return through a custom
  delegate that has the same signature (see `IndexContentEnumeratorTests`).
- `IndexOptions.RegisterContentIndex<TIndexer, TSearcher, TStrategy>` accepts interface types as
  type arguments, which keeps tests free of fakes.
- In rebuild mode the element does not call `workspaceContext.setState('loading')`: Umbraco
  Search's `IndexRebuildCompleted` event can arrive before the next poll and would leave the
  workspace stuck in the loading view. It calls `setUserWaitingForIndexUpdate` instead.
- Umbraco's own toast for a finished rebuild: on Umbraco 19 its message is
  "{0} has finished rebuilding." (title "Rebuild completed"); the E2E specs wait for text matching
  `/has finished rebuilding/i`. On 18 it was "… has completed successfully.".
- Umbraco 19 ships Umbraco Search and the Examine provider inside `Umbraco.Cms` and registers them
  itself (`SearchCoreComposer`, `ExamineSearchProviderComposer`). Hosts no longer call
  `AddSearchCore()`/`AddExamineSearchProvider()`, the test site has no `WebsiteComposer`, and there
  is no `Umbraco.Cms.Search.BackOffice` package or `@umbraco-cms/search` npm package any more.
- `IIndexDocumentService.DeleteAsync` requires a `CancellationToken` on 19; the reindexer passes the
  background task's token.
- The E2E freshness spec relies on test-site-only plumbing in `test-sites/Website-V19/ReindexProbe`:
  an `IContentIndexer` writing a `reindexProbe` field, `PUT /umbraco/reindex-probe/api/v1/value` to
  change it, `GET /umbraco/reindex-probe/api/v1/rebuilds/{indexAlias}` counting
  `IndexRebuildCompletedNotification`s, and `GET /umbraco/reindex-probe/api/v1/indexer-calls/{key}`
  counting how often the indexer collected values for a document. The premise canary uses that
  count (a cache-served rebuild never calls indexers) rather than reading the index, because
  `IndexRebuildCompletedNotification` fires before Examine's asynchronous commit. It reads indexed values through the Examine provider's
  `GET /umbraco/examine/api/v1/{indexAlias}/document/{key}` and triggers the built-in rebuild with
  `PUT /umbraco/management/api/v1/search/rebuild?indexAlias=...`. The probe value is per-process
  state; a site restart resets it.
- The test site uses `Clean` 19.0.0-rc04, the newest available. It installs, but its front-end
  views call `Html.GetBlockListHtml`, which Umbraco 19.0.0 no longer has, so public pages return
  500. The backoffice and the E2E suite are unaffected. Revisit when Clean ships a 19 GA.
- Umbraco 19's default `ModelsMode` is `Nothing`; the test site sets `InMemoryAuto` in
  `appsettings.Development.json` (allowed because it references
  `Umbraco.Cms.DevelopmentMode.Backoffice`).
- Umbraco 19 strips `Cache=Shared` from SQLite connection strings on every start (it causes locking
  errors with WAL), so the test site's connection string no longer has it.
- `Direction` (member ordering) lives in `Umbraco.Cms.Core`, not in a `Persistence` namespace.
- MVC application-part discovery for the test site is incremental on `project.assets.json`: after
  adding the first controller to a referenced project, run `dotnet clean` in
  `test-sites/Website-V19` or the controllers 404 until the next full rebuild. Never work around
  this with `AddControllers().AddApplicationPart(...)` from a composer.
- `IIndexContentReindexer` is registered transient (not singleton) because it captures Umbraco
  Search's transient `IDistributedContentIndexRefresher` and `IDistributedContentIndexRebuilder`;
  the shared state lives in the singleton `IReindexStatusTracker`.
- `tryExecute` shows Umbraco's generic error toast by default; the repository passes
  `{ disableNotifications: true }` because the element owns all user-facing messages (409 must
  attach silently, polling errors must stay silent).
- Notification data uses `headline`, not `title`; `title` is silently ignored and the toast shows
  only the message.
- E2E: Playwright's built-in `request` fixture is not authenticated against the backoffice API;
  use `umbracoApi.get(...)` from the testhelpers fixture.
- `@umbraco/playwright-testhelpers` is deprecated: Umbraco 18 moved backoffice auth to httpOnly
  OAuth2/PKCE cookies (`__Host-umbAccessToken`), and that package's last release still expects
  Umbraco 17's `localStorage` token, so it crashes in fixture setup. Use
  `@umbraco-cms/acceptance-test-helpers` instead — same `test`/`ApiHelpers`/`UiHelpers`/
  `ConstantHelper` surface, but it reads `STORAGE_STATE_PATH` (the old package read the typo'd
  `STORAGE_STAGE_PATH`) and brings its own `tslib`, so the E2E project no longer needs an explicit
  `tslib` dependency.
- Booting the test site makes Umbraco append an `Imaging.HMACSecretKey` block to
  `test-sites/Website-V19/appsettings.json`. It is a generated secret and must never be committed
  — `git checkout -- test-sites/Website-V19/appsettings.json` after any local run that dirties it.
- Start the test site with plain `dotnet run`. Passing `--no-launch-profile` skips the launch
  profile that sets `ASPNETCORE_ENVIRONMENT=Development`, so the site runs as Production, the
  unattended install silently never happens, and the site appears up but has no database.
- `"DOM.Iterable"` is in the client tsconfig `lib` because the generated hey-api client iterates
  `URLSearchParams`.
- The E2E specs deliberately do not assert an intermediate `Running` status because small sites
  finish before the first poll.
