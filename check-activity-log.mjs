import { chromium } from 'playwright';

const browser = await chromium.launch({ executablePath: '/home/paponobm/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome' });
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
page.on('pageerror', (err) => console.log('PAGEERROR:', err.message));
page.on('console', (msg) => { if (msg.type() === 'error') console.log('[console.error]', msg.text()); });

await page.goto('http://localhost:3001/login', { waitUntil: 'networkidle' }).catch(() => {});
if (await page.locator('input[type="email"]').count()) {
  await page.fill('input[type="email"]', 'a@gmail.com');
  await page.fill('input[type="password"]', 'password123');
  await page.locator('button[type="submit"]').click();
  await page.waitForTimeout(1500);
}

await page.goto('http://localhost:3001/products', { waitUntil: 'networkidle' });
await page.waitForTimeout(800);

// switch channel via the bottom-left selector
await page.locator('button:has-text("All Stores")').first().click();
await page.waitForTimeout(300);
await page.locator('text=Relief Care').first().click();
await page.waitForTimeout(1000);

// check first row's action buttons
const editCount = await page.locator('button[title="Edit"]').count();
const deleteCount = await page.locator('button[title="Delete"]').count();
const historyCount = await page.locator('button[title="Activity Log"]').count();
console.log({ editCount, deleteCount, historyCount });

// click first activity log button
await page.locator('button[title="Activity Log"]').first().click();
await page.waitForTimeout(1200);
const modalText = await page.locator('text=Activity Log —').first().textContent().catch(() => null);
console.log('modal title:', modalText);
const bodyText = await page.locator('.fixed, [role="dialog"]').last().textContent().catch(() => '');
console.log('modal body snippet:', bodyText?.slice(0, 500));

await page.screenshot({ path: '/tmp/activity-log-check.png' });
await browser.close();
