# Umbraco 19 upgrade Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Port `Umbraco.Community.Search.Examine.Reindex` to Umbraco 19.0.0 / .NET 11 with no behaviour change, and add an E2E spec proving reindex picks up fresh index values.

**Architecture:** Same playbook as the 18 upgrade: single-target `net11.0`, mechanical namespace and signature fixes (Umbraco Search now lives in `Umbraco.Core`), a new `Website-V19` test site that also carries test-only "reindex probe" plumbing, client imports moved to `@umbraco-cms/backoffice/search-management`, then E2E, CI and docs.

**Tech Stack:** .NET 11, Umbraco 19.0.0 (Search + Examine provider built in), NUnit + Moq, TypeScript 6.0 / Lit / Vite, `@hey-api/openapi-ts` 0.99, Playwright with `@umbraco-cms/acceptance-test-helpers` 19.0.0.

**Spec:** `docs/superpowers/specs/2026-12-12-umbraco-19-upgrade-design.md` — read it alongside this plan.

## Global Constraints

- `TargetFramework` `net11.0`; package version `19.0.0` (`AssemblyVersion`, `VersionPrefix`, `InformationalVersion`).
- `Umbraco.Cms.Web.Website`, `Umbraco.Cms.Core`, `Umbraco.Cms.Api.Management`, `Umbraco.Cms.Search.Provider.Examine`: `[19.0.0,20.0.0)`.
- No multi-targeting. No reindex behaviour, UI, localization or public C# API change.
- Operation IDs stay exactly `reindex` and `getReindexStatus`.
- TypeScript stays `^6.0.3`; `@hey-api/openapi-ts` stays `^0.99.0`; `@umbraco-cms/backoffice` `^19.0.0`; `@umbraco-cms/search` removed.
- Test site: `test-sites/Website-V19`, port 44310, `admin@example.com` / `1234567890`, started with plain `dotnet run`.
- C# in `src/`: StyleCop header, file-scoped namespaces, XML docs on public and internal members, analyzer warnings fixed not suppressed (see CLAUDE.md). Test-site code is exempt from the package's StyleCop rules but follows the same style.
- Never commit the `Imaging.HMACSecretKey` block Umbraco appends to `appsettings.json`.
- Nothing is pushed and no PR is opened without Dave's go-ahead. Work ends at an open PR into `develop`; merging is Dave's call.

## Review Focus

- **Draft index freshness.** A reindex of `Umb_Content` (draft strategy) must refresh draft values too, not just published. Pinned by the draft step in the freshness spec (Task 5).
- **Shutdown during reindex-with-rebuild.** The cache delete now takes a `CancellationToken`; it must be the background task's token, so shutdown cancels it. Pinned by a new unit test (Task 2).
- **Built-in Rebuild starts refreshing values in a 19.x patch.** The canary must fail with a message that says so, not a bare value mismatch. Pinned by the canary assertion's message (Task 5).
- **Numeric status fields after regenerating `src/api`.** `processedItems`/`totalItems` must still arrive as numbers in the element. Pinned by keeping `ReindexRepository#map`'s `Number(...)` coercion and checking the regenerated types (Task 4).
- **Fresh clone boots the test site.** Committed Clean files plus no database must still install unattended and serve the backoffice. Pinned by booting from a deleted `umbraco/Data` folder (Task 3).

---

### Task 1: Create the 18.x maintenance branch

**Files:** none.

- [ ] **Step 1: Create `v18/develop` from `origin/develop`**

Run: `git fetch origin && git branch v18/develop origin/develop`
Expected: `git log --oneline -1 v18/develop` shows `d12226d Merge pull request #4 …`.

- [ ] **Step 2: Ask Dave for the go-ahead to push it, then push**

Run (only after a yes): `git push -u origin v18/develop`
Expected: the branch is on `origin`. If Dave declines, leave it local and note it in the final report.

---

### Task 2: Port the package and unit tests to Umbraco 19

