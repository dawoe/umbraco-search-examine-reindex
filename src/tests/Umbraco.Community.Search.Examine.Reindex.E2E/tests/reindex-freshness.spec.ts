import { expect } from '@playwright/test';
import { type ApiHelpers, test } from '@umbraco-cms/acceptance-test-helpers';
import {
  confirmModalButton,
  openReindexConfirmModal,
  openWorkspace,
  readStatus,
  startReindex,
  waitForIdle,
  waitForNewRunIdle,
} from './support/reindex';

// Proves that a reindex picks up fresh index values, which Umbraco Search's built-in Rebuild does
// not (it repopulates from its database cache of index values). The Website-V19 test site carries a
// test-only "reindex probe": a content indexer that writes the current probe value into a
// `reindexProbe` field of every document and counts how often it is called per document, plus an
// API to change that value and to read the counts of indexer calls and completed built-in rebuilds.
// See test-sites/Website-V19/ReindexProbe.

const PUBLISHED_ALIAS = 'Umb_PublishedContent';
const DRAFT_ALIAS = 'Umb_Content';
const PROBE_FIELD = 'reindexProbe';
const VALUE_TIMEOUT = 60_000;

interface ExamineDocumentBody {
  documents: { fields: { name: string; values: string[] }[] }[];
}

async function setProbe(umbracoApi: ApiHelpers, baseURL: string, value: string) {
  const response = await umbracoApi.put(baseURL + '/umbraco/reindex-probe/api/v1/value', { value });
  expect(response.ok()).toBeTruthy();
}

async function completedRebuilds(umbracoApi: ApiHelpers, baseURL: string, indexAlias: string): Promise<number> {
  const response = await umbracoApi.get(baseURL + `/umbraco/reindex-probe/api/v1/rebuilds/${indexAlias}`);
  expect(response.ok()).toBeTruthy();
  return ((await response.json()) as { completed: number }).completed;
}

// How often the probe indexer has collected index values for the document. A value served from
// Umbraco Search's cache of index values never reaches the indexer, so this does not move.
async function indexerCalls(umbracoApi: ApiHelpers, baseURL: string, documentKey: string): Promise<number> {
  const response = await umbracoApi.get(baseURL + `/umbraco/reindex-probe/api/v1/indexer-calls/${documentKey}`);
  expect(response.ok()).toBeTruthy();
  return ((await response.json()) as { calls: number }).calls;
}

// Reads the probe field straight from the Examine index, through the Examine provider's own
// backoffice endpoint. Undefined while the document is not (yet) in the index.
async function indexedProbe(umbracoApi: ApiHelpers, baseURL: string, indexAlias: string, documentKey: string) {
  const response = await umbracoApi.get(baseURL + `/umbraco/examine/api/v1/${indexAlias}/document/${documentKey}`);
  if (!response.ok()) {
    return undefined;
  }

  const body = (await response.json()) as ExamineDocumentBody;
  return body.documents.flatMap((document) => document.fields).find((field) => field.name === PROBE_FIELD)
    ?.values[0];
}

