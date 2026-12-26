// The quiz engine behind /japanese/ and /italian/. Each page loads this file,
// then its own quiz.js, which holds the questions and calls startQuiz(config).
// The page supplies the markup; the engine finds its parts by id.
//
// config:
//   storageKey  the localStorage key. Changing it loses everyone's progress.
//   bank        { category: { label, qs } }, for a page with one level
//   levels      { name: { bank, button, subline } }, for a page with several
//   modes       { name: { button, questions, seconds } } or
//               { name: { button, sprint: true } }; a mode may bring its own deck()
//   words       { timeUp, praise, oops }
//   stackOver   answers longer than this are stacked instead of set in a grid
//   labels      names for categories that are in a mode's deck but not in a bank
//   markup      question text to HTML; plain: question text to what is read out
//   voice       { lang, rate, hidden }: read conversation lines aloud
//
// A question in a bank is [question (___ = blank), correct, [wrong options],
// note, English shown with it]. A deck() returns items of the same parts by
// name; one with conversation: true is a spoken line. Its English waits for
// the answer, it can be heard, and it stays up longer.
function startQuiz(config) {
  const { words, modes, levels, voice } = config;
  const markup = config.markup || (s => s);
  const plain = config.plain || (s => s);
  const $ = id => document.getElementById(id);
  const levelNames = levels ? Object.keys(levels) : [];

  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  function pick(a) { return a[Math.floor(Math.random() * a.length)]; }

  // ================= STATE & STORAGE =================
  function bestPerLevel(first) {
    return Object.fromEntries(levelNames.map((l, i) => [l, i === 0 ? first : 0]));
  }
  let store = { best: levels ? bestPerLevel(0) : 0, answered: 0, correct: 0, cats: {} };
  if (voice) store.listen = false;
  if (levels) store.level = levelNames[0];
  try { const s = JSON.parse(localStorage.getItem(config.storageKey)); if (s && typeof s === "object") store = Object.assign(store, s); } catch (e) {}
  if (levels) {
    // Saves from before a page had levels hold one number, the first level's.
    if (typeof store.best === "number") store.best = bestPerLevel(store.best);
    if (!store.level || !levels[store.level]) store.level = levelNames[0];
  }
  function save() { try { localStorage.setItem(config.storageKey, JSON.stringify(store)); } catch (e) {} }
  function bestScore() { return levels ? store.best[store.level] || 0 : store.best; }
  function setBestScore(n) { if (levels) store.best[store.level] = n; else store.best = n; }

  const selectedByLevel = {};
  levelNames.forEach(l => { selectedByLevel[l] = new Set(Object.keys(levels[l].bank)); });
  let bank = levels ? levels[store.level].bank : config.bank;
  let selected = levels ? selectedByLevel[store.level] : new Set(Object.keys(bank));
  let modeName = null;
  let mode = null;
  let game = null;
  let tickHandle = null;
  let curItem = null;

  function setLevel(l) {
    store.level = l;
    bank = levels[l].bank;
    selected = selectedByLevel[l];
    save();
    renderHome();
  }
  function labelOf(k) { return bank[k] ? bank[k].label : ((config.labels || {})[k] || k); }

  // ================= VOICE =================
  let speaker = null; // the browser's voice for this language, when it has one
  function findVoice() {
    speaker = speechSynthesis.getVoices()
      .find(v => v.lang && v.lang.replace("_", "-").startsWith(voice.lang.split("-")[0])) || null;
    $("listenRow").classList.toggle("available", !!speaker);
  }
  function speak(txt) {
    if (!speaker) return;
    const u = new SpeechSynthesisUtterance(plain(txt));
    u.lang = voice.lang;
    u.voice = speaker;
    u.rate = voice.rate;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  }

  // ================= HOME =================
  function catAccuracy(k) {
    const c = store.cats[k];
    if (!c || c.n < 3) return null;
    return Math.round(100 * c.ok / c.n);
  }
  function renderHome() {
    if (levels) {
      levelNames.forEach(l => $(levels[l].button).classList.toggle("on", l === store.level));
      // vibecheck-ignore-next-line: innerhtml-assignment — static strings from the page's own quiz.js
      $("subLine").innerHTML = levels[store.level].subline;
    }
    $("bestScore").textContent = bestScore();
    $("totalAnswered").textContent = store.answered;
    $("lifetimeAcc").textContent = store.answered ? Math.round(100 * store.correct / store.answered) + "%" : "–";
    if (voice) $("listenChk").checked = !!store.listen;
    const wrap = $("chips");
    wrap.innerHTML = "";
    Object.keys(bank).forEach(k => {
      const b = document.createElement("button");
      const acc = catAccuracy(k);
      b.className = "chip" + (selected.has(k) ? " on" : "") + (acc !== null && acc < 70 ? " weak" : "");
      // vibecheck-ignore-next-line: innerhtml-assignment — quiz text from the page's own quiz.js
      b.innerHTML = bank[k].label + (acc !== null ? `<span class="pct">${acc}%</span>` : "");
      b.onclick = () => {
        if (selected.has(k)) { if (selected.size > 1) selected.delete(k); }
        else selected.add(k);
        renderHome();
      };
      wrap.appendChild(b);
    });
  }

  function show(id) {
    document.querySelectorAll(".screen").forEach(s => s.classList.remove("active"));
    $(id).classList.add("active");
    window.scrollTo(0, 0);
  }

  // ================= GAME ENGINE =================
  function bankDeck(keys) {
    const deck = [];
    keys.forEach(k => bank[k].qs.forEach(q => deck.push({ cat: k, q: q[0], a: q[1], wrong: q[2], note: q[3], en: q[4] })));
    return deck;
  }

  function startGame(name, keys) {
    modeName = name;
    mode = modes[name];
    const limit = mode.sprint ? Infinity : mode.questions;
    game = {
      deck: shuffle(mode.deck ? mode.deck() : bankDeck(keys && keys.length ? keys : [...selected])),
      i: 0, score: 0, streak: 0, best: 0,
      hits: 0, tries: 0, misses: [], perCat: {},
      limit,
      endAt: mode.sprint ? Date.now() + 60000 : null,
      qStart: 0, locked: false,
    };
    show("game");
    nextQ();
    if (mode.sprint) runSprintTimer();
  }

  function runSprintTimer() {
    clearInterval(tickHandle);
    tickHandle = setInterval(() => {
      if (!game || game.endAt === null) return clearInterval(tickHandle);
      const left = game.endAt - Date.now();
      const bar = $("timerBar");
      bar.style.width = Math.max(0, 100 * left / 60000) + "%";
      bar.classList.toggle("hurry", left < 12000);
      if (left <= 0) { clearInterval(tickHandle); finish(); }
    }, 100);
  }

  function runQuestionTimer() {
    clearInterval(tickHandle);
    const DUR = mode.seconds * 1000;
    game.qStart = Date.now();
    tickHandle = setInterval(() => {
      if (!game || game.locked) return;
      const left = DUR - (Date.now() - game.qStart);
      const bar = $("timerBar");
      bar.style.width = Math.max(0, 100 * left / DUR) + "%";
      bar.classList.toggle("hurry", left < 5000);
      if (left <= 0) { clearInterval(tickHandle); answer(null); }
    }, 80);
  }

  // "—" marks a question whose English would only repeat it.
  function quotedEnglish(item) { return item.en && item.en !== "—" ? "“" + item.en + "”" : ""; }

  function nextQ() {
    if (!game) return;
    if (game.i >= game.limit || game.i >= game.deck.length) return finish();
    game.locked = false;
    const item = curItem = game.deck[game.i];
    const canHear = item.conversation && !item.silent && !!speaker;
    const listening = canHear && store.listen;

    $("catLabel").textContent = item.label || bank[item.cat].label;

    const qt = $("qText");
    qt.classList.toggle("hiddenline", !!listening);
    if (listening) {
      qt.textContent = voice.hidden;
      speak(item.q);
    } else {
      // vibecheck-ignore-next-line: innerhtml-assignment — quiz text from the page's own quiz.js
      qt.innerHTML = markup(item.q).replace(/___/g, '<span class="blank">____</span>');
    }
    $("qTrans").textContent = item.conversation ? "" : quotedEnglish(item);
    $("qNote").textContent = item.prompt || "";
    if (voice) $("btnSpeak").classList.toggle("show", !!canHear);
    $("verdict").textContent = "";
    $("verdict").className = "verdict";
    $("qCount").textContent = !mode.sprint ? `${game.i + 1} / ${game.limit}` : `#${game.i + 1}`;

    const opts = shuffle([item.a, ...item.wrong]);
    const wrap = $("answers");
    wrap.innerHTML = "";
    wrap.className = "answers" + (opts.some(o => plain(o).length > config.stackOver) ? " stack" : "");
    opts.forEach(o => {
      const b = document.createElement("button");
      b.className = "ans";
      // vibecheck-ignore-next-line: innerhtml-assignment — quiz text from the page's own quiz.js
      b.innerHTML = markup(o);
      b.dataset.val = o;
      b.onclick = () => answer(o, b);
      wrap.appendChild(b);
    });
    updateHud();
    if (!mode.sprint) runQuestionTimer();
  }

  function updateHud() {
    $("scoreView").textContent = game.score;
    $("streakView").textContent = game.streak >= 2 ? "🔥×" + game.streak : "";
  }

  function answer(choice, btn) {
    if (!game || game.locked) return;
    game.locked = true;
    if (!mode.sprint) clearInterval(tickHandle);
    const item = game.deck[game.i];
    const right = choice === item.a;
    game.tries++;
    store.answered++;
    const pc = game.perCat[item.cat] = game.perCat[item.cat] || { ok: 0, n: 0 };
    const sc = store.cats[item.cat] = store.cats[item.cat] || { ok: 0, n: 0 };
    pc.n++; sc.n++;

    // Now show what was said, and what it means.
    if (item.conversation) {
      const qt = $("qText");
      qt.classList.remove("hiddenline");
      // vibecheck-ignore-next-line: innerhtml-assignment — quiz text from the page's own quiz.js
      qt.innerHTML = markup(item.q);
      $("qTrans").textContent = item.en ? item.en : "";
    }

    document.querySelectorAll(".ans").forEach(b => {
      b.disabled = true;
      if (b.dataset.val === item.a) b.classList.add(right ? "correct" : "reveal");
    });

    const v = $("verdict");
    if (right) {
      game.hits++; game.streak++; store.correct++; pc.ok++; sc.ok++;
      if (game.streak > game.best) game.best = game.streak;
      let pts = 100 + Math.min(game.streak - 1, 5) * 20;
      if (!mode.sprint) {
        const left = Math.max(0, mode.seconds * 1000 - (Date.now() - game.qStart));
        pts += Math.round(left / 1000) * 5;
      }
      game.score += pts;
      if (btn) btn.classList.add("correct");
      v.textContent = pick(words.praise) + " +" + pts;
      v.classList.add("good");
    } else {
      game.streak = 0;
      game.misses.push(item);
      if (btn) btn.classList.add("wrong");
      // vibecheck-ignore-next-line: innerhtml-assignment — quiz text from the page's own quiz.js
      v.innerHTML = (choice === null ? words.timeUp : pick(words.oops)) +
        `<span class="fix">→ <strong>${markup(item.a)}</strong>${item.note ? " · " + item.note : ""}</span>`;
      v.classList.add("bad");
    }
    save();
    updateHud();
    game.i++;
    const delay = right ? (item.conversation ? 1400 : 850) : (item.conversation ? 3200 : 2100);
    setTimeout(() => { if (game) { nextQ(); if (mode.sprint) runSprintTimer(); } }, delay);
  }

  function finish() {
    clearInterval(tickHandle);
    if (!game) return;
    const g = game;
    $("finalScore").textContent = g.score;
    const acc = g.tries ? Math.round(100 * g.hits / g.tries) : 0;
    $("finalAcc").textContent = `${g.hits} / ${g.tries} correct · ${acc}% · best streak 🔥×${g.best}`;
    const isBest = g.score > bestScore();
    if (isBest) { setBestScore(g.score); save(); }
    $("newBest").hidden = !isBest;

    const bars = $("catBars");
    bars.innerHTML = "";
    Object.keys(g.perCat).forEach(k => {
      const c = g.perCat[k];
      const p = Math.round(100 * c.ok / c.n);
      const row = document.createElement("div");
      row.className = "catbar";
      // vibecheck-ignore-next-line: innerhtml-assignment — quiz text from the page's own quiz.js
      row.innerHTML = `<span class="name">${labelOf(k)}</span>
      <span class="track"><span class="fill ${p >= 80 ? "" : p >= 50 ? "mid" : "low"}" style="width:${p}%"></span></span>
      <span class="val">${p}%</span>`;
      bars.appendChild(row);
    });

    const missList = $("missList");
    missList.innerHTML = "";
    $("missWrap").style.display = g.misses.length ? "" : "none";
    $("allGood").hidden = g.misses.length > 0;
    g.misses.forEach(m => {
      const d = document.createElement("div");
      d.className = "miss";
      const en = m.conversation ? m.en : quotedEnglish(m);
      // vibecheck-ignore-next-line: innerhtml-assignment — quiz text from the page's own quiz.js
      d.innerHTML = `<span class="mq">${markup(m.q).replace(/___/g, "____")}</span> → <span class="ma">${markup(m.a)}</span>` +
        (en ? `<span class="mn">${en}</span>` : "") +
        (m.note ? `<span class="mn">${m.note}</span>` : "");
      missList.appendChild(d);
    });

    game = null;
    show("results");
  }

  // ================= WIRING =================
  levelNames.forEach(l => { $(levels[l].button).onclick = () => setLevel(l); });
  Object.keys(modes).forEach(name => { $(modes[name].button).onclick = () => startGame(name); });
  $("btnWeak").onclick = () => {
    const ranked = Object.keys(bank)
      .map(k => ({ k, acc: catAccuracy(k) }))
      .filter(x => x.acc !== null)
      .sort((a, b) => a.acc - b.acc)
      .slice(0, 3)
      .map(x => x.k);
    startGame("round", ranked.length ? ranked : null);
  };
  const canSpeak = voice && "speechSynthesis" in window;
  if (voice) {
    $("btnSpeak").onclick = () => { if (curItem) speak(curItem.q); };
    $("listenChk").onchange = e => { store.listen = e.target.checked; save(); };
  }
  if (canSpeak) {
    findVoice();
    speechSynthesis.onvoiceschanged = findVoice;
  }
  $("btnQuit").onclick = () => { clearInterval(tickHandle); if (canSpeak) speechSynthesis.cancel(); game = null; renderHome(); show("home"); };
  $("btnAgain").onclick = () => startGame(modeName);
  $("btnHome").onclick = () => { renderHome(); show("home"); };

  renderHome();
}
