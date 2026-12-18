const { chromium } = require('playwright');
const path = require('path');
const FILE = 'file://' + path.resolve(__dirname, 'index.html');

(async () => {
  const browser = await chromium.launch();

  const shots = [
    { name: 'home',    hash: '#/home',    w: 1440, h: 1000, theme: 'light', full: false },
    { name: 'home-mobile', hash: '#/home', w: 390, h: 844, theme: 'light', full: false },
    { name: 'prompts', hash: '#/prompts', w: 1440, h: 1100, theme: 'light', full: false },
    { name: 'detail',  hash: '#/prompt/3', w: 1440, h: 1100, theme: 'light', full: false },
    { name: 'modal',   hash: '#/prompts', w: 1440, h: 900, theme: 'light', full: false, modal: 1 },
    { name: 'workflow',hash: '#/workflow',w: 1440, h: 1000, theme: 'light', full: false },
    { name: 'tools',   hash: '#/tools',   w: 1440, h: 1100, theme: 'light', full: false },
    { name: 'notes',   hash: '#/notes',   w: 1440, h: 1000, theme: 'light', full: false },
    { name: 'about',   hash: '#/about',   w: 1440, h: 1000, theme: 'light', full: false },
    { name: 'home-dark', hash: '#/home',  w: 1440, h: 1000, theme: 'dark',  full: false },
    { name: 'prompts-dark', hash: '#/prompts', w: 1440, h: 1000, theme: 'dark', full: false },
  ];

  for (const s of shots) {
    const ctx = await browser.newContext({ viewport: { width: s.w, height: s.h } });
    const page = await ctx.newPage();
    await page.addInitScript(t => {
      localStorage.setItem('prepareme.v1', JSON.stringify({ theme: t, notes: [], favorites: [], lastCopy: null }));
    }, s.theme);
    await page.goto(FILE + s.hash, { waitUntil: 'load' });
    await page.waitForTimeout(1400);
    if (s.modal) {
      await page.locator('[data-preview-prompt="1"]').click();
      await page.waitForTimeout(700);
    }
    await page.screenshot({ path: `shots/${s.name}.png`, fullPage: s.full });
    await ctx.close();
    console.log('shot:', s.name);
  }

  // full-page home
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(FILE + '#/home', { waitUntil: 'load' });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'shots/home-full.png', fullPage: true });
  console.log('shot: home-full');
  await ctx.close();

  await browser.close();
})();