test.describe('Reindex freshness', () => {
  const run = Date.now().toString(36);
  const documentTypeName = `Reindex probe type ${run}`;
  const documentName = `Reindex probe ${run}`;
  let documentKey: string;

  test.beforeEach(async ({ umbracoApi, baseURL }) => {
    await waitForIdle(umbracoApi, baseURL!, PUBLISHED_ALIAS);
    await waitForIdle(umbracoApi, baseURL!, DRAFT_ALIAS);
    await umbracoApi.document.ensureNameNotExists(documentName);
    await umbracoApi.documentType.ensureNameNotExists(documentTypeName);
    const documentTypeId = await umbracoApi.documentType.createDefaultDocumentTypeWithAllowAsRoot(documentTypeName);
    documentKey = await umbracoApi.document.createDefaultDocument(documentName, documentTypeId);
    await umbracoApi.document.publish(documentKey);
  });

  test.afterEach(async ({ umbracoApi }) => {
    await umbracoApi.document.ensureNameNotExists(documentName);
    await umbracoApi.documentType.ensureNameNotExists(documentTypeName);
  });

  test('reindex picks up fresh index values', async ({ umbracoUi, umbracoApi, baseURL }) => {
    test.setTimeout(300_000);
    const published = () => indexedProbe(umbracoApi, baseURL!, PUBLISHED_ALIAS, documentKey);
    const draft = () => indexedProbe(umbracoApi, baseURL!, DRAFT_ALIAS, documentKey);

    const reindexThroughDetailBox = async () => {
      const { startedAt } = await readStatus(umbracoApi, baseURL!, PUBLISHED_ALIAS);
      await openReindexConfirmModal(umbracoUi.page);
      await confirmModalButton(umbracoUi.page, 'Reindex').click();
      await waitForNewRunIdle(umbracoApi, baseURL!, PUBLISHED_ALIAS, startedAt);
    };

    await umbracoUi.goToBackOffice();
    await openWorkspace(umbracoUi.page, PUBLISHED_ALIAS);

    // 1. A reindex writes the current probe value (and seeds the cache with it).
    const before = `before-${run}`;
    await setProbe(umbracoApi, baseURL!, before);
    await reindexThroughDetailBox();
    await expect.poll(published, { timeout: VALUE_TIMEOUT }).toBe(before);

    // 2. Canary for the package's premise: the built-in Rebuild repopulates from the cache, so it
    //    never asks the indexers for values. This counts indexer calls rather than reading the
    //    index: IndexRebuildCompletedNotification fires before Examine commits asynchronously, so a
    //    read at that moment can see an empty or not-yet-reset index. Data collection, by contrast,
    //    is finished by then.
    const after = `after-${run}`;
    await setProbe(umbracoApi, baseURL!, after);
    const callsBeforeRebuild = await indexerCalls(umbracoApi, baseURL!, documentKey);
    const rebuildsBefore = await completedRebuilds(umbracoApi, baseURL!, PUBLISHED_ALIAS);
    const rebuild = await umbracoApi.put(
      baseURL + `/umbraco/management/api/v1/search/rebuild?indexAlias=${PUBLISHED_ALIAS}`,
    );
    expect(rebuild.ok()).toBeTruthy();
    await expect
      .poll(() => completedRebuilds(umbracoApi, baseURL!, PUBLISHED_ALIAS), { timeout: VALUE_TIMEOUT })
      .toBeGreaterThan(rebuildsBefore);
    expect(
      await indexerCalls(umbracoApi, baseURL!, documentKey),
      "Umbraco's built-in Rebuild now refreshes index values; this package may be obsolete.",
    ).toBe(callsBeforeRebuild);
    await expect.poll(published, { timeout: VALUE_TIMEOUT }).toBe(before);

    // 3. A reindex picks up the new value, by asking the indexers again.
    await reindexThroughDetailBox();
    await expect.poll(published, { timeout: VALUE_TIMEOUT }).toBe(after);
    expect(await indexerCalls(umbracoApi, baseURL!, documentKey)).toBeGreaterThan(callsBeforeRebuild);

    // 4. So does a reindex of the draft index.
    await startReindex(umbracoApi, baseURL!, DRAFT_ALIAS, false);
    await waitForIdle(umbracoApi, baseURL!, DRAFT_ALIAS);
    await expect.poll(draft, { timeout: VALUE_TIMEOUT }).toBe(after);

    // 5. Reindex with rebuild picks up the new value too. The rebuild is confirmed through the
    //    completed-rebuilds counter rather than the "has finished rebuilding" toast, which step 2's
    //    built-in rebuild may also have left on screen.
    const rebuilt = `rebuild-${run}`;
    await setProbe(umbracoApi, baseURL!, rebuilt);
    const rebuildsBeforeReindex = await completedRebuilds(umbracoApi, baseURL!, PUBLISHED_ALIAS);
    await umbracoUi.page.getByTestId('search-examine-reindex:toggle-rebuild').click();
    await reindexThroughDetailBox();
    await expect
      .poll(() => completedRebuilds(umbracoApi, baseURL!, PUBLISHED_ALIAS), { timeout: VALUE_TIMEOUT })
      .toBeGreaterThan(rebuildsBeforeReindex);
    await expect.poll(published, { timeout: VALUE_TIMEOUT }).toBe(rebuilt);
  });
});
