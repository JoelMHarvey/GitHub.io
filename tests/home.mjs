/* The public front page, the private area's switches and the résumé.
 *
 * /showcase.json (the live list) and /me/api/* (the switches) belong to the
 * showcase service in JoelMHarvey/projects, so both are stubbed here: under
 * test is these pages' half of the deal.
 *
 * Run:  node tests/home.mjs        (with a static server on :8901)
 */
import { chromium } from 'playwright';
import { readFileSync, writeFileSync } from 'node:fs';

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

async function open(path, { live, state, unlocked, news, mine, music } = {}) {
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
  // Signed out, /api/mine answers with the sign-in redirect; signed in, with every outlet.
  await page.route('**/news.joelmharvey.com/api/mine', (r) => mine
    ? r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': BASE, 'Access-Control-Allow-Credentials': 'true' }, body: JSON.stringify(mine) })
    : r.fulfill({ status: 302, headers: { Location: 'https://auth.joelmharvey.com/' }, body: '' }));
  await page.route('**/news.joelmharvey.com/api/public', (r) => news
    ? r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(news) })
    : r.fulfill({ status: 503, body: '' }));
  await page.route('**/api.open-meteo.com/**', (r) => r.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'application/json', body: JSON.stringify({ current: { temperature_2m: 8.4, weather_code: 2, is_day: 1 }, daily: { temperature_2m_max: [11.2], temperature_2m_min: [2.6], precipitation_probability_max: [30] } }) }));
  await page.route('**/api.frankfurter.dev/**', (r) => r.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'application/json', body: JSON.stringify({ amount: 1, base: 'USD', date: '2026-12-29', rates: { GBP: 0.8, JPY: 156.2, NZD: 1.75 } }) }));
  await page.route('**/today.json', (r) => r.fulfill({status:200,headers:{'Access-Control-Allow-Origin':'*'},contentType:'application/json',body:JSON.stringify({day:new Date(Date.now()+32400000).toISOString().slice(0,10),title:'Dictionary <i>text</i>',body:'An open door.'})}));
  await page.route('**/spotify.json', (r) => music
    ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(music) })
    : r.fulfill({ status: 404, body: '' }));
  await page.route('**/i.scdn.co/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64') }));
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
  const atTop = await page.$eval('.newsbar', b => b.getBoundingClientRect().top === 0
    && b.getBoundingClientRect().bottom <= document.querySelector('.mast').getBoundingClientRect().top);
  return href === 'https://www.bbc.co.uk/news/a' && credit === 'BBC News' && !bold && atTop && errs.length === 0
    || `href=${href} credit=${credit} bold=${!!bold} errors=${errs}`;
});

await t('the five newest take turns, newest first, with their place in the turn', async () => {
  const now = Date.now();
  const items = [0, 1, 2, 3, 4, 5].map((k) => ({ id: 'h' + k, t: 'Headline number ' + k, s: 'bbc', url: 'https://www.bbc.co.uk/news/h' + k, at: now - k * 600000, credit: 'BBC News' }));
  const { page, errs, ctx } = await open('/', { news: { items } });
  await page.waitForFunction(() => document.getElementById('news-text').textContent === 'Headline number 0', null, { timeout: 8000 });
  const first = await page.textContent('#news-time');
  await page.waitForFunction(() => document.getElementById('news-text').textContent === 'Headline number 1', null, { timeout: 15000 });
  const second = await page.textContent('#news-time');
  const href = await page.getAttribute('#news-link', 'href');
  await ctx.close();
  return /1 of 5$/.test(first) && /2 of 5$/.test(second) && href === 'https://www.bbc.co.uk/news/h1' && errs.length === 0
    || `first=${first} second=${second} href=${href} errors=${errs}`;
});

await t('the newest headline comes first, and a reload does not type it out again', async () => {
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

await t('every project shown has its own picture, and one not drawn yet keeps its icon', async () => {
  const drawn = ['airgap', 'nihongo', 'morse', 'eigo', 'adata', '4lang', 'breath', 'songswap', 'ana', 'xe', 'psychosecurity', 'mettaisbetter', 'quire-blog'];
  const missing = PUBLIC.filter((s) => !drawn.includes(s));
  const apps = CATALOGUE.apps.filter((a) => drawn.includes(a.slug)).map((a) => ({ ...a, public: true }));
  apps.push({ ...apps[0], slug: 'not-drawn-yet', name: 'Not drawn yet', url: 'https://example.com', icon: '🧪' });
  const { page, errs } = await open('/', { live: { apps } });
  const look = (sel, prop) => page.$$eval(sel, (els, prop) => els.map((el) => ({
    name: el.closest('a').textContent.trim(),
    url: (getComputedStyle(el).getPropertyValue(prop).match(/url\("?([^")]+)/) || [])[1] || null,
    icon: el.textContent.trim() !== '' && getComputedStyle(el).fontSize !== '0px'
  })), prop);
  const all = [...await look('.links .ico', 'background-image'), ...await look('#extra .pic', 'background-image'), ...await look('.art', 'background-image')];
  const bad = [];
  for (const p of all) {
    if (/Not drawn yet/.test(p.name)) { if (p.url || !p.icon) bad.push(p.name); continue; }
    const r = p.url && await page.request.get(p.url);
    if (!r || !r.ok() || p.icon) bad.push(`${p.name.slice(0, 20)}: ${p.url}`);
  }
  const extra = await page.locator('#extra .pic').count();
  return !missing.length && !bad.length && extra > 5 && all.length > 20 && errs.length === 0
    || `missing=${missing} bad=${bad} extra=${extra} all=${all.length} errors=${errs}`;
});

