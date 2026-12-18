const { chromium } = require('playwright');
const path = require('path');
const FILE = 'file://' + path.resolve(__dirname, 'index.html');

const issues = [];
function note(sev, msg) { issues.push(`[${sev}] ${msg}`); }

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(FILE + '#/home', { waitUntil: 'load' });
  await page.waitForTimeout(1500);

  // --- 1. Tailwind actually compiled (custom colors exist as real CSS) ---
  const css = await page.evaluate(() => {
    const out = [];
    for (const sheet of document.styleSheets) {
      try { for (const r of sheet.cssRules) out.push(r.cssText); } catch (e) {}
    }
    return out.join('\n');
  });
  const has = (s) => css.includes(s);
  check('tailwind compiled: brand-600', has('#4f46e5'), 'brand-600 bg missing');
  check('tailwind compiled: accent-500', has('#10b981'), 'accent-500 missing');
  check('tailwind compiled: ink-950', has('#020617'), 'ink-950 missing');
  check('tailwind compiled: font-display', has('Sora'), 'Sora font utility missing');
  check('tailwind compiled: shadow-lift', has('cubic-bezier(.16,1,.3,1)'), 'shadow-lift missing');
  check('tailwind compiled: keyframes fadeUp', has('@keyframes fadeUp'), 'fadeUp keyframes missing');
  check('tailwind compiled: animate-marquee', has('marquee'), 'marquee missing');

  // --- 2. Google Fonts loaded ---
  const fonts = await page.evaluate(() => document.fonts ? Array.from(document.fonts).map(f => f.family) : []);
  check('Sora font loaded', fonts.some(f => f.includes('Sora')), fonts.join(','));
  check('Inter font loaded', fonts.some(f => f.includes('Inter')), fonts.join(','));
  check('JetBrains Mono loaded', fonts.some(f => f.includes('JetBrains')), fonts.join(','));

  // --- 3. Contrast on key text ---
  async function contrastOf(sel) {
    return await page.evaluate((s) => {
      const el = document.querySelector(s);
      if (!el) return null;
      const lum = (rgb) => {
        const [r,g,b] = rgb.map(v => { v/=255; return v<=0.03928 ? v/12.92 : Math.pow((v+0.055)/1.055,2.4); });
        return 0.2126*r + 0.7152*g + 0.0722*b;
      };
      const parse = (c) => (c.match(/[\d.]+/g)||[0,0,0]).map(Number);
      // walk up for background
      let bg = null, node = el;
      while (node) {
        const cs = getComputedStyle(node);
        const b = parse(cs.backgroundColor);
        if (b.length >= 3 && (b[3] === undefined || b[3] > 0.5)) { bg = b.slice(0,3); if (cs.backgroundColor !== 'rgba(0, 0, 0, 0)') break; }
        node = node.parentElement;
      }
      if (!bg) bg = [255,255,255];
      const fg = parse(getComputedStyle(el).color).slice(0,3);
      const l1 = lum(fg), l2 = lum(bg);
      const ratio = (Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05);
      return { ratio: Math.round(ratio*100)/100, fg, bg };
    }, sel);
  }

  const contrasts = [
    ['h1 hero', 'main h1'],
    ['hero paragraph', 'main section p.text-base'],
    ['nav link', '[data-nav="home"]'],
    ['footer body', 'footer p'],
    ['feature card title', 'main article.group h3'],
    ['feature card body', 'main article.group p.relative'],
    ['btn primary', 'a[href="#/prompts"].bg-brand-600'],
  ];
  for (const [name, sel] of contrasts) {
    const c = await contrastOf(sel);
    if (!c) { note('warn', `contrast target not found: ${name} (${sel})`); continue; }
    const large = name.includes('h1') || name.includes('hero');
    const min = large ? 3.0 : 4.5;
    if (c.ratio < min) note('fail', `contrast ${name} = ${c.ratio} (needs ${min}) fg=${c.fg} bg=${c.bg}`);
    else console.log(`  contrast ${name}: ${c.ratio} ✓`);
  }

  // --- 4. Dark mode contrast ---
  await page.evaluate(() => { document.documentElement.classList.add('dark'); });
  await page.waitForTimeout(400);
  const dH1 = await contrastOf('main h1');
  const dP = await contrastOf('footer p');
  if (dH1 && dH1.ratio < 3) note('fail', `dark h1 contrast ${dH1.ratio}`);
  else console.log(`  dark h1 contrast: ${dH1?.ratio} ✓`);
  if (dP && dP.ratio < 4.5) note('fail', `dark footer p contrast ${dP.ratio}`);
  else console.log(`  dark footer p contrast: ${dP?.ratio} ✓`);
  await page.evaluate(() => { document.documentElement.classList.remove('dark'); });

  // --- 5. Focus-visible ring present on interactive elements ---
  const focusOk = await page.evaluate(() => {
    const btn = document.querySelector('#themeToggle');
    btn.focus();
    const cs = getComputedStyle(btn);
    return cs.outlineStyle !== 'none' || cs.boxShadow !== 'none';
  });
  check('focus ring on theme toggle', focusOk);

  // --- 6. Layout: no element overflowing viewport on any route ---
  const routes = ['#/home','#/prompts','#/prompt/1','#/prompt/2','#/prompt/3','#/prompt/4','#/prompt/5','#/workflow','#/tools','#/notes','#/about'];
  for (const r of routes) {
    await page.goto(FILE + r, { waitUntil: 'load' });
    await page.waitForTimeout(700);
    const over = await page.evaluate(() => {
      const bad = [];
      const vw = document.documentElement.clientWidth;
      document.querySelectorAll('main *, footer *, header *').forEach(el => {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && (r.right > vw + 2 || r.left < -2)) {
          bad.push(el.tagName + '.' + (el.className||'').toString().slice(0,50) + ' right=' + Math.round(r.right));
        }
      });
      return bad.slice(0, 4);
    });
    if (over.length) note('fail', `overflow on ${r}: ${over.join(' ; ')}`);
  }
  console.log('  overflow scan complete');

  // --- 7. Typography: h1 sizes / hierarchy ---
  const h1s = await page.evaluate(() => Array.from(document.querySelectorAll('h1')).map(h => ({
    t: h.innerText.slice(0,30), size: getComputedStyle(h).fontSize, weight: getComputedStyle(h).fontWeight,
    family: getComputedStyle(h).fontFamily.split(',')[0]
  })));
  console.log('  h1:', JSON.stringify(h1s));

  // --- 8. All interactive elements have hover states (cursor pointer) ---
  const noCursor = await page.evaluate(() => Array.from(document.querySelectorAll('a[href], button')).filter(el => {
    const cs = getComputedStyle(el);
    return cs.cursor !== 'pointer' && el.offsetParent !== null;
  }).map(el => el.tagName + ' ' + (el.innerText||'').trim().slice(0,20)));
  if (noCursor.length) note('warn', `no pointer cursor: ${noCursor.join(', ')}`);

  // --- 9. Card shadows / borders present ---
  const cardStyle = await page.evaluate(() => {
    const c = document.querySelector('main article.group');
    const cs = getComputedStyle(c);
    return { border: cs.borderWidth, radius: cs.borderRadius, shadow: cs.boxShadow.slice(0,40) };
  });
  check('cards have border + radius', cardStyle.border !== '0px' && cardStyle.radius !== '0px', JSON.stringify(cardStyle));

  // --- 10. Hero image loaded & displayed at good size ---
  const hero = await page.evaluate(() => {
    const i = document.querySelector('main img');
    const r = i.getBoundingClientRect();
    return { w: Math.round(r.width), h: Math.round(r.height), ok: i.naturalWidth > 0 };
  });
  check('hero image displayed', hero.ok && hero.w > 300, JSON.stringify(hero));

  // --- 11. Print stylesheet hides chrome ---
  await page.emulateMedia({ media: 'print' });
  const printHidden = await page.evaluate(() => {
    const h = document.querySelector('header');
    return getComputedStyle(h).display === 'none';
  });
  check('print hides header', printHidden);
  await page.emulateMedia({ media: 'screen' });

  // --- 12. Reduced motion respected ---
  const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const p2 = await ctx2.newPage();
  await p2.goto(FILE + '#/home', { waitUntil: 'load' });
  await p2.waitForTimeout(600);
  const dur = await p2.evaluate(() => getComputedStyle(document.querySelector('main .animate-fadeUp') || document.body).animationDuration);
  check('reduced motion shortens animations', parseFloat(dur) < 0.01, dur);
  await ctx2.close();

  await browser.close();

  console.log('\n=== VISUAL/QUALITY AUDIT ===');
  const fails = issues.filter(i => i.startsWith('[fail]'));
  const warns = issues.filter(i => i.startsWith('[warn]'));
  console.log(fails.length ? 'FAILURES:' : 'No failures.');
  fails.forEach(i => console.log('  ' + i));
  if (warns.length) { console.log('Warnings:'); warns.forEach(i => console.log('  ' + i)); }
  console.log(`\n${fails.length} failures, ${warns.length} warnings`);

  function check(name, cond, extra='') {
    const ok = !!cond;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ('+extra+')' : ''}`);
    if (!ok) note('fail', name + ' ' + extra);
  }
  if (fails.length) process.exit(1);
})();