**Files:**
- Modify: `src/Directory.Build.props` (TFM, three version properties)
- Modify: `src/Directory.Packages.props` (four Umbraco versions)
- Modify: `src/code/Umbraco.Community.Search.Examine.Reindex/Services/IndexContentReindexer.cs`
- Modify: `src/code/Umbraco.Community.Search.Examine.Reindex/DependencyInjection/UmbracoBuilderExtensions.cs` (`<remarks>` only)
- Modify: any other package file with a `using Umbraco.Cms.Search.Core…` (find with `grep -rn "Umbraco.Cms.Search.Core" src/code`)
- Modify: `src/tests/Umbraco.Community.Search.Examine.Reindex.Tests/Services/IndexContentReindexerTests.cs`
- Regenerate: both `packages.lock.json`

**Interfaces:**
- Produces: a package that builds against Umbraco 19; `IndexContentReindexer.ProcessBatchAsync(UmbracoObjectTypes objectType, IContentBase[] items, ContentState[] states, bool rebuildIndex, CancellationToken cancellationToken)` (private; `RunAsync` passes its token).

- [ ] **Step 1: Bump framework and versions**

`Directory.Build.props`: `net10.0` → `net11.0`; `18.0.0` → `19.0.0` in the three version properties. `Directory.Packages.props`: the four Umbraco packages to `[19.0.0,20.0.0)` per Global Constraints.

- [ ] **Step 2: Restore with lock file update**

Run: `cd src && dotnet restore --force-evaluate`
Expected: restore succeeds; both `packages.lock.json` change.

- [ ] **Step 3: Update the tests first**

In `IndexContentReindexerTests.cs`:
- Move `using`s per the spec's namespace table: `Umbraco.Cms.Search.Core.Configuration`/`.Models.Indexing`/`.Services.ContentIndexing` → `Umbraco.Cms.Core.Search.Configuration` / `Umbraco.Cms.Core.Search.Indexing`. `Umbraco.Cms.Search.Provider.Examine.Services` stays.
- Every `DeleteAsync` setup/verify gains a third argument `It.IsAny<CancellationToken>()`.
- Add one test:

```csharp
/// <summary>
/// The cache flush in rebuild mode runs with the background task's cancellation token.
/// </summary>
[Test]
public void Start_RebuildMode_PassesQueueTokenToCacheDelete()
{
    using var source = new CancellationTokenSource();
    this.queueToken = source.Token;
    // arrange one published document as in the existing rebuild-mode document test
    // act: this.sut.Start(PublishedAlias, rebuildIndex: true)
    this.indexDocumentService.Verify(s => s.DeleteAsync(It.IsAny<Guid[]>(), true, source.Token), Times.Once);
}
```

- [ ] **Step 4: Run the build and confirm it fails for the expected reasons**

Run: `cd src && dotnet build`
Expected: FAIL. Errors are only missing `Umbraco.Cms.Search.Core…` namespaces in the package and `DeleteAsync` arity (CS7036 or similar). Any other error is a scope signal: stop and report it.

- [ ] **Step 5: Port the package code**

- Replace `Umbraco.Cms.Search.Core…` usings with the `Umbraco.Cms.Core.Search…` equivalents; let the compiler settle each type.
- Thread `RunAsync`'s `cancellationToken` into `ProcessBatchAsync` and pass it to `indexDocumentService.DeleteAsync(keys, published, cancellationToken)`.
- `AddSearchExamineReindex` `<remarks>`: replace the "Requires `AddSearchCore()` and `AddExamineSearchProvider()` to be called by the host" sentence with one saying Umbraco 19 registers Umbraco Search and the Examine provider itself. Keep "This method is idempotent."
- Fix any other compile error the build reports, without behaviour change (OpenAPI registration is expected to compile as is; see spec).

- [ ] **Step 6: Build and test**

Run: `cd src && dotnet build && dotnet test`
Expected: build with 0 warnings; 26 tests pass (25 existing + the new one).

- [ ] **Step 7: Commit**

```bash
git add src/Directory.Build.props src/Directory.Packages.props src/code src/tests
git commit -m "Port the package to Umbraco 19 and .NET 11"
```

---

### Task 3: Add the Website-V19 test site with the reindex probe

**Files:**
- Create: `test-sites/Website-V19/Website-V19.csproj`, `Program.cs`, `appsettings.json`, `appsettings.Development.json`, `Properties/launchSettings.json`, `.gitignore`
- Create: `test-sites/Website-V19/ReindexProbe/ReindexProbeState.cs`
- Create: `test-sites/Website-V19/ReindexProbe/ReindexProbeContentIndexer.cs`
- Create: `test-sites/Website-V19/ReindexProbe/ReindexProbeRebuildCompletedHandler.cs`
- Create: `test-sites/Website-V19/ReindexProbe/ReindexProbeApiController.cs`
- Create: `test-sites/Website-V19/ReindexProbe/ReindexProbeComposer.cs`
- Modify: `src/Umbraco.Community.Search.Examine.Reindex.slnx` (swap V18 → V19 entry)