await t('the dictionary works without the showcase', async () => {
  const { page } = await open('/', { live: { apps: [] } });
  return (await page.isVisible('#t-zen')) && (await page.isHidden('#t-kanji')) || 'missing dictionary';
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
  const source = await page.textContent('#t-zen-text');
  // "Zen" in the box's label is the link to zen.joelmharvey.com, as AirGap is in its own.
  const zenShown = await page.isVisible('#t-zen .tlabel a#t-zen-link') && (await page.textContent('#t-zen-link')) === 'Zen';
  await page.click('#t-zen-next');
  const zenShownNext = await page.isVisible('#t-zen .tlabel a#t-zen-link') && (await page.$$('#t-zen .tmore')).length === 0;
  return (zen === 'An open door.' && source === '— Dictionary <i>text</i>' && zenLink === 'https://zen.joelmharvey.com/' && zenShown && zenShownNext && kanji === '青'
    && ex === '青年（せいねん）youth' && airgap && errs.length === 0)
    || `zen=${zen} source=${source} link=${zenLink} shown=${zenShown}/${zenShownNext} kanji=${kanji} ex=${ex} airgapHidden=${airgap} errors=${errs}`;
});

await t('the zen quote leads, with a short source line in place of the editor\'s notes', async () => {
  const { page, ctx, errs } = await open('/');
  const day = new Date(Date.now() + 32400000).toISOString().slice(0, 10);
  await page.route('**/today.json', (r) => r.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'application/json',
    body: JSON.stringify({ day, title: 'Sengcan 僧璨 · traditional attribution · Xinxin Ming · Faith in Mind · Selection 14 · Free English rendering · selection numbers are editorial', body: 'A dream, an illusion, a flower in the air. Why strain to catch it?' }) }));
  await page.reload();
  await page.waitForFunction(() => /Why strain/.test(document.getElementById('t-zen-title').textContent));
  const quote = await page.textContent('#t-zen-title');
  const source = await page.textContent('#t-zen-text');
  await ctx.close();
  return (quote === 'A dream, an illusion, a flower in the air. Why strain to catch it?' && source === '— Sengcan, Xinxin Ming' && errs.length === 0)
    || `quote=${quote} source=${source} errors=${errs}`;
});

await t('the kanji box rolls back and forth through the daily kanji, and back to today', async () => {
  const days = JSON.parse(readFileSync(new URL('../japanese/kanji-days.json', import.meta.url), 'utf8')).days;
  const n = days.length;
  const today = Math.floor((Date.now() + 32400000) / 86400000) - Math.floor(Date.UTC(2027, 0, 1) / 86400000);
  const at = (off) => days[(((today + off) % n) + n) % n];
  const live = { apps: [], today: { date: '2027-01-01', kanji: at(0) } };
  const { page, ctx, errs } = await open('/', { live });
  const char = () => page.textContent('#t-kanji-char');
  const first = await char();
  await page.click('#t-kanji-next');
  await page.waitForFunction((k) => document.getElementById('t-kanji-char').textContent === k, at(1).kanji);
  const when = await page.textContent('#t-kanji-when');
  const todayShown = await page.isVisible('#t-kanji-today');
  await page.click('#t-kanji-prev'); await page.click('#t-kanji-prev');
  const back = await char();
  await page.click('#t-kanji-today');
  const again = await char();
  const label = await page.textContent('#t-kanji-when');
  // "Kanji" in the label is the link to kanji.joelmharvey.com, on every day rolled to.
  const link = await page.getAttribute('#t-kanji-when a#t-kanji-link', 'href');
  const linkText = await page.textContent('#t-kanji-link');
  const charLink = await page.getAttribute('#t-kanji-char', 'href');
  await ctx.close();
  return (first === at(0).kanji && /^Kanji for \d+ \w+$/.test(when) && todayShown && back === at(-1).kanji
    && again === at(0).kanji && label === 'Kanji of the day' && link === 'https://kanji.joelmharvey.com/' && linkText === 'Kanji' && charLink === 'https://kanji.joelmharvey.com/' + encodeURIComponent(at(0).kanji) && errs.length === 0)
    || `first=${first} when=${when} todayBtn=${todayShown} back=${back} again=${again} label=${label} link=${link} char=${charLink} errors=${errs}`;
});

await t('the side quest box rolls through AirGap\'s newest quests, with only airgap.life links', async () => {
  const q = (slug, title) => ({ title, text: 'Try ' + title, url: `https://www.airgap.life/side-quests/${slug}?utm_source=joelmharvey.com` });
  const live = { apps: [], today: { date: '2027-01-01', airgap: q('rubik', 'Rubik'), quests: [q('bread', 'Bread'), q('rubik', 'Rubik'), { title: 'Trap', url: 'https://evil.example/side-quests/x' }, q('knit', 'Knit')] } };
  const { page, ctx, errs } = await open('/', { live });
  const title = () => page.textContent('#t-airgap-title');
  const first = await title();
  await page.click('#t-airgap-next'); const second = await title(); const pos = await page.textContent('#t-airgap-pos');
  await page.click('#t-airgap-next'); const third = await title();
  await page.click('#t-airgap-next'); const wrapped = await title();
  await page.click('#t-airgap-prev'); const back = await title();
  const href = await page.getAttribute('#t-airgap-link', 'href');
  await ctx.close();
  return (first === 'Rubik' && second === 'Bread' && pos === '· 2 of 3' && third === 'Knit' && wrapped === 'Rubik' && back === 'Knit'
    && href.startsWith('https://www.airgap.life/side-quests/knit') && errs.length === 0)
    || `first=${first} second=${second} pos=${pos} third=${third} wrapped=${wrapped} back=${back} href=${href} errors=${errs}`;
});

