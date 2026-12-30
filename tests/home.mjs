/* The public front page, the private area's switches and the résumé.
 *
 * /showcase.json (the live list) and /me/api/* (the switches) belong to the
 * showcase service in JoelMHarvey/projects, so both are stubbed here: under
 * test is these pages' half of the deal.
 *
 * Run:  node tests/home.mjs        (with a static server on :8901)
 */
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';

const BASE = process.env.BASE || 'http://127.0.0.1:8901';
const PUBLIC = readFileSync(new URL('../.github/registry/public.txt', import.meta.url), 'utf8')
  .split('\n').map((l) => l.split('#')[0].trim()).filter(Boolean);
const CATALOGUE = JSON.parse(readFileSync(new URL('../me/catalogue.json', import.meta.url), 'utf8'));
const browser = await chromium.launch();

const fails = [];
const t = async (name, fn) => {
  try { const r = await fn(); if (r !== true) fails.push(`${name}: ${r}`); else console.log(`ok   ${name}`); }
  catch (e) { fails.push(`${name}: threw ${e.message}`); }
};

async function open(path, { live, state, unlocked, news } = {}) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const errs = [];
  const posted = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/404|Failed to load resource/.test(m.text())) errs.push(m.text()); });
  if (unlocked) {
    await page.addInitScript(() => {
      localStorage.setItem('jmh_gate', 'ed05301a98dd6a6b78a2fb3b599ced7a33312336c2cf24fdc6195df1cffdb04c');
    });
  }
  await page.route('**/watch.robinofloxley.com/**', (r) => r.fulfill({ status: 503, body: '' }));
  await page.route('**/news.joelmharvey.com/**', (r) => news
    ? r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(news) })
    : r.fulfill({ status: 503, body: '' }));
  await page.route('**/showcase.json', (r) => live
    ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(live) })
    : r.fulfill({ status: 404, body: '' }));
  await page.route('**/me/api/state', (r) => state
    ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(state) })
    : r.fulfill({ status: 502, body: '' }));
  await page.route('**/me/api/visibility', async (r) => {
    const body = JSON.parse(r.request().postData());
    posted.push(body);
    const apps = state.apps.map((a) => (a.slug === body.slug ? { ...a, public: body.public } : a));
    state = { apps };
    await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(state) });
  });
  await page.goto(BASE + path);
  await page.waitForLoadState('networkidle');
  return { page, errs, posted, ctx };
}

const shown = (page) => page.$$eval('a[data-app]', (as) => as.map((a) => a.getAttribute('data-app')));

await t('the front page asks for no password', async () => {
  const { page, errs } = await open('/');
  const gate = await page.$('#jmh-gate');
  const visible = await page.isVisible('h1');
  return !gate && visible && errs.length === 0 || `gate=${!!gate} visible=${visible} errors=${errs}`;
});

await t('with no headline feed, the headline strip stays hidden', async () => {
  const { page, errs } = await open('/');
  const bar = await page.$eval('.newsbar', (b) => getComputedStyle(b).display);
  return (await page.isHidden('#news')) && bar === 'none' && errs.length === 0 || `bar=${bar} errors=${errs}`;
});

await t('headlines are typed out as text, credited, and only https links are used', async () => {
  const now = Date.now();
  const news = { items: [
    { id: 'a', t: 'Harbour <b>reopens</b>', s: 'bbc', url: 'https://www.bbc.co.uk/news/a', at: now, credit: 'BBC News' },
    { id: 'b', t: 'Bad link', s: 'bbc', url: 'javascript:alert(1)', at: now - 1000, credit: 'BBC News' }
  ] };
  const { page, errs } = await open('/', { news });
  await page.waitForFunction(() => document.getElementById('news-text').textContent === 'Harbour <b>reopens</b>', null, { timeout: 5000 });
  const href = await page.getAttribute('#news-link', 'href');
  const credit = await page.textContent('#news-credit');
  const bold = await page.$('#news-text b');
  const top = await page.$eval('.newsbar', (b) => b.getBoundingClientRect().top);
  return href === 'https://www.bbc.co.uk/news/a' && credit === 'BBC News' && !bold && top === 0 && errs.length === 0
    || `href=${href} credit=${credit} bold=${!!bold} errors=${errs}`;
});