**Interfaces:**
- Consumes: the Task 2 package (project reference).
- Produces, for Task 5 (all under `SectionAccessSettings` authorization, JSON camelCase):
  - `PUT /umbraco/reindex-probe/api/v1/value` with body `{ "value": string }` → `200`. Sets the value every document's `reindexProbe` field carries.
  - `GET /umbraco/reindex-probe/api/v1/rebuilds/{indexAlias}` → `200 { "completed": number }`: how many `IndexRebuildCompletedNotification`s this process has seen for that alias.
  - Index field: name `reindexProbe`, `IndexValue { Keywords = [value] }`, culture `null`, segment `null`, emitted for published and draft.

- [ ] **Step 1: Copy the site shell from Website-V18**

Copy `Program.cs` (unchanged), `.gitignore`, `appsettings.json`, `appsettings.Development.json` and `Properties/launchSettings.json` (port 44310, `ASPNETCORE_ENVIRONMENT=Development`). Strip any `Imaging.HMACSecretKey` block. Add `Umbraco:CMS:ModelsBuilder:ModelsMode` = `InMemoryAuto` to `appsettings.Development.json`. Do **not** copy `WebsiteComposer.cs`, `Views/` or `wwwroot/`.

- [ ] **Step 2: Write the csproj**

Same shape as `Website-V18.csproj` with: `net11.0`, `RootNamespace` `Website_V19`; packages `Umbraco.Cms` 19.0.0, `Umbraco.Cms.DevelopmentMode.Backoffice` 19.0.0, `Clean` 19.0.0-rc04, `Microsoft.ICU.ICU4C.Runtime` 72.1.0.3; **no** `Umbraco.Cms.Search.*` references; `ProjectReference` to the package project.

- [ ] **Step 3: Write the probe** (namespace `Website_V19.ReindexProbe`)

- `ReindexProbeState` (singleton): `string Value { get; set; }` (initial `"initial"`), `int GetCompletedRebuilds(string indexAlias)`, `void RecordCompletedRebuild(string indexAlias)`; thread-safe.
- `ReindexProbeContentIndexer : IContentIndexer`: `GetIndexFieldsAsync(IContentBase content, string?[] cultures, bool published, CancellationToken cancellationToken)` returns the single field from Interfaces.
- `ReindexProbeRebuildCompletedHandler : INotificationHandler<IndexRebuildCompletedNotification>` (`Umbraco.Cms.Core.Notifications`): records the notification's index alias.
- `ReindexProbeApiController`: attributes mirror `ReindexApiControllerBase` (`[ApiController]`, `[BackOfficeRoute("reindex-probe/api/v{version:apiVersion}")]`, `[Authorize(Policy = AuthorizationPolicies.SectionAccessSettings)]`, `[MapToApi("reindex-probe")]`, `[ApiVersion("1.0")]`, base `ManagementApiControllerBase`); two actions per Interfaces.
- `ReindexProbeComposer : IComposer`: singleton state, `AddTransient<IContentIndexer, ReindexProbeContentIndexer>()`, `AddNotificationHandler<IndexRebuildCompletedNotification, ReindexProbeRebuildCompletedHandler>()`, and `builder.AddBackOfficeOpenApiDocument("reindex-probe", d => d.WithTitle("Reindex probe (test only)").WithBackOfficeAuthentication())`.

- [ ] **Step 4: Swap the solution entry**

In the `.slnx`, replace `../test-sites/Website-V18/Website-V18.csproj` with `../test-sites/Website-V19/Website-V19.csproj`, keeping `<Build Solution="Release|*" Project="false" />`.

- [ ] **Step 5: Boot from a fresh database**

Build the client first (`cd src/code/Umbraco.Community.Search.Examine.Reindex.Client && npm ci && npm run build` — it still targets 18 here and only needs to produce `App_Plugins`), then `cd test-sites/Website-V19 && dotnet run`.
Expected: unattended install completes; `https://localhost:44310/umbraco` shows the login. If Clean fails to install or boot, apply the spec's fallback (remove `Clean`) and note it for Task 6. If the package's controllers 404, `dotnet clean` the site and rebuild.

