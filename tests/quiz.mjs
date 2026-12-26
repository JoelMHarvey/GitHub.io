/* The Japanese and Italian quizzes, which share quiz-engine.js.
 *
 * Played through the page, as a person would: what is under test is the rules
 * of the game and, above all, that progress saved by an earlier visit is still
 * read and still written in the same place and shape. The browser's clock is
 * faked, so the timers are exact and nothing here waits for real seconds.
 *
 * Run:  node tests/quiz.mjs        (with a static server on :8901)
 */
import { chromium } from 'playwright';

const BASE = process.env.BASE || 'http://127.0.0.1:8901';
const browser = await chromium.launch();

const JA = 'ganbareNihongo.v1';
const IT = 'forzaItaliano.v1';

const fails = [];
const t = async (name, fn) => {
  try { const r = await fn(); if (r !== true) fails.push(`${name}: ${r}`); }
  catch (e) { fails.push(`${name}: threw ${e.message}`); }
};
const same = (got, want) =>
  JSON.stringify(got) === JSON.stringify(want) ? true : `got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`;

/** Opens a quiz with `saved` as the progress left by an earlier visit. */
async function open(path, { key, saved, voice = false } = {}) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await page.clock.install({ time: new Date('2026-01-01T09:00:00Z') });
  await page.addInitScript(({ key, saved, voice }) => {
    localStorage.setItem('jmh_gate', 'ed05301a98dd6a6b78a2fb3b599ced7a33312336c2cf24fdc6195df1cffdb04c');
    if (saved && !localStorage.getItem(key)) localStorage.setItem(key, saved);
    // Whether a machine has a Japanese voice must not decide the result.
    window.spoken = [];
    Object.defineProperty(window, 'speechSynthesis', { value: {
      getVoices: () => (voice ? [{ lang: 'en-GB' }, { lang: 'ja-JP' }] : []),
      speak: (u) => window.spoken.push(u.text),
      cancel: () => {},
    } });
    window.SpeechSynthesisUtterance = function (text) { this.text = text; };
  }, { key, saved, voice });
  await page.goto(BASE + path);
  await page.clock.pauseAt(new Date('2026-01-01T09:01:00Z'));
  const text = async (id) => (await page.textContent('#' + id)).trim();
  return {
    ctx, page, errs, text,
    click: (id) => page.click('#' + id),
    tick: (ms) => page.clock.runFor(ms),
    stored: () => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), key),
    screen: () => page.getAttribute('.screen.active', 'id'),
  };
}

/** Answers the question on screen, rightly or wrongly, from the page's own bank. */
async function answer(page, right) {
  await page.evaluate((right) => {
    const banks = typeof BANK !== 'undefined' ? [BANK] : [BANK_A1, BANK_A2];
    const all = banks.flatMap((b) => Object.values(b).flatMap((c) => c.qs));
    const bare = (el) => {
      const c = el.cloneNode(true);
      c.querySelectorAll('rt').forEach((r) => r.remove());
      return c.textContent;
    };
    const noReading = (s) => s.replace(/\[[^\]]+\]/g, '');
    const q = bare(document.getElementById('qText')).replace('____', '___');
    const buttons = [...document.querySelectorAll('.ans')];
    const options = buttons.map(bare);
    const known = all.find((x) => noReading(x[0]) === q && options.includes(noReading(x[1])));
    if (!known) throw new Error(`no such question in the bank: ${q}`);
    const i = options.indexOf(noReading(known[1]));
    buttons[right ? i : (i + 1) % buttons.length].click();
  }, right);
}

const pages = [
  { path: '/japanese/', key: JA, seconds: 15, best: (n) => n, extra: { listen: false } },
  { path: '/italian/', key: IT, seconds: 18, best: (n) => ({ a1: n, a2: 0 }), extra: { level: 'a1' } },
];

