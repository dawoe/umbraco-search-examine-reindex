import { expect } from '@playwright/test';
import { test } from '@umbraco-cms/acceptance-test-helpers';
import {
  confirmModalButton,
  confirmModalHeadline,
  openReindexConfirmModal,
  openWorkspace,
  readStatus,
  waitForIdle,
} from './support/reindex';

const INDEX_ALIAS = 'Umb_PublishedContent';

test.describe('Reindex detail box', () => {
  test.beforeEach(async ({ umbracoUi, umbracoApi, baseURL }) => {
    await waitForIdle(umbracoApi, baseURL!, INDEX_ALIAS);
    await umbracoUi.goToBackOffice();
    await openWorkspace(umbracoUi.page, INDEX_ALIAS);
  });

  test('shows the box on an Examine index', async ({ umbracoUi }) => {
    const box = umbracoUi.page.locator('search-examine-reindex-detail-box');
    await expect(box.getByText('Reindex', { exact: true }).first()).toBeVisible();
    await expect(umbracoUi.page.getByTestId('search-examine-reindex:button-reindex')).toBeEnabled();
    await expect(umbracoUi.page.getByTestId('search-examine-reindex:toggle-rebuild')).toBeVisible();
  });

  test('cancelling the confirm modal does not start a reindex', async ({ umbracoUi, umbracoApi, baseURL }) => {
    await openReindexConfirmModal(umbracoUi.page);
    await expect(confirmModalHeadline(umbracoUi.page)).toBeVisible();
    await confirmModalButton(umbracoUi.page, 'Cancel').click();

    await expect(confirmModalHeadline(umbracoUi.page)).toBeHidden();
    expect((await readStatus(umbracoApi, baseURL!, INDEX_ALIAS)).state).toBe('Idle');
  });

  test('reindex runs and completes', async ({ umbracoUi, umbracoApi, baseURL }) => {
    await openReindexConfirmModal(umbracoUi.page);
    await confirmModalButton(umbracoUi.page, 'Reindex').click();

    // The (localized, alias-interpolated) message text is duplicated into a visually-hidden
    // `#sr-live` region for screen readers, so `.first()` disambiguates.
    await expect(umbracoUi.page.getByText(/has started\. You can continue working/i).first()).toBeVisible();
    await expect(umbracoUi.page.getByText('Reindex started', { exact: true })).toBeVisible();
    await waitForIdle(umbracoApi, baseURL!, INDEX_ALIAS);
    await expect(umbracoUi.page.getByText(/has been queued for reindexing/i).first()).toBeVisible({
      timeout: 15_000,
    });
    await expect(umbracoUi.page.getByText('Reindex completed', { exact: true })).toBeVisible();
    expect((await readStatus(umbracoApi, baseURL!, INDEX_ALIAS)).rebuildIndex).toBe(false);
  });

  test('reindex with rebuild triggers the search index rebuild', async ({ umbracoUi, umbracoApi, baseURL }) => {
    await umbracoUi.page.getByTestId('search-examine-reindex:toggle-rebuild').click();
    await openReindexConfirmModal(umbracoUi.page);
    await confirmModalButton(umbracoUi.page, 'Reindex').click();

    await expect(umbracoUi.page.getByText(/has started\. You can continue working/i).first()).toBeVisible();
    await waitForIdle(umbracoApi, baseURL!, INDEX_ALIAS);
    expect((await readStatus(umbracoApi, baseURL!, INDEX_ALIAS)).rebuildIndex).toBe(true);
    // Umbraco's own "rebuild completed" toast; on Umbraco 19 its message is "{0} has finished rebuilding."
    await expect(umbracoUi.page.getByText(/has finished rebuilding/i).first()).toBeVisible({ timeout: 60_000 });
  });
});
