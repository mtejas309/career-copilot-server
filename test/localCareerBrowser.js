// Optional sibling frontend integration. Use only the rollback transaction and a temporary test session.
const { chromium, expect } = require('../../career_copilot_frontend/node_modules/@playwright/test');

module.exports = async function browserCheck(base, owner) {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce', timezoneId: 'UTC' });
    page.setDefaultTimeout(6000);
    await page.context().addCookies([{ name: 'cc_refresh', value: owner.refresh, domain: 'localhost', path: '/api/auth', httpOnly: true, sameSite: 'Lax' }]);
    await page.addInitScript(() => localStorage.setItem('cc-session', 'fixture'));
    const site = 'http://localhost:5173';
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.pathname.startsWith('/api/')) {
        const response = await route.fetch({ url: new URL(base).origin + url.pathname + url.search });
        return route.fulfill({ response, headers: { ...response.headers(), 'access-control-allow-origin': site } });
      }
      if (url.origin === site) return route.continue();
      return route.abort();
    });
    await page.goto(site + '/dashboard/jobs');
    await expect(page.getByLabel('Stage for Developer')).toHaveValue('Applied');
    await page.getByLabel('Stage for Developer').selectOption('Offer');
    await expect(page.getByLabel('Stage for Developer')).toHaveValue('Offer');
    await page.getByLabel('Target role').fill('Browser test');
    await page.getByLabel('Resume text').fill('Skills SQL');
    await page.getByLabel('Job description').fill('SQL and Python');
    await page.getByText('Compare and save').click();
    await expect(page.getByText(/Browser test .*Estimated 40/)).toBeVisible();
    await page.goto(site + '/dashboard/interview');
    await expect(page.getByText(/Mock interview - 82/)).toBeVisible();
    await page.goto(site + '/dashboard/daily-plan');
    if (await page.getByRole('option').count() > 1) await page.getByLabel('Study day').selectOption({ index: 1 });
    await expect(page.getByLabel('Completed session 1')).toBeChecked();
    console.log('Chrome to Express to PostgreSQL passed');
  } finally {
    await browser.close();
  }
};
