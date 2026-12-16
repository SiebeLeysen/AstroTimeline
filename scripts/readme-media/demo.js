const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark', recordVideo: { dir: require('path').join(__dirname, 'vid'), size: { width: 1280, height: 800 } } });
  await ctx.addInitScript({ path: require('path').join(__dirname, 'mock.js') });
  const p = await ctx.newPage(); await p.clock.setFixedTime(new Date('2026-12-16T19:30:00Z'));
  const nav = (t) => p.locator('aside, nav').first().getByText(t, { exact: true }).click();
  await p.goto('http://localhost:5173/'); await p.waitForTimeout(2500); await nav('Dark'); await p.waitForTimeout(1500);
  for (const z of ['Years', 'Months', 'Nights']) { await p.getByRole('button', { name: z }).click(); await p.waitForTimeout(1800); }
  await p.getByRole('button', { name: 'Months' }).click(); await p.waitForTimeout(1000);
  await nav('Planner'); await p.waitForTimeout(2500); await p.mouse.wheel(0, 500); await p.waitForTimeout(1500);
  await nav('Library'); await p.waitForTimeout(2000);
  await p.getByRole('button', { name: 'Sessions', exact: true }).first().click().catch(()=>{}); await p.waitForTimeout(2200);
  await p.getByRole('button', { name: 'Targets', exact: true }).first().click().catch(()=>{}); await p.waitForTimeout(2200);
  await nav('Light'); await nav('Timeline'); await p.waitForTimeout(2500);
  await ctx.close(); await b.close();
})();