- [ ] **Step 6: Check both OpenAPI documents**

Run: `curl -ks https://localhost:44310/umbraco/openapi/search-examine-reindex.json | grep -E '"operationId": *"(reindex|getReindexStatus)"'`
Expected: two matches. Then the same for `/umbraco/openapi/reindex-probe.json`, expecting the two probe operations. Also confirm the built-in rebuild path in `/umbraco/openapi/management.json` (expected `PUT /umbraco/management/api/v1/search/rebuild` with an `indexAlias` query parameter) and note the exact path for Task 5.

- [ ] **Step 7: Commit, including Clean's generated files**

Before staging, remove any `Imaging.HMACSecretKey` block Umbraco appended to `appsettings.json`. Commit the site, the Clean-generated `Views/**` and `wwwroot/**`, and the `.slnx`. The database, `umbraco/Data`, logs and media stay ignored.

```bash
git add test-sites/Website-V19 src/Umbraco.Community.Search.Examine.Reindex.slnx
git commit -m "Add the Umbraco 19 test site with a reindex probe"
```

---

### Task 4: Move the client to Umbraco 19

**Files:**
- Modify: `src/code/Umbraco.Community.Search.Examine.Reindex.Client/package.json` (+ `package-lock.json`)
- Modify: `src/detailboxes/manifests.ts`, `src/detailboxes/reindex-detail-box.element.ts`
- Modify: `public/umbraco-package.json`
- Regenerate: `src/api/**`

**Interfaces:**
- Consumes: the running Task 3 site (for `generate-api`).

- [ ] **Step 1: Update dependencies**

`@umbraco-cms/backoffice` → `^19.0.0`; remove `@umbraco-cms/search`. Run `npm install`. Expected: no ERESOLVE.

- [ ] **Step 2: Move imports**

`ManifestSearchIndexDetailBox` (type), `UMB_SEARCH_CONTEXT`, `UMB_SEARCH_WORKSPACE_CONTEXT` → `@umbraco-cms/backoffice/search-management`. Nothing else in the manifest changes (type, condition alias `Umb.Search.Condition.IndexProviderName`, `match: 'search-examine-provider'`).

- [ ] **Step 3: Bump `umbraco-package.json`**

`"version": "19.0.0"` and `entry-point.js?v=19.0.0`.

- [ ] **Step 4: Regenerate the API client (site running)**

Run: `npm run generate-api`
Expected: succeeds. Review `git diff src/api`; function names `reindex`/`getReindexStatus` unchanged. If `ReindexStatus.processedItems`/`totalItems` types changed, keep the `Number(...)` coercion in `ReindexRepository#map` correct for the new types.

- [ ] **Step 5: Build**

Run: `npm run build`
Expected: `tsc` and `vite build` clean.

- [ ] **Step 6: Commit**

```bash
git add src/code/Umbraco.Community.Search.Examine.Reindex.Client
git commit -m "Move the client to the Umbraco 19 backoffice"
```

---

### Task 5: Move the E2E suite to 19 and add the freshness spec

**Files:**
- Modify: `src/tests/Umbraco.Community.Search.Examine.Reindex.E2E/package.json` (+ lock)
- Create: `src/tests/Umbraco.Community.Search.Examine.Reindex.E2E/tests/support/reindex.ts`
- Modify: `tests/reindex-detail-box.spec.ts`
- Create: `tests/reindex-freshness.spec.ts`

**Interfaces:**
- Consumes: Task 3 probe endpoints and index field; built-in rebuild path confirmed in Task 3 Step 6; Examine `GET /umbraco/examine/api/v1/{indexAlias}/document/{documentKey}` → `{ key, documents: [{ fields: [{ name, type, values: string[] }] }] }`.
- Produces (`tests/support/reindex.ts`): `openReindexConfirmModal(page)`, `confirmModalButton(page, name)`, `readStatus(umbracoApi, baseURL, indexAlias)`, `waitForIdle(umbracoApi, baseURL, indexAlias)`, `workspacePath(indexAlias)` — moved from the existing spec, parameterized by alias.

- [ ] **Step 1: Bump the helpers**