for (const { path, key, seconds, best, extra } of pages) {
  const q = await open(path, { key });

  await q.click('btnRound');
  await t(`${path} a round shows question 1 of 10`, async () => same(await q.text('qCount'), '1 / 10'));

  // Ten right answers at once: 100 each, 20 more for each in a row up to 5,
  // and 5 for each second left.
  for (let i = 0; i < 10; i++) { await answer(q.page, true); await q.tick(850); }
  const perfect = 1000 + 20 * (0 + 1 + 2 + 3 + 4 + 5 * 5) + 10 * seconds * 5;
  await t(`${path} a round ends after ten`, async () => same(await q.screen(), 'results'));
  await t(`${path} a perfect round scores ${perfect}`, async () => same(await q.text('finalScore'), String(perfect)));
  await t(`${path} it is a new record`, async () => await q.page.isVisible('#newBest') ? true : 'no record shown');
  await t(`${path} nothing to review`, async () =>
    await q.page.isVisible('#allGood') && !(await q.page.isVisible('#missWrap')) ? true : 'misses shown');
  await t(`${path} progress is saved in the shape earlier visits left`, async () => {
    const { cats, ...rest } = await q.stored();
    const n = Object.values(cats).reduce((a, c) => a + c.n, 0);
    return n === 10 ? same(rest, { best: best(perfect), answered: 10, correct: 10, ...extra }) : `${n} answers by topic`;
  });

  // Nine wrong and one left to run out.
  await q.click('btnAgain');
  for (let i = 0; i < 9; i++) { await answer(q.page, false); await q.tick(2100); }
  await q.tick(seconds * 1000 - 200);
  await t(`${path} the last question is still open just before time`, async () => same(await q.text('verdict'), ''));
  await q.tick(300);
  await t(`${path} then time runs out`, async () => (await q.text('verdict')).includes('⏰') ? true : await q.text('verdict'));
  await q.tick(2100);
  await t(`${path} every miss is listed for review`, async () => same(await q.page.locator('.miss').count(), 10));
  await t(`${path} a worse score leaves the record alone`, async () => same((await q.stored()).best, best(perfect)));

  await q.page.reload();
  await t(`${path} a later visit shows the record and the totals`, async () =>
    same([await q.text('bestScore'), await q.text('totalAnswered'), await q.text('lifetimeAcc')], [String(perfect), '20', '50%']));

  await q.click('btnSprint');
  await answer(q.page, true);
  await q.tick(59000);
  await t(`${path} a sprint is still going at 59 seconds`, async () => same(await q.screen(), 'game'));
  await q.tick(1200);
  await t(`${path} and over at 60`, async () => same(await q.screen(), 'results'));

  await q.click('btnHome');
  const chips = await q.page.locator('.chip').count();
  for (let i = 0; i < chips; i++) await q.page.locator('.chip').nth(i).click();
  await t(`${path} the last topic cannot be switched off`, async () => same(await q.page.locator('.chip.on').count(), 1));
  await t(`${path} the page raised no errors`, async () => q.errs.length === 0 ? true : q.errs.join(' | '));
  await q.ctx.close();
}

/* --- progress from an earlier visit ---------------------------------------- */

{
  const saved = JSON.stringify({ best: 900, answered: 40, correct: 20,
    cats: { souji: { ok: 1, n: 10 }, dougu: { ok: 9, n: 10 } }, listen: true });
  const q = await open('/japanese/', { key: JA, saved, voice: true });
  await t('Japanese: saved progress is read', async () =>
    same([await q.text('bestScore'), await q.text('totalAnswered'), await q.text('lifetimeAcc')], ['900', '40', '50%']));
  await t('Japanese: a weak topic is marked', async () => same(await q.page.locator('.chip.weak').count(), 1));
  await t('Japanese: listen-first is remembered', async () => await q.page.isChecked('#listenChk') ? true : 'unticked');

  // A stage direction has nothing to hear, so go on to a line that has.
  await q.click('btnKaiwa');
  await t('Japanese: a conversation is 12 lines', async () => same(await q.text('qCount'), '1 / 12'));
  for (let i = 0; i < 11 && !(await q.page.isVisible('#btnSpeak')); i++) {
    await q.page.locator('.ans').first().click();
    await q.tick(3200);
  }
  await t('Japanese: the line is spoken, not shown', async () => {
    const shown = await q.text('qText');
    const spoken = await q.page.evaluate(() => window.spoken.at(-1));
    return shown.includes('聞いてください') && spoken && !spoken.includes('[') ? true : `showed "${shown}", spoke "${spoken}"`;
  });
  await q.page.locator('.ans').first().click();
  await t('Japanese: answering shows the line and its English', async () =>
    !(await q.text('qText')).includes('聞いてください') && (await q.text('qTrans')).length > 0 ? true : 'still hidden');
  await q.ctx.close();
}

{
  // Before there were two levels, best was one number.
  const saved = JSON.stringify({ best: 700, answered: 9, correct: 3, cats: {} });
  const q = await open('/italian/', { key: IT, saved });
  await t('Italian: an old single record counts as A1', async () => same(await q.text('bestScore'), '700'));
  await q.click('lvlA2');
  await t('Italian: A2 has its own record', async () => same(await q.text('bestScore'), '0'));
  await t('Italian: both are saved', async () => same((await q.stored()).best, { a1: 700, a2: 0 }));
  await q.page.reload();
  await t('Italian: the level is remembered', async () =>
    (await q.page.getAttribute('#lvlA2', 'class')).includes('on') ? true : 'back on A1');
  await q.click('btnMarathon');
  await t('Italian: a marathon is 50 questions', async () => same(await q.text('qCount'), '1 / 50'));
  await q.ctx.close();
}

await browser.close();

console.log(`\nquiz: ${fails.length ? 'FAILED' : 'passed'}`);
if (fails.length) fails.forEach((f) => console.error('  ✗ ' + f));
process.exit(fails.length ? 1 : 0);