await t('a single side quest shows no buttons', async () => {
  const live = { apps: [], today: { date: '2027-01-01', airgap: { title: 'Solo', url: 'https://www.airgap.life/side-quests/solo' } } };
  const { page, ctx } = await open('/', { live });
  const hidden = await page.isHidden('#t-airgap-nav');
  await ctx.close();
  return hidden || 'buttons showed for one quest';
});

await t('the AirGap box shows a different kind each day, and rolls through the others', async () => {
  const p = (kind, path, title) => ({ kind, title, text: 'About ' + title, url: `https://www.airgap.life/${path}/${title.toLowerCase()}?utm_source=joelmharvey.com` });
  const picks = [p('curiosity', 'curiosity', 'CRISPR'), p('journal', 'blog', 'Prep'), p('quest', 'side-quests', 'Knit'), p('course', 'courses', 'Knots'), { kind: 'course', title: 'Trap', url: 'https://evil.example/courses/x' }];
  const live = { apps: [], today: { date: '2027-01-03', airgap: picks[0], picks, quests: [p('quest', 'side-quests', 'Old')] } };
  const { page, ctx, errs } = await open('/', { live });
  const label = await page.textContent('#t-airgap .tlabel span');
  const seen = [];
  for (let i = 0; i < 5; i++) {
    seen.push(await page.evaluate(() => document.getElementById('t-airgap-kind').textContent + ': ' + document.getElementById('t-airgap-title').textContent));
    await page.click('#t-airgap-next');
  }
  await ctx.close();
  const want = ['Did you know?: CRISPR', 'Journal: Prep', 'Side quest: Knit', 'Free course: Knots', 'Did you know?: CRISPR'];
  return (JSON.stringify(seen) === JSON.stringify(want) && label === 'Did you know? from AirGap' && errs.length === 0) || JSON.stringify({ seen, label, errs });
});

await t('FX for the yen, dollar, pound and New Zealand dollar sits just below the header line', async () => {
  const { page, ctx, errs } = await open('/');
  await page.waitForSelector('#fx:not([hidden])');
  const fx = await page.textContent('#fx');
  const href = await page.getAttribute('#fx', 'href');
  // Right under the header line, at the top of the hero with the picture
  // running up to that same line, and no longer in the footer.
  const place = await page.evaluate(() => {
    const bar = document.querySelector('.fxbar'), mast = document.querySelector('.mast');
    const opening = document.querySelector('.opening'), sky = document.querySelector('.skyline');
    return !!bar && bar.contains(document.getElementById('fx')) && getComputedStyle(bar).display !== 'none'
      && opening.contains(bar) && bar.nextElementSibling === document.querySelector('.intro')
      && Math.abs(bar.getBoundingClientRect().top - mast.getBoundingClientRect().bottom) < 3
      && Math.abs(sky.getBoundingClientRect().top - bar.getBoundingClientRect().top) < 3
      && !document.querySelector('footer #fx');
  });
  await ctx.close();
  return (fx === 'USD/JPY 156.20 · GBP/JPY 195.25 · NZD/JPY 89.26 · GBP/USD 1.2500 · NZD/USD 0.5714' && href === 'https://xe.joelmharvey.com' && place && errs.length === 0) || `fx=${fx} href=${href} place=${place} errors=${errs}`;
});

await t('the picture turns to night as the sun goes down in Tokyo', async () => {
  const out = {};
  for (const sky of ['day', 'night']) {
    const { page, ctx, errs } = await open('/?sky=' + sky);
    await page.waitForTimeout(300);
    out[sky] = await page.evaluate(() => { const n = document.querySelector('.skyline-night'); return { op: getComputedStyle(n).opacity === '0' ? 0 : Number(n.style.opacity), src: n.getAttribute('src'), night: document.querySelector('.opening').classList.contains('night'), loaded: n.complete && n.naturalWidth } });
    out[sky].errs = errs.length;
    await ctx.close();
  }
  // Tokyo: about 31 degrees up at noon on 30 December, below the horizon by 16:40.
  const { page, ctx } = await open('/');
  const alt = await page.evaluate(() => [window.sunAltitude(new Date('2026-12-30T03:00:00Z'), 35.6762, 139.6503), window.sunAltitude(new Date('2026-12-30T07:45:00Z'), 35.6762, 139.6503)]);
  await ctx.close();
  const ok = out.day.op === 0 && out.day.src === null && !out.day.night && out.night.op === 1 && out.night.src === '/research/assets/tokyo-night.webp?v=20261231b' && out.night.night && out.night.loaded === 1536
    && out.day.errs === 0 && out.night.errs === 0 && alt[0] > 29 && alt[0] < 33 && alt[1] < 0 && alt[1] > -3;
  return ok || JSON.stringify({ out, alt });
});

