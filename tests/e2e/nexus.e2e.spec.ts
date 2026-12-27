import fs from 'node:fs';
import AdmZip from 'adm-zip';
import { expect, test, type Page } from '@playwright/test';

const VALID_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'utf8');
const VALID_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex',
);
const VALID_DOCX = (() => {
  const z = new AdmZip();
  z.addFile('[Content_Types].xml', Buffer.from('<Types/>', 'utf8'));
  z.addFile('word/document.xml', Buffer.from('<w:document/>', 'utf8'));
  return z.toBuffer();
})();

async function assertNoNvidiaBranding(page: Page): Promise<void> {
  const bodyText = await page.locator('body').innerText();
  expect(bodyText).not.toMatch(/nvidia/i);
}

test.describe('NEXUS Full End-to-End Workspace Suite', () => {
  test('exercises first-run setup, auth, responsive sidebar, all 7 views, previews, auto-save, search, and backup', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    // 1. First-run setup
    await expect(page.getByTestId('setup-password')).toBeVisible();
    await assertNoNvidiaBranding(page);

    await page.getByTestId('setup-display-name').fill('Dr. Elena Vance');
    await page.getByTestId('setup-password').fill('NexusVault#2026');
    await page.getByTestId('setup-confirm-password').fill('NexusVault#2026');
    await page.getByTestId('setup-submit').click();

    // Lands in Overview
    await expect(page.getByTestId('overview-view')).toBeVisible();
    await expect(page.getByText('Welcome back, Dr. Elena Vance')).toBeVisible();
    await expect(page.getByTestId('overview-live-time')).toBeVisible();
    await expect(page.getByTestId('overview-live-date')).toBeVisible();
    await expect(page.getByTestId('kpi-total-files')).toBeVisible();
    await expect(page.getByTestId('kpi-total-storage')).toBeVisible();
    await expect(page.getByTestId('kpi-total-notes')).toBeVisible();
    await expect(page.getByTestId('kpi-active-projects')).toBeVisible();

    // Verify dark theme + #00ff88 neon-green design tokens
    const themeTokens = await page.evaluate(() => {
      const html = document.documentElement;
      const styles = getComputedStyle(html);
      const bodyBg = getComputedStyle(document.body).backgroundColor;
      return {
        theme: html.getAttribute('data-theme'),
        accent: styles.getPropertyValue('--accent').trim().toLowerCase(),
        bodyBg,
      };
    });
    expect(themeTokens.theme).toBe('dark');
    expect(themeTokens.accent).toBe('#00ff88');
    expect(themeTokens.bodyBg).toBe('rgb(5, 7, 9)');
    await assertNoNvidiaBranding(page);

    // 2. Logout -> Login screen -> Unlock
    await page.getByTestId('logout-button').click();
    await expect(page.getByTestId('login-password')).toBeVisible();
    await page.getByTestId('login-password').fill('NexusVault#2026');
    await page.getByTestId('login-submit').click();
    await expect(page.getByTestId('overview-view')).toBeVisible();

    // 3. Collapsible/expandable left sidebar on desktop (1440x900) & responsive drawer on mobile (390x844)
    const sidebar = page.getByTestId('desktop-sidebar');
    const expandedBox = await sidebar.boundingBox();
    expect(expandedBox?.width).toBeGreaterThan(200);

    await page.getByTestId('sidebar-toggle').click();
    await expect(page.getByTestId('sidebar-toggle')).toHaveAttribute('aria-expanded', 'false');
    await expect
      .poll(async () => (await sidebar.boundingBox())?.width ?? 999)
      .toBeLessThan(100);

    await page.getByTestId('sidebar-toggle').click();
    await expect(page.getByTestId('sidebar-toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect
      .poll(async () => (await sidebar.boundingBox())?.width ?? 0)
      .toBeGreaterThan(200);

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(sidebar).toBeHidden();
    await page.getByTestId('mobile-menu-toggle').click();
    await expect(page.getByTestId('mobile-sidebar')).toBeVisible();
    await page.getByRole('button', { name: 'Close navigation menu' }).click();
    await expect(page.getByTestId('mobile-sidebar')).toBeHidden();

    await page.setViewportSize({ width: 1440, height: 900 });

    // 4. My Files: folder/subfolder, multi-file upload, search/filter/sort, previews, rename, delete
    await page.getByTestId('nav-files').click();
    await expect(page.getByTestId('files-view')).toBeVisible();

    // Create folder
    await page.getByTestId('folder-create-btn-files').click();
    await page.getByTestId('folder-name-input').fill('Assays 2026');
    await page.getByTestId('folder-create-submit').click();
    await expect(
      page.locator('[data-testid^="folder-item-"]', { hasText: 'Assays 2026' }),
    ).toBeVisible();

    // Create subfolder (since new folder becomes selected)
    await page.getByTestId('folder-create-btn-files').click();
    await page.getByTestId('folder-name-input').fill('Raw Spectra');
    await page.getByTestId('folder-create-submit').click();
    await expect(
      page.locator('[data-testid^="folder-item-"]', { hasText: 'Raw Spectra' }),
    ).toBeVisible();

    // Select parent folder 'Assays 2026' before uploading
    await page.locator('[data-testid^="folder-item-"]', { hasText: 'Assays 2026' }).click();

    await page.getByTestId('upload-input').setInputFiles([
      {
        name: 'sample-notes.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('Plain text assay readout line 1\nLine 2', 'utf8'),
      },
      {
        name: 'summary.md',
        mimeType: 'text/markdown',
        buffer: Buffer.from('# Assay Summary\n\nObserved **clean peak** separation.', 'utf8'),
      },
      {
        name: 'results.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from('Compound,IC50_nM\nNX-101,12.5\nNX-202,48.0', 'utf8'),
      },
      {
        name: 'spectrum.png',
        mimeType: 'image/png',
        buffer: VALID_PNG,
      },
      {
        name: 'protocol.pdf',
        mimeType: 'application/pdf',
        buffer: VALID_PDF,
      },
      {
        name: 'manuscript.docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        buffer: VALID_DOCX,
      },
    ]);

    await expect(page.getByText('sample-notes.txt')).toBeVisible();
    await expect(page.getByText('summary.md')).toBeVisible();
    await expect(page.getByText('results.csv')).toBeVisible();
    await expect(page.getByText('spectrum.png')).toBeVisible();
    await expect(page.getByText('protocol.pdf')).toBeVisible();
    await expect(page.getByText('manuscript.docx')).toBeVisible();

    // Search, type filter & sort
    await page.getByTestId('files-search').fill('results');
    await expect(page.getByText('results.csv')).toBeVisible();
    await expect(page.getByText('sample-notes.txt')).toBeHidden();
    await page.getByTestId('files-search').fill('');

    await page.getByTestId('files-ext-filter').selectOption('PDF');
    await expect(page.getByText('protocol.pdf')).toBeVisible();
    await expect(page.getByText('results.csv')).toBeHidden();
    await page.getByTestId('files-ext-filter').selectOption('All');

    await page.getByTestId('files-sort-field').selectOption('name');
    await page.getByTestId('files-sort-order').click();
    await expect(page.getByTestId('files-sort-order')).toContainText(/asc/i);
    await expect(page.getByRole('button', { name: 'sample-notes.txt', exact: true })).toBeVisible();

    // Inline previews
    await page.getByRole('button', { name: 'sample-notes.txt', exact: true }).click();
    await expect(page.getByTestId('file-preview-modal')).toBeVisible();
    await expect(page.getByTestId('preview-txt-content')).toContainText('Plain text assay readout');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('file-preview-modal')).toBeHidden();

    await page.getByRole('button', { name: 'summary.md', exact: true }).click();
    await expect(page.getByTestId('preview-md-content')).toContainText('Assay Summary');
    await expect(page.getByTestId('preview-md-content').locator('strong')).toHaveText('clean peak');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('file-preview-modal')).toBeHidden();

    await page.getByRole('button', { name: 'results.csv', exact: true }).click();
    await expect(page.getByTestId('preview-csv-table')).toContainText('IC50_nM');
    await expect(page.getByTestId('preview-csv-table')).toContainText('NX-101');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('file-preview-modal')).toBeHidden();

    await page.getByRole('button', { name: 'spectrum.png', exact: true }).click();
    await expect(page.getByTestId('preview-image')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('file-preview-modal')).toBeHidden();

    await page.getByRole('button', { name: 'protocol.pdf', exact: true }).click();
    await expect(page.getByTestId('preview-pdf-frame')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('file-preview-modal')).toBeHidden();

    await page.getByRole('button', { name: 'manuscript.docx', exact: true }).click();
    await expect(page.getByTestId('preview-metadata-card')).toBeVisible();
    await expect(page.getByTestId('preview-download-btn')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('file-preview-modal')).toBeHidden();

    // Rename & Delete
    await page.getByRole('button', { name: 'Rename sample-notes.txt' }).click();
    await page.getByTestId('rename-file-input').fill('renamed-notes.txt');
    await page.getByTestId('rename-file-submit').click();
    await expect(page.getByText('renamed-notes.txt')).toBeVisible();

    await page.getByRole('button', { name: 'Delete manuscript.docx' }).click();
    await page.getByTestId('confirm-dialog-submit').click();
    await expect(page.getByRole('button', { name: 'manuscript.docx', exact: true })).toBeHidden();

    // 5. My Notes: folder, create note, Markdown & tags, ~800ms auto-save persistence across reload, pin/unpin, tag filter
    await page.getByTestId('nav-notes').click();
    await expect(page.getByTestId('notes-view')).toBeVisible();

    await page.getByTestId('folder-create-btn-notes').click();
    await page.getByTestId('folder-name-input').fill('Lab Protocols');
    await page.getByTestId('folder-create-submit').click();
    await expect(
      page.locator('[data-testid^="folder-item-"]', { hasText: 'Lab Protocols' }),
    ).toBeVisible();

    await page.getByTestId('note-create-btn').click();
    await expect(page.getByTestId('note-title-input')).toBeVisible();

    await page.getByTestId('note-title-input').fill('Bioavailability Assay Protocol');
    await page.getByTestId('note-tags-input').fill('pharma, assay');
    await page
      .getByTestId('note-content-input')
      .fill('# Protocol Heading\n\nObserved **high stability** at 25C.');

    // Wait for ~800ms debounced auto-save to complete
    await expect(page.getByTestId('note-save-status')).toHaveText('Saving...');
    await expect(page.getByTestId('note-save-status')).toHaveText('Saved', { timeout: 6000 });

    // Verify Markdown preview rendering
    await expect(page.getByTestId('note-markdown-preview').locator('h1')).toHaveText(
      'Protocol Heading',
    );
    await expect(page.getByTestId('note-markdown-preview').locator('strong')).toHaveText(
      'high stability',
    );

    // Pin & unpin toggle
    await page.getByTestId('note-pin-btn').click();
    await expect(page.getByRole('button', { name: 'Unpin note' })).toBeVisible();
    await page.getByTestId('note-pin-btn').click();
    await expect(page.getByRole('button', { name: 'Pin note' })).toBeVisible();
    await page.getByTestId('note-pin-btn').click();
    await expect(page.getByRole('button', { name: 'Unpin note' })).toBeVisible();

    // Reload page and confirm auto-saved note persisted
    await page.reload();
    await expect(page.getByTestId('overview-view')).toBeVisible();
    await page.getByTestId('nav-notes').click();
    await expect(page.getByText('Bioavailability Assay Protocol').first()).toBeVisible();
    await expect(page.getByTestId('note-content-input')).toHaveValue(/high stability/);

    // Tag filter
    await page.getByLabel('Filter by tag').selectOption('pharma');
    await expect(page.getByText('Bioavailability Assay Protocol').first()).toBeVisible();

    // 6. Projects: create with deadline, workspace, tasks + progress bar, workspace notes
    await page.getByTestId('nav-projects').click();
    await expect(page.getByTestId('projects-view')).toBeVisible();

    await page.getByTestId('project-create-btn').click();
    await page.getByTestId('project-name-input').fill('Nanoparticle Screening');
    await page.getByTestId('project-desc-input').fill('High-throughput formulation screen');
    await page.getByTestId('project-status-select').selectOption('Active');
    await page.getByTestId('project-deadline-input').fill('2026-12-31');
    await page.getByTestId('project-save-submit').click();

    await expect(page.getByTestId('project-workspace')).toBeVisible();
    await expect(page.getByTestId('project-workspace')).toContainText('Nanoparticle Screening');

    await page.getByTestId('task-title-input').fill('Prepare lipid film');
    await page.getByTestId('task-add-btn').click();
    await expect(page.getByText('Prepare lipid film')).toBeVisible();

    await page.getByTestId('task-title-input').fill('Measure zeta potential');
    await page.getByTestId('task-add-btn').click();
    await expect(page.getByText('Measure zeta potential')).toBeVisible();

    await page.locator('[data-testid^="task-toggle-"]').first().click();
    await expect(page.getByTestId('project-progress-label')).toContainText('1/2 completed (50%)');

    await page.getByTestId('project-workspace-notes').fill('## Findings\nBatch A passed QC.');
    await page.getByTestId('project-notes-save-btn').click();
    await expect(page.getByTestId('project-workspace')).toContainText('Saved');

    // 7. Knowledge Centre: select category, create folder, upload, verify listing & preview
    await page.getByTestId('nav-knowledge').click();
    await expect(page.getByTestId('knowledge-view')).toBeVisible();

    await page.getByTestId('knowledge-cat-Pharmaceutical References').click();
    await page.getByTestId('folder-create-btn-knowledge').click();
    await page.getByTestId('folder-name-input').fill('ICH Guidelines');
    await page.getByTestId('folder-create-submit').click();
    await expect(
      page.locator('[data-testid^="folder-item-"]', { hasText: 'ICH Guidelines' }),
    ).toBeVisible();

    await page.getByTestId('upload-input').setInputFiles([
      {
        name: 'ich-q8.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('ICH Q8 Pharmaceutical Development Quality by Design', 'utf8'),
      },
    ]);
    await expect(page.getByRole('button', { name: 'ich-q8.txt', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'ich-q8.txt', exact: true }).click();
    await expect(page.getByTestId('preview-txt-content')).toContainText('Quality by Design');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('file-preview-modal')).toBeHidden();

    // 8. Recent Activity
    await page.getByTestId('nav-activity').click();
    await expect(page.getByTestId('activity-view')).toBeVisible();
    await expect(page.getByTestId('activity-view')).toContainText('FILE_UPLOAD');
    await expect(page.getByTestId('activity-view')).toContainText('PROJECT_CREATE');

    // 9. Global Search: search across entities, click result, verify direct navigation
    await page.getByTestId('global-search-input').fill('Nanoparticle');
    await expect(page.getByTestId('global-search-results')).toBeVisible();
    await page.locator('[data-testid^="search-hit-projects-"]').first().click();
    await expect(page.getByTestId('projects-view')).toBeVisible();
    await expect(page.getByTestId('project-workspace')).toContainText('Nanoparticle Screening');

    // 10. Settings: profile update, storage stats, backup export download, manual instructions, theme switch
    await page.getByTestId('nav-settings').click();
    await expect(page.getByTestId('settings-view')).toBeVisible();

    await page.getByTestId('settings-display-name').fill('Dr. Elena Vance PhD');
    await page.getByTestId('settings-save-profile').click();
    await expect(page.getByText('Local Storage Summary')).toBeVisible();
    await expect(page.getByText('Manual Backup & Restore')).toBeVisible();
    await expect(page.getByText('data/nexus.db')).toBeVisible();

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('backup-export-btn').click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^nexus-backup-.*\.zip$/);
    const dlPath = await download.path();
    expect(dlPath).toBeTruthy();
    if (dlPath) {
      const header = fs.readFileSync(dlPath).subarray(0, 4);
      expect(header.equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))).toBe(true);
    }

    // Theme switch to light & back to dark
    await page.getByTestId('theme-option-light').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.getByTestId('theme-option-dark').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    await assertNoNvidiaBranding(page);
    expect(consoleErrors, `Console errors detected: ${consoleErrors.join(' | ')}`).toEqual([]);
    expect(pageErrors, `Uncaught page errors detected: ${pageErrors.join(' | ')}`).toEqual([]);
  });
});
