# Umbraco 19 upgrade — design

Date: 2026-12-12

## Intent

Make `Umbraco.Community.Search.Examine.Reindex` work on Umbraco 19, as a straight port of the
18 line: same Reindex detail box, same behaviour, same public C# API surface. Umbraco 19.0.0 is
released (GA, not an RC) on NuGet and npm.

Reference: [Umbraco 19 breaking changes](https://docs.umbraco.com/umbraco-cms/get-started/upgrading-and-migrating/version-specific).

### Why the package is still needed on 19

Umbraco 19 moves Umbraco Search into Umbraco itself, which raised the question of whether the
built-in Rebuild now refreshes index values on its own. It does not. Verified against the
`release-19.0.0` tag of `umbraco/Umbraco-CMS`:

- `ContentIndexingDataCollectionService.CollectAsync` still returns the cached
  `IndexDocument` from `IIndexDocumentService.GetAsync` when one exists, and only runs the
  content indexers on a cache miss.
- Nothing on the rebuild path (`ContentIndexingService.Rebuild` →
  `ContentChangeStrategyBase.RebuildAsync`) deletes from `IIndexDocumentService`. The cache is
  only flushed by content change notifications (`ContentNotificationHandlerBase`), content type
  changes (`ContentTypeIndexingService`), element changes and language deletion.

So after a change to an indexing handler, the built-in Rebuild still repopulates the index with
stale values, exactly as on 18.

## Goals, non-goals, anti-goals

**Goals**

- The package builds, tests and runs on Umbraco 19.0.0 / .NET 11.
- The Reindex detail box appears on Examine indexes and both modes (reindex, reindex + rebuild)
  behave as on 18.
- The 18 line keeps living on a maintenance branch.

**Non-goals**

- Any change to reindex behaviour, the detail box UI, localization, or the public C# API.
- Supporting 18 and 19 from one build.
- Adopting new 19 features (runtime async, new search APIs) beyond what the port forces.

**Anti-goals** — the port fails, even if it compiles, if:

- the detail box stops showing on Examine indexes, or shows on non-Examine indexes;
- reindex mode no longer refreshes values from content (the reason the package exists);
- the generated TypeScript client's function names change (`reindex`, `getReindexStatus`).

## Approaches

**Overall shape — one sensible way.** Repeat the 18 upgrade playbook: cut a maintenance branch,
single-target the new framework, make mechanical changes only. Multi-targeting 18 and 19 is not
viable: 18 is `net10.0` and 19 is `net11.0`, and the backoffice client imports from different npm
packages (`@umbraco-cms/search` vs `@umbraco-cms/backoffice/search-management`), so one client
bundle cannot serve both.

**Package dependencies — the one real choice.**

- **A (chosen).** Keep depending on `Umbraco.Cms.Search.Provider.Examine [19.0.0,20.0.0)` plus
  `Umbraco.Cms.Api.Management`. Same shape as 18, minus the beta. States the package's Examine
  intent in NuGet, costs nothing for normal sites (the `Umbraco.Cms` 19 meta-package already
  depends on the Examine provider). Cost: a site that swapped Examine out still pulls it in.
- **B (rejected).** Depend only on `Umbraco.Cms.Api.Management` (which brings
  `Umbraco.Cms.Core`). Builds, because every search type the package uses now lives in
  `Umbraco.Core`, and it is the leanest graph. Rejected because nothing in NuGet would then
  signal that the package is Examine-specific, and on a non-Examine site it installs and then
  shows nothing.

Dave picked A: the package name and the detail box's provider condition both promise Examine,
and it keeps the dependency list parallel to the 18 line.

## Branch and version strategy (decided)

- The 18 work is already merged into `develop` (PR #4, `d12226d`).
- Before any 19 work: create `v18/develop` from `origin/develop` and push it. It becomes the
  18.x maintenance line, like `v17/develop` for 17.
- The 19 work lands on `feature/v19-version`, cut from `origin/develop`, merged back into
  `develop`. `develop`/`main` become the 19 line.
- CI triggers for `v18/develop` are **not** changed on this branch. On the 18 upgrade, adding
  maintenance-branch triggers here turned out to be a no-op and was reverted (`0869ed7`); any CI
  setup for 18.x is done on `v18/develop` itself and is out of scope here.
- No multi-targeting (see Approaches).
- Where the work stops (Claude's call): an open PR from `feature/v19-version` into `develop`.
  Merging is Dave's call, because every push to `develop` runs `beta-release.yml` and publishes
  a `19.0.0-beta-N` package. A stable 19.0.0 (merge to `main` plus a manual `release.yml` run)
  is out of scope.

## Dependencies

`src/Directory.Build.props`:

- `TargetFramework` `net10.0` → `net11.0`.
- `AssemblyVersion`, `VersionPrefix`, `InformationalVersion` `18.0.0` → `19.0.0`.

`src/Directory.Packages.props`:

| Package | From | To |
| --- | --- | --- |
| `Umbraco.Cms.Web.Website` | `[18.0.0,19.0.0)` | `[19.0.0,20.0.0)` |
| `Umbraco.Cms.Core` | `[18.0.0,19.0.0)` | `[19.0.0,20.0.0)` |
| `Umbraco.Cms.Api.Management` | `[18.0.0,19.0.0)` | `[19.0.0,20.0.0)` |
| `Umbraco.Cms.Search.Provider.Examine` | `18.1.0-beta.1` | `[19.0.0,20.0.0)` |

Test-only packages (NUnit, Moq, coverlet, StyleCop) are bumped only if they fail on .NET 11.
Both `packages.lock.json` files regenerate.

The .NET 11 SDK (11.0.101) is installed on this machine.

## Server code

### Namespace moves

The Umbraco Search abstractions moved from the `Umbraco.Cms.Search.Core` assembly into
`Umbraco.Core`, under new namespaces. Types this package uses, all verified at `release-19.0.0`:

| Type | 18 namespace | 19 namespace |
| --- | --- | --- |
| `IndexOptions`, `ContentIndexRegistration` | `Umbraco.Cms.Search.Core.Configuration` / `.Models.Configuration` | `Umbraco.Cms.Core.Search.Configuration` |
| `IIndexDocumentService`, `IDistributedContentIndexRefresher`, `IDistributedContentIndexRebuilder`, `IPublishedContentChangeStrategy`, `IDraftContentChangeStrategy`, `IContentChangeStrategy`, `ContentState` | `Umbraco.Cms.Search.Core.Services.ContentIndexing` / `.Models.Indexing` | `Umbraco.Cms.Core.Search.Indexing` |

The builder resolves exact namespaces per type from the compiler; the table is a guide, not a
contract. `Umbraco.Cms.Search.Provider.Examine.Services.Indexer`/`Searcher` (used only in tests)
keep their namespace.

CLAUDE.md currently says "only depend on public Umbraco Search APIs
(`Umbraco.Cms.Search.Core.Services.ContentIndexing`)". On 19 this becomes the
`Umbraco.Cms.Core.Search.*` namespaces; the rule itself is unchanged.

### Signature changes

- `IIndexDocumentService.DeleteAsync(Guid[] ids, bool published, CancellationToken)` — the token
  is now required. `IndexContentReindexer.ProcessBatchAsync` passes the background-task
  `CancellationToken` it already has in `RunAsync` (threaded through as a parameter).
- Unchanged and verified: `IDistributedContentIndexRefresher.RefreshContent/RefreshMedia/RefreshMember`,
  `IDistributedContentIndexRebuilder.Rebuild(string)` returning `bool`,
  `IndexOptions.GetContentIndexRegistration`, `ContentIndexRegistration.ContentChangeStrategy` /
  `.ContainedObjectTypes`, `IContentService/IMediaService.GetPagedDescendants(int, long, int, out long, ...)`,
  `IMemberService.GetAll(long, int, out long, string, Direction, bool, string?, string)`,
  `IBackgroundTaskQueue.QueueBackgroundWorkItem`.

### OpenAPI registration

`builder.AddBackOfficeOpenApiDocument`, `.WithTitle`, `.WithBackOfficeAuthentication()` and
`.ConfigureOpenApiOptions` all still exist in 19. The operation transformer only sets
`operation.OperationId`, so the .NET 11 `Microsoft.OpenApi` change (request/response `Content`
now `IDictionary<string, IOpenApiMediaType>`) does not touch it. The `InterceptorsNamespaces`
property in the csproj stays. If the build disagrees, fix what it reports; operation IDs must stay
`reindex` and `getReindexStatus`.

### Controllers

`[ApiController]`, `[BackOfficeRoute]`, `[Authorize(Policy = AuthorizationPolicies.SectionAccessSettings)]`,
`[MapToApi]`, `[ApiVersion("1.0")]`, `ManagementApiControllerBase` and `ProblemDetailsBuilder` all
still exist. No changes expected.

### Registration and composer

On 19, Umbraco Search registers itself: `SearchCoreComposer` calls `AddSearchCore()` and
`ExamineSearchProviderComposer` calls `AddSearchCore().AddExamineSearchProvider()`. Hosts no
longer call these. `SearchExamineReindexComposer` stays as it is: it only registers this package's
services and OpenAPI document, and `IndexOptions` is read lazily in `Start()`, so composer order
does not matter.

The XML `<remarks>` on `AddSearchExamineReindex` ("Requires `AddSearchCore()` and
`AddExamineSearchProvider()` to be called by the host") is updated to say Umbraco 19 registers
Umbraco Search and the Examine provider itself.

### .NET 11 side effects

- NU1510 warns on direct references to `Microsoft.Extensions.Options` and similar. The package
  has none (it only `using`s the namespace); if one appears, remove it rather than suppress.
- Strict Base64 / exact double→decimal conversion: the package does neither.

### Unit tests

The 25 NUnit tests change only for the namespace moves and the `DeleteAsync` setups/verifies
(which gain `It.IsAny<CancellationToken>()`). No existing assertion changes meaning. The
implementation plan adds one test, checking that the background task's cancellation token reaches
the cache delete, so the count goes to 26. Any other test change is a signal that something
unintended moved.

## Client

- `@umbraco-cms/backoffice` `^18.0.0` → `^19.0.0`.
- `@umbraco-cms/search` is **removed**: it has no 19 release; its contents moved into the
  backoffice package. Imports change:
  - `ManifestSearchIndexDetailBox` (type), `UMB_SEARCH_CONTEXT`, `UMB_SEARCH_WORKSPACE_CONTEXT` →
    `@umbraco-cms/backoffice/search-management` (all three are exported there at 19.0.0).
  - Nothing is left that needs Umbraco Search's importmap; `@umbraco-cms/backoffice/*` stays
    external through the existing `external: [/^@umbraco/]` Vite rule.
- Unchanged, verified: the `searchIndexDetailBox` extension type and its `meta.label`/`column`,
  the `Umb.Search.Condition.IndexProviderName` condition alias with `match: 'search-examine-provider'`,
  `setUserWaitingForIndexUpdate(indexAlias, isWaiting)` on the search context, and `unique` on the
  workspace context.
- `@hey-api/openapi-ts` stays `^0.99.0` (backoffice 19 peer-requires `>=0.99.0 <1.0.0`).
  TypeScript stays pinned at `^6.0.3`.
- `src/api` is regenerated with `npm run generate-api` against the 19 test site and committed. A
  non-empty diff is reviewed and explained, not accepted wholesale.
- Cookie-only backoffice auth: `src/hey-api.ts` spreads `umbHttpClient.getConfig()`, so it should
  inherit `credentials: 'include'` with no code change. This is verified by the E2E run, not
  assumed.
- `public/umbraco-package.json`: `"version"` and the `entry-point.js?v=` cache-buster
  `18.0.0` → `19.0.0`. (The 18 port missed this and fixed it afterwards in `52e3540`.)
- `tsc && vite build` must stay clean.

## Test site

A new `test-sites/Website-V19`, mirroring `Website-V18`:

- `net11.0`, `RootNamespace` `Website_V19`, same csproj shape (`CompressionEnabled=false`,
  `CopyRazorGenerateFilesToPublishDirectory=true`, `RazorCompileOnBuild/Publish=false`,
  app-local ICU).
- Packages: `Umbraco.Cms` 19.0.0, `Umbraco.Cms.DevelopmentMode.Backoffice` 19.0.0, `Clean`
  `19.0.0-rc04` (latest; no GA yet), and a `ProjectReference` to the package project. **No**
  `Umbraco.Cms.Search.*` package references and **no** `WebsiteComposer` — Umbraco 19 brings and
  registers Search and Examine itself.
- `Program.cs` unchanged.
- `appsettings.json` / `appsettings.Development.json` copied from V18 (SQLite, unattended install
  as `admin@example.com` / `1234567890`), without any `Imaging.HMACSecretKey` block.
- Models mode (Claude's call): V18 does not set `ModelsMode`, relying on the old `InMemoryAuto`
  default. 19's default is `Nothing`, which would leave Clean's strongly typed front-end views
  without models. `appsettings.Development.json` sets
  `Umbraco:CMS:ModelsBuilder:ModelsMode = InMemoryAuto` explicitly; 19 allows this because
  `Umbraco.Cms.DevelopmentMode.Backoffice` is referenced. The E2E suite only uses the backoffice,
  so this matters for poking at the site by hand, not for the tests.
- `Properties/launchSettings.json` copied, keeping port 44310 and
  `ASPNETCORE_ENVIRONMENT=Development`.
- Site-level `.gitignore` copied. Views are not copied from V18; Clean installs its own on first
  boot. Following the V18 precedent (Claude's call), the files Clean generates under `Views/**`
  and `wwwroot/**` are committed, so a fresh clone boots and runs E2E without Clean re-creating
  them.
- In the `.slnx`, the `Website-V18` project entry is replaced by `Website-V19`, keeping
  `<Build Solution="Release|*" Project="false" />`.
- `test-sites/Website-V18` stays on disk, out of the solution. It no longer builds on this branch
  (it pins 18.x while project-referencing a 19 package), same as V17 today.

- The test site also carries the reindex-probe plumbing for the freshness E2E spec (see E2E).

Fallback, builder's call: if `Clean 19.0.0-rc04` will not install or boot on Umbraco 19.0.0, drop
Clean and let the E2E suite run on an empty site (the existing specs do not depend on specific
content, and the freshness spec creates its own document), and record that in CLAUDE.md.

## E2E

- `@umbraco-cms/acceptance-test-helpers` `18.1.1` → `19.0.0`.
- The rebuild spec waits for Umbraco's own "rebuild finished" toast. 19 reworded it from
  "… has completed successfully." to `"{0} has finished rebuilding."` (title "Rebuild
  completed"). The regex becomes `/has finished rebuilding/i`, and the comment above it is
  updated.
- `INDEX_ALIAS = 'Umb_PublishedContent'` matches the 19 built-in index name.
- `WORKSPACE_PATH` (`/umbraco/section/settings/workspace/search-index/edit/{alias}`): the entity
  type is still `search-index`; the path is confirmed in the running site, not assumed.
- `data-mark` selectors are this package's own and do not change.
- The suite runs against Website-V19 on the existing URL and credentials. Pass = 1 auth setup +
  5 specs (the 4 existing plus the freshness spec below).

### New spec: reindex picks up fresh index values (decided)

The existing specs only check status and toasts; a reindex that flushed nothing would pass them.
Dave chose to close that gap with an automated spec rather than a one-off manual check, so it also
guards every future upgrade.

**Test-site plumbing (test-site code only, never shipped in the package):**

- A probe value held in a singleton in Website-V19 (for example `ReindexProbeState`).
- A `ReindexProbeContentIndexer : IContentIndexer` (`Umbraco.Cms.Core.Search.Indexing`) that adds
  one field, `reindexProbe`, carrying the current probe value, for every document, for both
  published and draft.
- A small authenticated backoffice endpoint on the test site to set the probe value (for example
  `PUT /umbraco/reindex-probe/api/v1/value`), callable from the spec with `umbracoApi`.
- A composer in Website-V19 registering the three.

**Reading the index:** the Examine provider's own endpoint
`GET /umbraco/examine/api/v1/{indexAlias}/document/{documentKey}` returns a document's indexed
fields (verified at `release-19.0.0`, `ExamineApiController.GetDocument`). The spec reads
`reindexProbe` from it through `umbracoApi.get(...)`. Index updates are asynchronous after the
status reports idle, so every read uses `expect.poll` with a timeout, not a single read.

**Flow, on `Umb_PublishedContent`:**

1. Create and publish a throwaway document (doc type + document via the acceptance-test-helpers
   API, unique names), so the spec does not depend on Clean's content. Delete both afterwards.
2. Set the probe to `before-<random>`. Run the package's reindex (default mode) through the detail
   box and wait for idle. Assert the field reads `before-…`. This also seeds the cache.
3. Set the probe to `after-<random>`. Trigger Umbraco Search's **built-in** Rebuild and wait for it
   to finish. Assert the field **still** reads `before-…`. This is a canary for the package's
   premise; its failure message says the built-in Rebuild now refreshes values and the package may
   be obsolete. (Claude's call: a failing canary is the signal we want if a 19.x patch changes
   this.)
4. Run the package's reindex (default mode) through the detail box. Assert the field reads
   `after-…`.
5. Set the probe to `rebuild-<random>`. Run the package's reindex with the rebuild toggle on and
   wait for Umbraco's rebuild-finished toast. Assert the field reads `rebuild-…`.

Left to the builder: the exact endpoint shape and route, how the indexer is registered, and how
the probe value is reset between runs (it is per-process state, so a site restart resets it).

## CI

- All three workflows (`pr-validation.yml`, `beta-release.yml`, `release.yml`): `dotnet-version`
  `10.x` → `11.x`. Nothing else changes (node version, triggers, steps).

## Documentation

- `README.md` and `src/assets/readme.md`: "Requires Umbraco 18 …" → Umbraco 19; remove the
  "`18.1.0-beta.1` prerelease" note; say Umbraco 19 registers Umbraco Search and the Examine
  provider itself; point to `v18/develop` for the 18.x line next to the existing 17.x note.
- `CLAUDE.md`: test-site path → `Website-V19`; Website-V18 status; the Search-in-core facts (no
  `@umbraco-cms/search`, imports from `@umbraco-cms/backoffice/search-management`, search types
  in `Umbraco.Cms.Core.Search.*`, no host composer); the new toast text; the reindex-probe
  plumbing and the freshness spec; the E2E count (1 auth setup + 5 specs); .NET 11 SDK; the
  updated "public Umbraco Search APIs" rule; reference to this spec and its plan. Gotchas that
  no longer apply (the `@umbraco-cms/search` importmap ones) are removed.
- `umbraco-marketplace.json` carries no version and is unchanged.

## Verification

Each step gates the next:

1. `dotnet build` in `src/` succeeds with no analyzer warnings.
2. `dotnet test` — 26 tests green.
3. Client: `npm ci && npm run build` clean.
4. Website-V19 boots on https://localhost:44310 and installs unattended (run `dotnet clean` in
   the site first if the package's controllers 404 — cold application-part discovery).
5. `GET /umbraco/openapi/search-examine-reindex.json` contains operation IDs `reindex` and
   `getReindexStatus` with the backoffice security scheme.
6. `npm run generate-api` then `npm run build`; the `src/api` diff is reviewed and explained.
7. Playwright suite passes: 1 auth setup + 5 specs, including the freshness spec.
8. `git checkout -- test-sites/Website-V19/appsettings.json` if booting added an HMAC key.

## Risks

- **Clean is still an RC** (`19.0.0-rc04`, built against `19.0.0-rc2`). Fallback above.
- **.NET 11 OpenAPI.** The `Microsoft.OpenApi` 3.x jump may change the generated document in ways
  the type generator sees (schema shapes, nullability). Mitigated by stable operation IDs and
  reviewing the `src/api` diff.
- **Cookie-only auth.** If `umbHttpClient.getConfig()` does not carry credentials into the
  generated client, the API calls 401. The E2E run catches it; the fix stays inside
  `src/hey-api.ts`.
- **Freshness spec timing.** The refresh after a default-mode reindex is distributed and
  asynchronous, so reads poll. If the field takes long to settle on a slow machine, raise the poll
  timeout rather than adding sleeps.
- **Removed obsolete members (~400).** None of the APIs the package uses are among them
  (verified above), but the compiler is the final word.

## Left to the builder

- Exact namespaces per type and any further compile fixes the 19 build reports, within the
  constraint of no behaviour change.
- Test-only package bumps if .NET 11 needs them.
- The Clean fallback, if needed.
- Wording of doc updates.

## Out of scope

- Any reindex behaviour or UI change; the public C# API surface.
- CI or anything else on `v18/develop` beyond creating the branch.
- Adopting runtime async or other new 19 features.
- Refactoring unrelated to the upgrade.