await t('the water ripples, the clouds drift and the pine sways, by day and night, and all hold still with reduced motion', async () => {
  const ink = (page) => page.evaluate(() => {
    const c = document.querySelector('canvas.motion'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0, h = 0; for (let i = 0; i < d.length; i += 16) if (d[i + 3] > 200) { n++; h = (h * 31 + d[i] + d[i + 1] * 7) % 1000003; }
    return { n, h };
  });
  const run = async (q) => {
    const { page, ctx, errs } = await open(q);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForFunction(() => window.skyMotion > 6, null, { timeout: 30000 });
    const a = await ink(page); await page.waitForTimeout(900); const b = await ink(page);
    await ctx.close();
    return { n: a.n, moved: a.h !== b.h, errs: errs.length };
  };
  const day = await run('/?sky=day'), night = await run('/?sky=night');
  const ctx = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(BASE + '/?sky=day');
  await page.waitForTimeout(2500);
  const still = { ...(await ink(page)), motion: await page.evaluate(() => window.skyMotion) };
  await ctx.close();
  return (day.n > 1000 && day.moved && !day.errs && night.n > 1000 && night.moved && !night.errs && still.n === 0 && still.motion === undefined)
    || JSON.stringify({ day, night, still });
});

await t('gulls fly across the sky by day and are gone at night', async () => {
  const ink = async (q) => {
    const { page, ctx, errs } = await open(q);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(700);
    const a = await page.evaluate(() => { const c = document.querySelector('canvas.birds'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 60) n++; return n; });
    await page.waitForTimeout(1200);
    const b = await page.evaluate(() => { const c = document.querySelector('canvas.birds'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let h = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 60) h = (h * 31 + i) % 1000003; return h; });
    await ctx.close();
    return { a, b, errs: errs.length };
  };
  const day = await ink('/?sky=day'), night = await ink('/?sky=night');
  return (day.a > 20 && night.a === 0 && day.errs === 0 && night.errs === 0) || JSON.stringify({ day, night });
});

await t('a Chuo line train crosses the bridge, behind the girders, as often as the Chuo Rapid runs', async () => {
  const { page, ctx, errs } = await open('/?train=demo');
  await page.setViewportSize({ width: 1440, height: 900 });
  // Wait for a pass to be well under way, then look for train pixels on the canvas.
  // The canvas is sized on its first draw, once the train pictures have loaded.
  await page.waitForFunction(() => { const p = window.trainPassNow && window.trainPassNow(); const c = document.querySelector('canvas.train'); return c && c.width !== 300 && p && p.f > 0.35 && p.f < 0.65; }, null, { timeout: 45000 });
  await page.waitForTimeout(250);
  const r = await page.evaluate(() => {
    const c = document.querySelector('canvas.train'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let on = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && d[i] > 190 && d[i + 1] < 140 && d[i + 2] < 120) on++; // the orange stripe
    const hw = [window.trainHeadway(8 * 60, false), window.trainHeadway(12 * 60, false), window.trainHeadway(2 * 60, false), window.trainHeadway(8 * 60, true), window.trainHeadway(20, false)];
    return { on, w: c.width, h: c.height, hw };
  });
  await ctx.close();
  return (r.on > 150 && r.w > 0 && String(r.hw) === '2.5,5,0,4,8' && errs.length === 0) || JSON.stringify({ ...r, errs });
});

const WX = (code, isDay, rain) => ({ status: 200, headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'application/json',
  body: JSON.stringify({ current: { temperature_2m: 8.4, weather_code: code, is_day: isDay }, daily: { temperature_2m_max: [11.2], temperature_2m_min: [2.6], precipitation_probability_max: [rain] } }) });
async function weatherAt(width, height) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.route('**/api.open-meteo.com/**', (r) => r.fulfill(WX(2, 1, 30)));
  await page.route('**/api.frankfurter.dev/**', (r) => r.fulfill({ status: 503, body: '' }));
  await page.goto(BASE + '/');
  await page.waitForFunction(() => !document.getElementById('wx').hidden || !document.getElementById('wx-mini').hidden);
  await page.waitForTimeout(200);
  const out = await page.evaluate(() => {
    const card = document.getElementById('wx'), img = document.querySelector('.skyline');
    const c = card.getBoundingClientRect(), r = img.getBoundingClientRect();
    // Where the picture's tower stands (x 1135 of 1536), as drawn at this size.
    const s = Math.max(r.width / img.naturalWidth, r.height / img.naturalHeight);
    const [px] = getComputedStyle(img).objectPosition.split(' ');
    const ox = (r.width - img.naturalWidth * s) * parseFloat(px) / 100;
    const towerRight = r.left + ox + 1135 * (img.naturalWidth / 1536) * s;
    return { card: !card.hidden, mini: !document.getElementById('wx-mini').hidden, miniText: document.getElementById('wx-mini').textContent,
      inside: c.left >= r.left - 1 && c.right <= r.right + 1 && c.top >= r.top - 1 && c.bottom <= r.bottom + 1,
      clearOfTower: c.left >= towerRight, over: c.width ? document.elementFromPoint(c.left + c.width / 2, c.top + 8)?.closest('#wx') !== null : false,
      temp: document.getElementById('wx-temp').textContent, desc: document.getElementById('wx-desc').textContent,
      range: document.getElementById('wx-range').textContent, rain: document.getElementById('wx-rain').textContent,
      credit: document.querySelector('.wx-credit').getAttribute('href'), styled: getComputedStyle(card).position, room: card.dataset.room, box: [Math.round(r.width), Math.round(r.height)] };
  });
  await ctx.close();
  return { ...out, errs };
}

for (const [w, h] of [[1440, 900], [1280, 800], [1100, 800]]) {
  await t(`at ${w}px the weather card sits styled in the sky right of the tower`, async () => {
    const o = await weatherAt(w, h);
    return (o.card && !o.mini && o.styled === 'absolute' && o.inside && o.clearOfTower && o.over && o.temp === '8°' && o.desc === 'Partly cloudy'
      && o.range === 'High 11° · Low 3°' && o.rain === '30% chance of rain' && o.credit === 'https://open-meteo.com/' && o.errs.length === 0) || JSON.stringify(o);
  });
}