await t('only the newest headline shows, and a reload does not type it out again', async () => {
  const now = Date.now();
  const full = 'Newest headline, long enough to see whether it is typed out again';
  const news = { items: [
    { id: 'old', t: 'An older headline', s: 'bbc', url: 'https://www.bbc.co.uk/news/old', at: now - 3600000, credit: 'BBC News' },
    { id: 'new', t: full, s: 'bbc', url: 'https://www.bbc.co.uk/news/new', at: now - 120000, credit: 'BBC News' }
  ] };
  const { page, errs, ctx } = await open('/', { news });
  await page.waitForFunction((f) => document.getElementById('news-text').textContent === f, full, { timeout: 8000 });
  const age = await page.textContent('#news-time');
  await page.reload();
  await page.waitForFunction(() => document.getElementById('news-text').textContent.length > 0);
  const firstSeen = await page.textContent('#news-text');
  await page.waitForTimeout(1500);
  const later = await page.textContent('#news-text');
  await ctx.close();
  return firstSeen === full && later === full && /2 min ago/.test(age) && errs.length === 0
    || `afterReload=${firstSeen.length} of ${full.length} later=${later} age=${age} errors=${errs}`;
});

await t('with no today part, the today boxes stay hidden', async () => {
  const { page } = await open('/', { live: { apps: [] } });
  return (await page.isHidden('#today')) || 'today shown';
});

await t('today shows zen, kanji and side quest as text, with only safe links', async () => {
  const live = { apps: [], today: {
    date: '2027-01-01',
    zen: { title: 'The <i>empty</i> cup', text: 'Empty your cup.', url: 'https://nervy05peak.substack.com/p/cup' },
    kanji: { kanji: '青', reading: 'あお', meaning: 'blue', level: 'N5', examples: [{ word: '青年', reading: 'せいねん', meaning: 'youth' }] },
    airgap: { title: 'Bake bread', text: 'Knead it.', url: 'javascript:alert(1)' }
  } };
  const { page, errs } = await open('/', { live });
  const zen = await page.textContent('#t-zen-title');
  const zenLink = await page.getAttribute('#t-zen-link', 'href');
  const kanji = await page.textContent('#t-kanji-char');
  const ex = await page.textContent('#t-kanji-ex');
  const airgap = await page.isHidden('#t-airgap');
  return (zen === 'The <i>empty</i> cup' && zenLink === 'https://nervy05peak.substack.com/p/cup' && kanji === '青'
    && ex === '青年（せいねん）youth' && airgap && errs.length === 0)
    || `zen=${zen} link=${zenLink} kanji=${kanji} ex=${ex} airgapHidden=${airgap} errors=${errs}`;
});

await t('the blog button goes to the blog', async () => {
  const { page } = await open('/');
  return (await page.getAttribute('a.btn:has-text("Blog")', 'href')) === 'https://blog.joelmharvey.com' || 'no blog button';
});

await t('the Memoji sits beside the name and loads', async () => {
  const { page } = await open('/');
  const ok = await page.evaluate(() => {
    const img = document.querySelector('.name img.avatar');
    const h1 = document.querySelector('.name h1');
    if (!img || !h1) return 'missing';
    const a = img.getBoundingClientRect(), b = h1.getBoundingClientRect();
    return img.complete && img.naturalWidth === 192 && a.right <= b.left && Math.abs((a.top + a.bottom) - (b.top + b.bottom)) < 40 ? true : `w=${img.naturalWidth} a=${a.right},${a.top} b=${b.left},${b.top}`;
  });
  return ok === true || ok;
});

await t('with reduced motion asked for, as on an iPhone in Low Power Mode, the headline still types out', async () => {
  const ctx = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const full = 'A headline long enough to watch it being typed out letter by letter';
  await page.route('**/watch.robinofloxley.com/**', (r) => r.fulfill({ status: 503, body: '' }));
  await page.route('**/showcase.json', (r) => r.fulfill({ status: 404, body: '' }));
  await page.route('**/news.joelmharvey.com/**', (r) => r.fulfill({ status: 200, contentType: 'application/json',
    headers: { 'Access-Control-Allow-Origin': '*' },
    body: JSON.stringify({ items: [{ id: 'a', t: full, s: 'bbc', url: 'https://www.bbc.co.uk/news/a', at: Date.now(), credit: 'BBC News' }] }) }));
  await page.goto(BASE + '/');
  await page.waitForFunction(() => document.getElementById('news-text').textContent.length > 0);
  const partway = await page.textContent('#news-text');
  await page.waitForFunction((f) => document.getElementById('news-text').textContent === f, full, { timeout: 8000 });
  const wide = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  await ctx.close();
  return (partway.length < full.length && wide) || `partway=${partway.length} of ${full.length} fitsPhone=${wide}`;
});

