// Synthetic signup through the running frontend. All API traffic goes to the transaction fixture.
const { chromium, expect } = require('../../career_copilot_frontend/node_modules/@playwright/test');
const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');

module.exports = async function journey(base) {
  const site = 'http://localhost:5173';
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce' });
    page.setDefaultTimeout(8000);
    const email = randomUUID() + '@example.invalid';
    const password = 'Test!7' + randomUUID();
    const verified = [];
    await page.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname.startsWith('/api/')) {
        const response = await route.fetch({ url: new URL(base).origin + url.pathname + url.search });
        if (request.method() === 'POST' && ['/api/auth/signup', '/api/auth/login'].includes(url.pathname)) {
          const body = request.postDataJSON();
          if (body.encryptedData && !body.password && !body.email) verified.push(response.status());
        }
        return route.fulfill({ response, headers: { ...response.headers(), 'access-control-allow-origin': site } });
      }
      return url.origin === site ? route.continue() : route.abort();
    });
    async function submit() {
      await page.locator('input[type=email]').fill(email);
      await page.locator('input[type=password]').fill(password);
      await page.locator('button[type=submit]').click();
      await expect(page).toHaveURL(/\/dashboard(?:\/profile)?$/);
    }
    await page.goto(site + '/signup');
    await page.locator('input[name=name]').fill('Journey Test');
    await submit();
    await expect(page.getByText('Start with your resume')).toBeVisible();
    await page.getByRole('link', { name: 'Upload resume' }).click();
    await expect(page.getByText('Drop your resume here')).toBeVisible();
    await page.goto(site + '/dashboard/roadmap');
    await expect(page.getByText('No roadmap yet')).toBeVisible();
    await page.getByRole('button', { name: 'Generate Roadmap', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Complete your profile first');
    await page.getByRole('link', { name: 'Go to Profile' }).click();
    await expect(page).toHaveURL(site + '/dashboard/profile');
    await page.locator('[name=careerGoal]').fill('Database developer');
    await page.getByRole('button', { name: 'Save Profile' }).click();
    await expect(page.getByText(/Profile saved successfully/)).toBeVisible();
    await page.getByRole('button', { name: 'Log out', exact: true }).click();
    await page.getByText('Yes, log me out').click();
    await expect(page).toHaveURL(/localhost:5173\/(?:login)?$/);
    assert.equal(await page.evaluate(() => localStorage.getItem('token')), null);
    await page.goto(site + '/login');
    await submit();
    assert.deepEqual(verified, [201, 200]);
    await page.goto(site + '/dashboard/profile');
    await expect(page.locator('[name=careerGoal]')).toHaveValue('Database developer');
    console.log('Encrypted signup, empty dashboard, resume, roadmap, profile, logout and login passed');
  } finally {
    await browser.close();
  }
};