await t('on a phone the weather is one line beside the clock instead', async () => {
  const o = await weatherAt(390, 844);
  return (!o.card && o.mini && o.miniText === ' · 8° partly cloudy' && o.errs.length === 0) || JSON.stringify(o);
});

await t('the zen box rolls through other readings and back round to today', async () => {
  const { page, ctx, errs } = await open('/');
  await page.waitForFunction(() => document.getElementById('t-zen-title').textContent === 'An open door.');
  await page.click('#t-zen-next');
  const second = await page.textContent('#t-zen-title');
  const pos = await page.textContent('#t-zen-pos');
  await page.click('#t-zen-prev');
  const back = await page.textContent('#t-zen-title');
  await page.click('#t-zen-prev');
  const last = await page.textContent('#t-zen-pos');
  await ctx.close();
  return (second !== 'An open door.' && second.length > 5 && /^· 2 of \d+$/.test(pos) && back === 'An open door.' && /^· (\d+) of \1$/.test(last) && errs.length === 0)
    || `second=${second} pos=${pos} back=${back} last=${last} errors=${errs}`;
});

await t('the blog button goes to the blog', async () => {
  const { page } = await open('/');
  return (await page.getAttribute('a.btn:has-text("Blog")', 'href')) === 'https://blog.joelmharvey.com' || 'no blog button';
});

await t('the latest blog post shows under today, with only a joelmharvey.com link', async () => {
  const good = { apps: [], today: { date: '2027-01-01', blog: { title: 'A <b>long</b> title about things I am reading this week', url: 'https://blog.joelmharvey.com/reading-list', date: '2026-12-30' } } };
  const { page, errs, ctx } = await open('/', { live: good });
  const title = await page.textContent('#t-blog-title');
  const href = await page.getAttribute('#t-blog-link', 'href');
  const when = await page.textContent('#t-blog-date');
  await ctx.close();
  const bad = { apps: [], today: { date: '2027-01-01', blog: { title: 'Trap', url: 'https://evil.example/joelmharvey.com', date: 'x' } } };
  const second = await open('/', { live: bad });
  const hidden = await second.page.isHidden('#t-blog');
  await second.ctx.close();
  return (title === 'A <b>long</b> title about things I am reading this week' && href === 'https://blog.joelmharvey.com/reading-list'
    && when === '· 30 Dec' && hidden && errs.length === 0)
    || `title=${title} href=${href} when=${when} badHidden=${hidden} errors=${errs}`;
});

await t('the Spotify song shows under Projects and Research, beside Today, with recent plays a click away', async () => {
  const none = await open('/');
  const hidden = await none.page.$eval('#music', (e) => e.hidden);
  await none.ctx.close();
  const now = Math.floor(Date.now() / 1000);
  const T = (title, extra) => ({ title, artists: 'Miles Davis', album: 'Kind of Blue', url: 'https://open.spotify.com/track/' + title.length, art: 'https://i.scdn.co/image/a', ...extra });
  const music = { at: now, now: { ...T('Blue in Green'), playing: true },
    recent: [{ ...T('So What'), played_at: new Date(Date.now() - 600000).toISOString() },
             { ...T('<b>Freddie</b>', { url: 'javascript:alert(1)', art: 'https://evil.example/x.png' }), played_at: new Date(Date.now() - 7200000).toISOString() }] };
  // With the Today column showing, as on the live page.
  const live = { apps: [], today: { date: '2027-01-01', zen: { title: 'The empty cup', text: 'Empty your cup.' },
    kanji: { kanji: '青', reading: 'あお', meaning: 'blue', level: 'N5' }, airgap: { title: 'Bake bread', text: 'Knead it.' } } };
  const { page, ctx, errs } = await open('/', { music, live });
  await page.waitForSelector('#music:not([hidden])');
  await page.waitForSelector('.daily .today:not([hidden])');
  const before = await page.evaluate(() => ({
    label: document.getElementById('m-label').textContent, title: document.getElementById('m-title').textContent,
    artists: document.getElementById('m-artists').textContent, href: document.getElementById('m-link').getAttribute('href'),
    eq: !document.getElementById('m-eq').hidden, placed: (() => {
      // In the space under Projects and Research, beside the Today column.
      const m = document.getElementById('music').getBoundingClientRect(), d = document.querySelector('.daily').getBoundingClientRect();
      const p = document.querySelector('[aria-labelledby="featured-title"]').getBoundingClientRect();
      return document.getElementById('music').parentElement.classList.contains('overview')
        && d.height > 0 && m.top >= p.bottom - 1 && m.right <= d.left + 1 && m.top < d.bottom;
    })(),
    listShown: document.getElementById('m-list').checkVisibility() }));
  await page.click('#m-recent summary');
  const rows = await page.$$eval('#m-list li', (lis) => lis.map((li) => ({ t: li.querySelector('b').textContent, href: li.querySelector('a').getAttribute('href'),
    img: (li.querySelector('img') || {}).src || null, when: li.querySelector('time').textContent, html: li.querySelector('b').innerHTML })));
  const open1 = await page.$eval('#m-list', (e) => e.checkVisibility());
  await page.keyboard.press('Escape');
  const closed = await page.$eval('#m-recent', (e) => !e.open);
  await page.evaluate((m) => window.musicShow({ ...m, at: m.at - 3600 }), music);
  const stale = await page.$eval('#m-label', (e) => e.textContent);
  await ctx.close();
  const ok = hidden && before.label === 'Now playing' && before.title === 'Blue in Green' && before.artists === 'Miles Davis'
    && before.href === 'https://open.spotify.com/track/13' && before.eq && before.placed && !before.listShown
    && rows.length === 2 && rows[0].t === 'So What' && rows[0].when === '10 min ago' && rows[0].img === 'https://i.scdn.co/image/a'
    && rows[1].href === null && rows[1].img === null && rows[1].html === '&lt;b&gt;Freddie&lt;/b&gt;' && rows[1].when === '2 h ago'
    && open1 && closed && stale === 'Last played' && errs.length === 0;
  return ok || JSON.stringify({ hidden, before, rows, open1, closed, stale, errs });
});

