const { chromium } = require('playwright');
const path = require('path');

const FILE = 'file://' + path.resolve(__dirname, 'index.html');
const errors = [];
const results = [];

function check(name, cond, extra = '') {
  results.push({ name, pass: !!cond, extra });
  if (!cond) errors.push(name + ' ' + extra);
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();

  const consoleErrors = [];
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', e => consoleErrors.push('PAGEERROR: ' + e.message));

  await page.goto(FILE, { waitUntil: 'load' });
  await page.waitForTimeout(1200);

  // --- 1. Home renders ---
  check('home renders hero', await page.locator('h1').first().isVisible());
  check('hero title mentions AI study', (await page.locator('h1').first().innerText()).toLowerCase().includes('study partner'));
  check('stats rendered', (await page.locator('[data-count]').count()) >= 4);
  check('feature cards = 6', (await page.locator('main article.group').count()) >= 6);

  // --- 2. Navigation / routing ---
  await page.click('a[data-nav="prompts"]');
  await page.waitForTimeout(600);
  check('route = prompts', await page.evaluate(() => location.hash) === '#/prompts');
  check('prompts heading', (await page.locator('h1').first().innerText()).includes('prompt library'));
  check('5 prompt cards', (await page.locator('[data-prompt-card]').count()) === 5);
  check('active nav indicator', await page.locator('[data-nav="prompts"][aria-current="page"]').count() === 1);

  // --- 3. Search filter ---
  await page.fill('#promptSearch', 'diagram');
  await page.waitForTimeout(400);
  const visible = await page.locator('[data-prompt-card]:visible').count();
  check('search filters to 1', visible === 1, `got ${visible}`);
  await page.fill('#promptSearch', '');
  await page.waitForTimeout(300);
  check('search reset shows 5', await page.locator('[data-prompt-card]:visible').count() === 5);

  // --- 4. Filter chips ---
  await page.click('[data-filter="research"]');
  await page.waitForTimeout(400);
  const researchVisible = await page.locator('[data-prompt-card]:visible').count();
  check('research filter -> 1 card', researchVisible === 1, `got ${researchVisible}`);
  await page.click('[data-filter="roadmap"]');
  await page.waitForTimeout(400);
  check('roadmap filter -> 1 card', await page.locator('[data-prompt-card]:visible').count() === 1);
  await page.click('[data-filter="active recall"]');
  await page.waitForTimeout(400);
  check('active recall filter -> 1 card', await page.locator('[data-prompt-card]:visible').count() === 1);
  await page.click('[data-filter=""]');
  await page.waitForTimeout(300);
  check('all filter -> 5 cards', await page.locator('[data-prompt-card]:visible').count() === 5);

  // search + chip interaction
  await page.click('[data-filter="research"]');
  await page.waitForTimeout(300);
  await page.fill('#promptSearch', 'roadmap');
  await page.waitForTimeout(400);
  check('search overrides chip', await page.locator('[data-prompt-card]:visible').count() === 1);
  await page.fill('#promptSearch', '');
  await page.waitForTimeout(300);
  check('cleared search restores chip result', await page.locator('[data-prompt-card]:visible').count() === 1);
  await page.click('[data-filter=""]');
  await page.waitForTimeout(300);

  // --- 5. Prompt detail ---
  await page.click('a[href="#/prompt/1"]');
  await page.waitForTimeout(600);
  check('detail route', await page.evaluate(() => location.hash) === '#/prompt/1');
  check('detail title', (await page.locator('h1').first().innerText()).includes('Understand any topic'));
  check('breakdown sections', (await page.locator('main section').count()) >= 6);
  check('placeholders highlighted', (await page.locator('main strong:has-text("[TOPIC]")').count()) > 0);
  check('placeholder chips in sidebar', (await page.locator('aside code').count()) > 0);

  // --- 6. Modal preview ---
  await page.click('[data-preview-prompt="1"]');
  await page.waitForTimeout(600);
  check('modal visible', await page.locator('#promptModal').isVisible());
  const modalText = await page.locator('#promptModalBody').innerText();
  check('modal has ROLE section', modalText.includes('## ROLE'));
  check('modal has SOURCE POLICY', modalText.includes('SOURCE POLICY'));
  check('modal has APPROACH bullets', modalText.includes('Explain the topic in simple language first'));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  check('Escape closes modal', await page.locator('#promptModal').isHidden());

  // --- 7. Copy ---
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.click('[data-copy-prompt="1"]');
  await page.waitForTimeout(500);
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  check('clipboard has prompt', clip.includes('Act as an experienced university lecturer'), clip.slice(0,40));
  check('toast appeared', (await page.locator('#toastRoot .toast').count()) > 0);

  // --- 8. Prompt 3 structure (nested context object) ---
  await page.goto(FILE + '#/prompt/3'); await page.waitForTimeout(700);
  const t3 = await page.locator('main').innerText();
  check('p3 dept field', /academic department/i.test(t3));
  check('p3 categories', t3.includes('Foundational papers'));
  check('p3 DOI policy', t3.includes('Never invent papers'));

  // --- 9. Workflow ---
  await page.goto(FILE + '#/workflow'); await page.waitForTimeout(600);
  check('workflow steps', (await page.locator('main').innerText()).includes('Pick your prompt'));

  // --- 10. Tools ---
  await page.goto(FILE + '#/tools'); await page.waitForTimeout(600);
  check('4 tool cards', (await page.locator('[data-tool-card]').count()) === 4);
  await page.click('[data-tool-chip="search"]');
  await page.waitForTimeout(400);
  check('tool filter -> 1', await page.locator('[data-tool-card]:visible').count() === 1);
  await page.click('[data-tool-chip="all"]');
  await page.waitForTimeout(300);

  // --- 11. Notes: validation + persistence ---
  await page.goto(FILE + '#/notes'); await page.waitForTimeout(700);
  check('notes form present', await page.locator('#noteForm').isVisible());
  await page.click('#noteForm button[type="submit"]');
  await page.waitForTimeout(400);
  check('validation error shown', await page.locator('#titleError').isVisible() && await page.locator('#bodyError').isVisible());
  check('error toast', (await page.locator('#toastRoot .toast').count()) > 0);

  await page.fill('#noteTitle', 'TCP vs UDP');
  await page.fill('#noteBody', 'TCP is reliable and ordered, UDP is fast and connectionless.');
  await page.fill('#noteLabel', 'Concept');
  await page.fill('#noteTopic', 'Computer Networks');
  await page.click('#noteForm button[type="submit"]');
  await page.waitForTimeout(600);
  check('note added', await page.locator('#notesList article').count() === 1);
  check('notes count updated', (await page.locator('#notesCount').innerText()) === '1');

  // reload -> persisted
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(1000);
  await page.goto(FILE + '#/notes'); await page.waitForTimeout(700);
  check('note persisted after reload', await page.locator('#notesList article').count() === 1);
  check('note title persisted', (await page.locator('#notesList h3').first().innerText()) === 'TCP vs UDP');

  // delete
  await page.locator('[data-delete-note]').first().click();
  await page.waitForTimeout(500);
  check('note deleted', await page.locator('#notesList article').count() === 0);
  check('empty state visible', await page.locator('#notesEmpty').isVisible());

  // --- 12. About + FAQ accordion ---
  await page.goto(FILE + '#/about'); await page.waitForTimeout(600);
  const faqBtn = page.locator('[data-faq]').first();
  await faqBtn.click();
  await page.waitForTimeout(500);
  check('faq expands', await faqBtn.getAttribute('aria-expanded') === 'true');

  // --- 13. Theme toggle + persistence ---
  await page.click('#themeToggle');
  await page.waitForTimeout(500);
  check('dark mode on', await page.evaluate(() => document.documentElement.classList.contains('dark')));
  const themeStored = await page.evaluate(() => JSON.parse(localStorage.getItem('prepareme.v1')).theme);
  check('theme persisted', themeStored === 'dark', themeStored);
  await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(900);
  check('dark mode persisted after reload', await page.evaluate(() => document.documentElement.classList.contains('dark')));
  await page.click('#themeToggle'); await page.waitForTimeout(400);

  // --- 14. Favorites ---
  await page.goto(FILE + '#/prompts'); await page.waitForTimeout(600);
  await page.locator('[data-fav="2"]').click();
  await page.waitForTimeout(400);
  const favs = await page.evaluate(() => JSON.parse(localStorage.getItem('prepareme.v1')).favorites);
  check('favorite saved', favs.includes(2), JSON.stringify(favs));

  // --- 15. Mobile drawer ---
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  check('desktop nav hidden on mobile', !(await page.locator('nav[aria-label="Primary"]').isVisible()));
  await page.click('#menuBtn');
  await page.waitForTimeout(600);
  check('mobile drawer open', await page.locator('#mobileMenu').isVisible());
  check('mobile nav items', (await page.locator('[data-mnav]').count()) === 6);
  await page.click('[data-mnav="workflow"]');
  await page.waitForTimeout(900);
  check('drawer nav works', await page.evaluate(() => location.hash) === '#/workflow');
  check('drawer closed after nav', !(await page.locator('#mobileMenu').isVisible()));
  check('drawer aria-expanded false', await page.locator('#menuBtn').getAttribute('aria-expanded') === 'false');
  check('body scroll restored', await page.evaluate(() => document.body.style.overflow) === '');

  // --- 16. Mobile modal ---
  await page.goto(FILE + '#/prompts'); await page.waitForTimeout(600);
  await page.locator('[data-preview-prompt="5"]').click();
  await page.waitForTimeout(600);
  check('modal works on mobile', await page.locator('#promptModal').isVisible());
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);

  // --- 17. No horizontal overflow on mobile ---
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check('no h-overflow on mobile', overflow <= 1, `overflow=${overflow}`);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(400);
  const ovDesk = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check('no h-overflow on desktop', ovDesk <= 1, `overflow=${ovDesk}`);

  // --- 18. Accessibility basics ---
  await page.goto(FILE + '#/home'); await page.waitForTimeout(600);
  check('main landmark', await page.locator('main#main').count() === 1);
  check('header landmark', await page.locator('header').count() >= 1);
  check('footer landmark', await page.locator('footer').count() === 1);
  check('skip link', await page.locator('.skip-link').count() === 1);
  check('h1 unique', (await page.locator('h1').count()) === 1);
  check('all img have alt', await page.evaluate(() => Array.from(document.images).every(i => i.hasAttribute('alt'))));
  check('buttons have accessible names', await page.evaluate(() => Array.from(document.querySelectorAll('button')).every(b => (b.innerText||'').trim() || b.getAttribute('aria-label') || b.getAttribute('title'))));

  // --- 19. Images load ---
  const imgs = await page.evaluate(() => Array.from(document.images).map(i => ({ src: i.currentSrc, ok: i.complete && i.naturalWidth > 0 })));
  check('all images loaded', imgs.every(i => i.ok), JSON.stringify(imgs));

  // --- 20. Console errors ---
  check('no console errors', consoleErrors.length === 0, consoleErrors.slice(0,4).join(' | '));

  await browser.close();

  console.log('\n=== RESULTS ===');
  let fails = 0;
  for (const r of results) {
    console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}${r.extra ? '  (' + r.extra + ')' : ''}`);
    if (!r.pass) fails++;
  }
  console.log(`\n${results.length - fails}/${results.length} passed`);
  if (fails) { console.log('\nFAILURES:'); errors.forEach(e => console.log(' - ' + e)); process.exit(1); }
})();
