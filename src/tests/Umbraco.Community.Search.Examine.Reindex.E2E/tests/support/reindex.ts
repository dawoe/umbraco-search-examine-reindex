import { expect, type Page } from '@playwright/test';
import type { ApiHelpers } from '@umbraco-cms/acceptance-test-helpers';

export const workspacePath = (indexAlias: string) =>
  `/umbraco/section/settings/workspace/search-index/edit/${indexAlias}`;

const reindexPath = (indexAlias: string) => `/umbraco/search-examine-reindex/api/v1/index/${indexAlias}/reindex`;

// The confirm modal (Umbraco's own `umbConfirmModal`) is a custom element whose content is
// projected into a native <dialog> through several layers of shadow-DOM slots. Locators chained
// off `page.getByRole('dialog')` (e.g. `dialog.getByText(...)`, `dialog.getByRole('button', ...)`)
// never resolve against that slotted content and hang until timeout, even though the same content
// shows up fine in an aria snapshot. Querying the page directly for the confirm/cancel buttons
// (disambiguated from our own "Reindex" button by the absence of a `data-mark` attribute) avoids
// that dead end entirely.
export const confirmModalHeadline = (page: Page) => page.getByRole('heading', { name: 'Reindex Search Index' });
export const confirmModalButton = (page: Page, name: 'Reindex' | 'Cancel') =>
  page.locator(`uui-button[label="${name}" i]:not([data-mark])`);

// Immediately after the workspace loads, the very first click on the Reindex button is
// occasionally swallowed (the backoffice's web components are still upgrading/hydrating), so the
// confirm modal does not open. A second click always works. Retry once, bounded by a short
// explicit wait for the modal headline rather than a fixed sleep, to keep the tests deterministic.
export async function openReindexConfirmModal(page: Page) {
  const reindexButton = page.getByTestId('search-examine-reindex:button-reindex');
  const headline = confirmModalHeadline(page);

  await reindexButton.click();
  try {
    await headline.waitFor({ state: 'visible', timeout: 5_000 });
  } catch {
    await reindexButton.click();
    await headline.waitFor({ state: 'visible', timeout: 15_000 });
  }
}

export interface StatusBody {
  state: 'Idle' | 'Running' | 'Failed';
  rebuildIndex: boolean;
  startedAt: string | null;
}

// The plain Playwright `request` fixture is not authenticated against the backoffice API, so the
// status endpoint returns 401. `umbracoApi` (from the testhelpers fixture) is, so we use that for
// authenticated API calls instead.
export async function readStatus(umbracoApi: ApiHelpers, baseURL: string, indexAlias: string): Promise<StatusBody> {
  const response = await umbracoApi.get(baseURL + reindexPath(indexAlias) + '/status');
  expect(response.ok()).toBeTruthy();
  return (await response.json()) as StatusBody;
}

export async function waitForIdle(umbracoApi: ApiHelpers, baseURL: string, indexAlias: string) {
  await expect
    .poll(async () => (await readStatus(umbracoApi, baseURL, indexAlias)).state, { timeout: 60_000, intervals: [1000] })
    .toBe('Idle');
}

// Waits until a reindex newer than the one that started at `previousStartedAt` has finished. The
// status keeps its `startedAt` after a run ends, so this cannot mistake an earlier run (or a toast
// that one left on screen) for the run the caller just started.
export async function waitForNewRunIdle(
  umbracoApi: ApiHelpers,
  baseURL: string,
  indexAlias: string,
  previousStartedAt: string | null,
) {
  await expect
    .poll(
      async () => {
        const status = await readStatus(umbracoApi, baseURL, indexAlias);
        return status.startedAt !== previousStartedAt ? status.state : 'NotStarted';
      },
      { timeout: 60_000, intervals: [1000] },
    )
    .toBe('Idle');
}

// Starts a reindex through the API rather than the detail box, for indexes the spec does not open.
export async function startReindex(umbracoApi: ApiHelpers, baseURL: string, indexAlias: string, rebuildIndex: boolean) {
  const response = await umbracoApi.post(baseURL + reindexPath(indexAlias), { rebuildIndex });
  expect(response.ok()).toBeTruthy();
}

// Opens the index workspace and waits for the detail box to render.
export async function openWorkspace(page: Page, indexAlias: string) {
  await page.goto(workspacePath(indexAlias));
  await page.locator('search-examine-reindex-detail-box').waitFor({ timeout: 30_000 });
}