await t('the lost-phone link goes to found.joelmharvey.com', async () => {
  const { page, ctx } = await open('/');
  const href = await page.getAttribute('footer a:has-text("Found my phone?")', 'href');
  await ctx.close();
  return href === 'https://found.joelmharvey.com' || `href=${href}`;
});

await t('with reduced motion the Memoji stays still', async () => {
  const ctx = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.goto(BASE + '/');
  await page.waitForFunction(() => document.querySelector('.mast .avatar').complete);
  const r = await page.evaluate(() => { const a = document.querySelector('.mast .avatar'); return { src: a.currentSrc, w: a.naturalWidth }; });
  await ctx.close();
  return (/joel\.webp$/.test(r.src) && r.w === 192) || JSON.stringify(r);
});

await t('the portfolio introduction, artwork and featured work fit phone and desktop', async () => {
  const { page, ctx, errs } = await open('/');
  for (const width of [320, 390, 820, 1440]) {
    await page.setViewportSize({width, height: 844});
    const ok = await page.evaluate(() => {
      const img = document.querySelector('.skyline');
      return img.complete && img.naturalWidth > 0 && document.documentElement.scrollWidth <= innerWidth
        && document.querySelector('h1').textContent.includes('Joel Harvey')
        && document.querySelector('.primary').pathname === '/cv/'
        && /joel-moving\.webp$/.test(document.querySelector('.mast .avatar').currentSrc) && document.querySelector('.mast .avatar').naturalWidth === 144
        && document.querySelector('.mast .avatar').getBoundingClientRect().width >= 40
        && (!matchMedia('(min-width: 1100px)').matches || ['#featured-title','#research-title','#daily-title']
          .every(sel => document.querySelector(sel).getBoundingClientRect().bottom < innerHeight));
    });
    if (!ok) return 'portfolio layout failed at ' + width;
  }
  await ctx.close();
  return !errs.length || errs.join(', ');
});

await t('the selection follows public switches, including switching every project off', async () => {
  for (const apps of [[], [{slug: 'morse', name: 'Morse map', section: 'tools', url: 'https://morse.joelmharvey.com'}]]) {
    const { page, ctx } = await open('/', { live: {apps} });
    const shown = await page.locator('[data-feature]:visible').count();
    const target = await page.getAttribute('#work .more', 'href');
    const count = await page.textContent('#count');
    await ctx.close();
    if (shown !== apps.length || target !== '#projects' || Number(count) !== apps.length + 2) return 'wrong featured links';
  }
  return true;
});

await t('the pale blue full stop is a keyboard-accessible initiative link', async () => {
  const { page, ctx } = await open('/');
  const dot = page.locator('h1 a.peace-dot');
  const ok = await dot.evaluate(a => a.textContent === '.' && a.hasAttribute('aria-label')
    && getComputedStyle(a).color === 'rgb(121, 199, 246)' && a.getAttribute('href') === '/writing/blue-full-stop/');
  await dot.focus();
  const focused = await dot.evaluate(a => document.activeElement === a);
  await ctx.close();
  return ok && focused || 'missing or incorrect initiative link';
});

await t('the three home views share the same header and support browser history', async () => {
  const { page, ctx, errs } = await open('/');
  for (const key of ['projects', 'experience', 'work']) {
    await page.click('.mast a[href="#' + key + '"]');
    if (!await page.isVisible('#' + key) || await page.locator('.panels > :visible').count() !== 1
      || await page.getAttribute('.mast a[aria-current]', 'href') !== '#' + key) return key;
  }
  await page.goBack();
  await page.waitForSelector('#experience:visible', {timeout: 2500});
  await page.goto(BASE + '/#projects');
  await page.reload();
  const direct = await page.isVisible('#projects') && await page.isVisible('.mast .avatar');
  await ctx.close();
  return direct && !errs.length || 'view or history failed ' + errs;
});

await t('research roadmap has stable links, mobile filters and standalone prompts', async () => {
  const { page, ctx, errs } = await open('/research/');
  try {
    await page.setViewportSize({ width: 375, height: 812 });
    const links = page.locator('.entry a[href*="roadmap/"]');
    if (await links.count() !== 7) return 'missing project question links';
    await page.locator('.entry a[href="roadmap/?topic=D"]').click();
    await page.waitForSelector('#D01');
    if (await page.locator('.result').count() !== 10) return 'unexpected topic size';
    await page.locator('#D01 > summary').click();
    await page.locator('#D01 .prompt summary').click();
    const text = await page.locator('#D01 textarea').inputValue();
    if (!text.includes('D01') || !text.includes('https://') || !text.includes('Research question')) return 'incomplete prompt';
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) return 'roadmap overflows';
    const download = page.waitForEvent('download', {timeout: 5000});
    await page.locator('#D01 .actions button').last().click();
    const file = await download;
    if (file.suggestedFilename() !== 'D01.md' || readFileSync(await file.path(),'utf8').trim() !== text.trim()) return 'download mismatch';
    await page.click('#reset');
    await page.selectOption('#scope','desk');
    if (!(await page.textContent('#count')).includes('of 92 ')) return 'desk studies filter';
    await page.click('#next');
    if (!(await page.textContent('#count')).startsWith('11')) return 'next page missing';
    await page.fill('#keywords','G01');
    if (await page.locator('.result').count() !== 1 || !(await page.isVisible('#G01'))) return 'ID search failed';
    await page.goto(BASE + '/research/roadmap/#M10');
    await page.waitForSelector('#M10[open]');
    const valid = await page.evaluate(() =>
      questions.length === 120 && new Set(questions.map(q => q.id)).size === 120 &&
      Object.keys(researchTopics).length === 12 &&
      Object.keys(researchTopics).every(k => questions.filter(q => q.topic === k).length === 10) &&
      !/research\.joelmharvey\.com|\/me\/|MyOwnArc/i.test(JSON.stringify([questions, researchTopics]))
    );
    return (valid && !errs.length) || 'roadmap data or console error ' + errs;
  } finally {
    await ctx.close();
  }
});