await t('with no live list, the front page shows public.txt and nothing else', async () => {
  const { page } = await open('/');
  const got = (await shown(page)).sort();
  return JSON.stringify(got) === JSON.stringify([...PUBLIC].sort()) || `got ${got}`;
});

await t('the live list replaces it, words as text', async () => {
  const live = { apps: [
    { slug: 'morse', section: 'tools', name: 'Morse <b>map</b>', url: 'https://morse.joelmharvey.com', icon: '📡', blurb: 'Dots & dashes.', nofollow: false },
    { slug: 'together', section: 'shin', name: 'Together', url: 'https://together.joelmharvey.com', icon: '🗺️', blurb: 'A journal.', nofollow: true },
    { slug: 'bad', section: 'tools', name: 'Bad', url: 'javascript:alert(1)', icon: '', blurb: '', nofollow: false }
  ] };
  const { page, errs } = await open('/', { live });
  const got = await shown(page);
  const name = await page.textContent('a[data-app="morse"] b');
  const shinShown = await page.isVisible('a[data-app="together"]');
  const rel = await page.getAttribute('a[data-app="together"]', 'rel');
  return (JSON.stringify(got) === '["morse","together"]' && name === 'Morse <b>map</b>' && shinShown && rel === 'nofollow' && errs.length === 0)
    || `got ${got} name=${name} shin=${shinShown} rel=${rel} errors=${errs}`;
});

await t('an empty group is not shown', async () => {
  const { page } = await open('/');
  const groups = await page.$$eval('.group', (gs) => gs.map((g) => [g.querySelector('h3').textContent, getComputedStyle(g).display !== 'none']));
  const hidden = groups.filter(([, v]) => !v).map(([h]) => h);
  return hidden.includes('With Shin') && hidden.includes('Behind the scenes') && !hidden.includes('Tools') || `groups ${JSON.stringify(groups)}`;
});

await t('the LinkedIn button goes to the profile', async () => {
  const { page } = await open('/');
  const href = await page.getAttribute('#linkedin', 'href');
  return (await page.isVisible('#linkedin')) && href === 'https://www.linkedin.com/in/joelmarstonharvey/' || `href=${href}`;
});

await t('the private area hides the switches when the service does not answer', async () => {
  const { page, errs } = await open('/me/', { unlocked: true });
  const hidden = await page.$eval('#showcase', (d) => d.hidden);
  const apps = (await shown(page)).length;
  return hidden && apps === CATALOGUE.apps.length && errs.length === 0 || `hidden=${hidden} apps=${apps} errors=${errs}`;
});

await t('a switch sends the change and marks the card', async () => {
  const state = { apps: CATALOGUE.apps.map((a) => ({ ...a })) };
  const { page, posted, errs } = await open('/me/', { unlocked: true, state });
  await page.click('#showcase summary');
  const before = await page.$$eval('a[data-app] .pubtag', (t) => t.length);
  const morse = page.locator('#showcase li label', { hasText: 'Morse map' }).locator('input');
  await morse.uncheck();
  await page.waitForFunction(() => /Saved/.test(document.getElementById('showcase-msg').textContent));
  const after = await page.$$eval('a[data-app] .pubtag', (t) => t.length);
  const morseTag = await page.$('a[data-app="morse"] .pubtag');
  return (before === PUBLIC.length && after === PUBLIC.length - 1 && !morseTag
    && JSON.stringify(posted) === '[{"slug":"morse","public":false}]' && errs.length === 0)
    || `before=${before} after=${after} posted=${JSON.stringify(posted)} errors=${errs}`;
});

await t('the private area asks no second password', async () => {
  const { page } = await open('/me/');
  return !(await page.$('#jmh-gate')) || 'gate shown';
});

await t('the résumé page loads, with no draft note left', async () => {
  const { page, errs } = await open('/cv/');
  const draft = !(await page.$('#draft'));
  const jobs = await page.$$eval('.job', (j) => j.length);
  return draft && jobs >= 7 && errs.length === 0 || `draft=${draft} jobs=${jobs} errors=${errs}`;
});

await browser.close();
if (fails.length) { console.error('FAIL\n' + fails.join('\n')); process.exit(1); }
console.log('home: all passed');