`@umbraco-cms/acceptance-test-helpers` → `19.0.0`; `npm install`.

- [ ] **Step 2: Extract shared helpers and fix the toast text**

Move the helpers above into `tests/support/reindex.ts` (keep their explanatory comments). In `reindex-detail-box.spec.ts`, import them, and change the rebuild toast regex to `/has finished rebuilding/i` with its comment updated to the 19 text `"{0} has finished rebuilding."`.

- [ ] **Step 3: Write `reindex-freshness.spec.ts`**

One test, `reindex picks up fresh index values`, on `Umb_PublishedContent`, following the spec's flow. Local helpers: `setProbe(value)` (`umbracoApi.put`), `completedRebuilds(alias)` (`umbracoApi.get`), `indexedProbe(alias, key)` (Examine document endpoint → `values[0]` of field `reindexProbe`, or `undefined`). Every value read uses `expect.poll(..., { timeout: 60_000 })`. Use a per-run suffix `const run = Date.now().toString(36)`.

1. Create a doc type (`createDefaultDocumentTypeWithAllowAsRoot`) and a document (`createDefaultDocument`), publish it; names include `run`; `ensureNameNotExists` before, delete both in `afterEach`.
2. `setProbe('before-' + run)`; open the workspace, run the reindex through the detail box (default mode), `waitForIdle`. Poll published value → `before-…`.
3. `setProbe('after-' + run)`; record `completedRebuilds`; `PUT` the built-in rebuild; poll `completedRebuilds` → +1. Then assert (not poll) the published value is still `before-…` with message: `"Umbraco's built-in Rebuild now refreshes index values; this package may be obsolete."`
4. Reindex through the detail box (default mode); poll published value → `after-…`.
5. Draft index: `umbracoApi.post` the package's reindex endpoint for `Umb_Content` with `{ rebuildIndex: false }`, `waitForIdle` for `Umb_Content`, poll draft value → `after-…`.
6. `setProbe('rebuild-' + run)`; reindex with the rebuild toggle on; wait for `/has finished rebuilding/i`; poll published value → `rebuild-…`.

- [ ] **Step 4: Run the suite against the running site**

Run: `npm run test:e2e`
Expected: 1 setup + 5 specs pass. Confirm `WORKSPACE_PATH` resolved (spec 1 passes). If the freshness test fails, report which step; do not loosen assertions.

- [ ] **Step 5: Commit**

```bash
git add src/tests/Umbraco.Community.Search.Examine.Reindex.E2E
git commit -m "Move E2E to Umbraco 19 and add the reindex freshness spec"
```

---

### Task 6: Update CI and documentation

**Files:**
- Modify: `.github/workflows/pr-validation.yml`, `beta-release.yml`, `release.yml` (`dotnet-version` only)
- Modify: `README.md`, `src/assets/readme.md`, `CLAUDE.md`

- [ ] **Step 1: CI**

Every `dotnet-version: '10.x'` → `'11.x'`. Nothing else.

- [ ] **Step 2: Readmes**

Per the spec's Documentation section: Umbraco 19; no beta note; Search and Examine registered by Umbraco itself; 18.x on `v18/develop` next to the existing 17.x note.

- [ ] **Step 3: CLAUDE.md**

Per the spec's Documentation section, including: links to this spec and plan; `Website-V19` (and V18's off-solution, non-building status); unit test count 26; E2E count 1 auth setup + 5 specs; the probe plumbing and the freshness spec; Search-in-core facts and the `Umbraco.Cms.Core.Search.*` rule; the new toast text; .NET 11 SDK; any Clean fallback taken in Task 3. Remove gotchas about `@umbraco-cms/search` and its importmap.

- [ ] **Step 4: Full verification from clean**

Run, in order: client `npm ci && npm run build`; `cd src && dotnet build -c Release && dotnet test -c Release`.
Expected: 0 warnings; 26 tests pass. (E2E was run in Task 5.)

- [ ] **Step 5: Commit**

```bash
git add .github README.md src/assets/readme.md CLAUDE.md
git commit -m "Update CI and docs for the Umbraco 19 line"
```

## Completion

Ask Dave for the go-ahead, then push `feature/v19-version` and open a PR into `develop` (body ends with the Claude Code attribution line). Report: test counts, the `src/api` diff explanation, any Clean fallback, and whether `v18/develop` was pushed. Do not merge.