await t('each study links to readable supporting material on mobile', async () => {
  const { page, ctx, errs } = await open('/research/');
  await page.setViewportSize({width: 375, height: 812});
  for (const slug of ['the-anatomy-of-suffering', 'when-dentistry-becomes-commerce', 'clinical-contact']) {
    await page.locator('#' + slug + ' a').click();
    const docs = await page.locator('.resources a').evaluateAll(links =>
      links.filter(a => a.origin === location.origin).map(a => a.href));
    if (!docs.length || !await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)) return slug;
    for (const url of docs) {
      const res = await ctx.request.get(url);
      if (!res.ok() || !(await res.body()).length) return url;
    }
    await page.goto(BASE + '/research/');
  }
  await ctx.close();
  return !errs.length || errs.join(', ');
});

await t('with reduced motion asked for, as on an iPhone in Low Power Mode, the headline still types out', async () => {
  const ctx = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const full = 'A headline long enough to watch it being typed out letter by letter';
  await page.route('**/watch.robinofloxley.com/**', (r) => r.fulfill({ status: 503, body: '' }));
  await page.route('**/showcase.json', (r) => r.fulfill({ status: 404, body: '' }));
  await page.route('**/news.joelmharvey.com/api/mine', (r) => r.fulfill({ status: 302, headers: { Location: 'https://auth.joelmharvey.com/' }, body: '' }));
  await page.route('**/news.joelmharvey.com/api/public', (r) => r.fulfill({ status: 200, contentType: 'application/json',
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
  const shortcut = await page.locator('#extra a[href="https://together.joelmharvey.com/"]').isVisible();
  await page.click('.mast a[href="#projects"]');
  const shinShown = await page.isVisible('a[data-app="together"]');
  const rel = await page.getAttribute('a[data-app="together"]', 'rel');
  return (JSON.stringify(got) === '["morse","together"]' && name === 'Morse <b>map</b>' && shortcut && shinShown && rel === 'nofollow' && errs.length === 0)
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
  const links = await page.$$eval('main a', (as) => as.map((a) => a.getAttribute('href')));
  const want = ['https://www.morganstanley.com', 'https://sre.google/workbook/table-of-contents/', 'https://kx.com/products/kdb/', 'https://joelmharvey.com/#projects', 'https://www.open.ac.uk', 'https://www.dhamma.org', '/italian/'];
  const n4 = /JLPT N4/.test(await page.textContent('main'));
  const ok = want.every((w) => links.includes(w)) && links.every((h) => /^(https:\/\/|mailto:|\/)/.test(h)) && n4;
  return draft && jobs >= 7 && ok && errs.length === 0 || `draft=${draft} jobs=${jobs} links=${links} n4=${n4} errors=${errs}`;
});

await t('the printed résumé fits on one page of A4 or Letter, with the QR code', async () => {
  const { page, errs } = await open('/cv/');
  const onScreen = await page.locator('.print-qr').isVisible();
  await page.emulateMedia({ media: 'print' });
  const inPrint = await page.locator('.print-qr').isVisible();
  const counts = {};
  for (const format of ['A4', 'Letter']) {
    const pdf = await page.pdf({ format, preferCSSPageSize: true, printBackground: true });
    counts[format] = (pdf.toString('latin1').match(/\/Type\s*\/Page(?!s)/g) || []).length;
    if (process.env.CV_PDF_DIR) writeFileSync(`${process.env.CV_PDF_DIR}/cv-${format}.pdf`, pdf);
  }
  return !onScreen && inPrint && counts.A4 === 1 && counts.Letter === 1 && errs.length === 0
    || `onScreen=${onScreen} inPrint=${inPrint} pages=${JSON.stringify(counts)} errors=${errs}`;
});

// The personal copy's details live in this browser only; these are made up.
const SAMPLE = { phone: '+81 90-0000-0000', address: '1-2-3 Sample-cho\nMinato-ku, Tokyo 100-0000',
  photo: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" fill="#c9d3dd"/><circle cx="60" cy="48" r="22" fill="#7f93a6"/><ellipse cx="60" cy="112" rx="40" ry="32" fill="#7f93a6"/></svg>') };

await t('the public résumé keeps personal details off, even when this browser has them', async () => {
  const { page, errs, ctx } = await open('/cv/');
  const quiet = await page.locator('#mode').isHidden();
  await page.evaluate((d) => localStorage.setItem('jmh_cv_personal', JSON.stringify(d)), SAMPLE);
  await page.reload();
  const text = await page.textContent('main');
  const shown = await page.locator('#cv-photo').isVisible();
  const switchShown = await page.locator('#mode').isVisible();
  await ctx.close();
  const leaked = text.includes('90-0000');
  return quiet && !leaked && !shown && switchShown && errs.length === 0
    || `quiet=${quiet} leaked=${leaked} photo=${shown} switch=${switchShown} errors=${errs}`;
});

await t('the personal résumé saves details in this browser and still prints on one page', async () => {
  const { page, errs, ctx } = await open('/cv/#personal');
  await page.fill('#p-phone', SAMPLE.phone);
  await page.fill('#p-address', SAMPLE.address);
  await page.evaluate((d) => localStorage.setItem('jmh_cv_personal', JSON.stringify(d)), SAMPLE);
  await page.reload();
  const line = await page.textContent('#cv-personal');
  const lineOk = line === '+81 90-0000-0000 · 1-2-3 Sample-cho, Minato-ku, Tokyo 100-0000';
  const photo = await page.locator('#cv-photo').isVisible();
  await page.emulateMedia({ media: 'print' });
  const panelHidden = await page.locator('#personal-panel').isHidden();
  const counts = {};
  for (const format of ['A4', 'Letter']) {
    const pdf = await page.pdf({ format, preferCSSPageSize: true, printBackground: true });
    counts[format] = (pdf.toString('latin1').match(/\/Type\s*\/Page(?!s)/g) || []).length;
    if (process.env.CV_PDF_DIR) writeFileSync(`${process.env.CV_PDF_DIR}/cv-personal-sample-${format}.pdf`, pdf);
  }
  await page.emulateMedia({ media: 'screen' });
  await page.click('#mode button[data-mode="public"]');
  const backToPublic = await page.locator('#cv-photo').isHidden() && await page.locator('#cv-personal').isHidden();
  await ctx.close();
  return lineOk && photo && panelHidden && counts.A4 === 1 && counts.Letter === 1 && backToPublic && errs.length === 0
    || `line=${line} photo=${photo} panelHidden=${panelHidden} pages=${JSON.stringify(counts)} public=${backToPublic} errors=${errs}`;
});

await t('the research link is visible with a live or fallback showcase', async () => {
  for (const live of [undefined, { apps: [] }]) {
    const { page, ctx } = await open('/', { live });
    const link = page.locator('#work a[href="/research/"]');
    if (!(await link.isVisible())) { await ctx.close(); return 'research link hidden'; }
    await link.click();
    if (!(await page.getByRole('heading', { name: 'Research', exact: true }).isVisible())) {
      await ctx.close(); return 'research index did not load';
    }
    await ctx.close();
  }
  return true;
});

for (const [slug, name] of [
  ['when-treatment-becomes-risk', 'When Treatment Becomes Risk'],
  ['when-work-stops', 'When Work Stops'],
  ['talking-and-doing', 'Talking and Doing'],
  ['feelings-and-thoughts', 'Feelings and Thoughts'],
]) await t('the research project ' + name + ' is readable and all disclosures work on mobile', async () => {
  const { page, errs, ctx } = await open('/research/');
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole('region', { name, exact: true }).getByRole('link', { name: 'Explore the project' }).click();
  await page.waitForURL('**/research/' + slug + '/');
  const title = await page.getByRole('heading', { name, exact: true }).isVisible();
  const ids = ['evidence', 'references', 'methodology', 'diary', 'questions', 'corrections'];
  for (const id of ids) {
    const disclosure = page.locator('#' + id);
    await page.locator('.side a[href="#' + id + '"]').click();
    if (!(await disclosure.evaluate(d => d.open))) { await ctx.close(); return id + ' did not open'; }
    await disclosure.locator('summary').focus();
    await page.keyboard.press('Enter');
    if (await disclosure.evaluate(d => d.open)) { await ctx.close(); return id + ' did not close by keyboard'; }
    await page.goto(BASE + '/research/' + slug + '/');
  }
  const noOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  const referenceCount = await page.locator('#references a').count();
  const result = title && noOverflow && referenceCount >= 2 && errs.length === 0;
  await ctx.close();
  return result || 'research title, references, layout or console check failed';
});

await t('the second research article and its references are accessible', async () => {
  const { page, ctx, errs } = await open('/research/when-treatment-becomes-risk/');
  await page.getByRole('link', { name: 'Learning from the People We Could Not Save' }).click();
  const title = await page.getByRole('heading', { name: 'Learning from the People We Could Not Save' }).isVisible();
  await page.getByText('References', { exact: true }).click();
  const refs = await page.locator('details[open] a').count();
  await ctx.close();
  return title && refs === 3 && errs.length === 0 || 'article, references or console check failed';
});
await t('both research articles show where to find support', async () => {
  const { page, ctx } = await open('/research/when-treatment-becomes-risk/');
  const first = await page.locator('.note.support').innerText();
  await page.goto(BASE + '/research/when-treatment-becomes-risk/learning-from-the-people-we-could-not-save/');
  const second = await page.locator('.note.support').innerText();
  await ctx.close();
  const ok = (x) => /0800-300-8355/.test(x) && /116 123/.test(x);
  return (ok(first) && ok(second)) || `first=${first} second=${second}`;
});

await t('the signed-in home links to the separate research workspace', async () => {
  const { page, ctx } = await open('/me/', { unlocked: true });
  const visible = await page.getByRole('link', { name: /Research workspace/ }).isVisible();
  const href = await page.getByRole('link', { name: /Research workspace/ }).getAttribute('href');
  await ctx.close();
  return visible && href === '/me/research/' || 'private research link missing';
});
await browser.close();
if (fails.length) { console.error('FAIL\n' + fails.join('\n')); process.exit(1); }
console.log('home: all passed');
