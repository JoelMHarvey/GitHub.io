// All filtering and prompt preparation stays in the browser.
(() => {
  'use strict';
  const get = id => document.getElementById(id);
  const fields = ['keywords', 'topic', 'scope', 'sort'];
  const labels = ['Scientific value', 'Originality', 'Feasibility', 'Available evidence'];
  const scopes = {5:'Independent desk study', 4:'Supervised desk study',
    3:'Extra support needed', 2:'Research partner needed'};
  const workload = {
    5:'Allow 45–70 hours for an independent desk project. Include a spot check.',
    4:'Allow 70–100 hours with supervision. Pilot the coding and narrow the sample if needed.',
    3:'Limit student work to a review and pilot materials in 80–100 hours. Identify any need for translation, specialist review or approval and offer a desk-based alternative.',
    2:'Limit the student contribution to an evidence map and protocol in 40–60 hours. Identify the partners, data, approvals, sample justification and resources needed to proceed.'
  };
  const perPage = 10;
  let page = 1;
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const link = (title, url) => {
    const a = el('a', '', title);
    a.href = url;
    return a;
  };

  function promptFor(item) {
    const topic = researchTopics[item.topic];
    return [
      'Run Deep Research on ' + topic.name + ' (' + item.id + '). Write in plain British English for a student and an academic supervisor.',
      'Research question\n' + item.question,
      'Why investigate it?\n' + item.why + ' ' + topic.context,
      'Check for duplication\nStart with the sources below. Verify their relevance and check newer citations, corrections and contrary evidence. Find up to three close studies, protocols or audits. Compare population, dates, outcome, comparator and unit of analysis. If the precise question is answered, explain the match and propose a narrower extension that would change a decision.',
      item.refs.map(([name, url]) => name + ' — ' + url).join('\n'),
      'Search strategy\nSearch from inception through the actual search date. Prioritise ' + topic.search + '. Adapt these additional concepts into separate synonym groups as appropriate — ' + item.terms + '. Use original and local-language sources where relevant. Record exact strings, dates, counts observed, exclusions, inaccessible material and duplicate reports. Label abstract-only and unpublished evidence.',
      'Proposed investigation\n' + item.method,
      'Analysis\nDefine eligibility, the unit of analysis, the main measure, its denominator and how to handle missing information. Treat proposed sample limits as planning estimates. Specify an independent check and a result that would challenge the premise. Report uncertainty for numerical results, negative cases in qualitative work and assumptions in simulations. Keep official standards separate from observed practice.',
      'Feasibility and ethics\n' + topic.safety + ' ' + workload[item.ratings[2]] + ' Use only publicly available or legitimately accessible evidence. Do not recruit or contact anyone. Do not assume access to individual records or ethical approval. If data are unavailable, provide a blank extraction form and a clearly labelled example.',
      'Deliverable\nRecommend whether to proceed, revise or retire the question. Include a claim-by-source table with design, sample, limitations, conflicts and confidence. Provide the requested output, a short protocol, timetable, stopping rule, search log and verified references with stable URLs or DOIs. Separate evidence from proposed analyses and explain what a negative finding would change.'
    ].join('\n\n');
  }

  function entry(item) {
    const topic = researchTopics[item.topic];
    const row = el('details', 'result');
    row.id = item.id;
    const summary = el('summary');
    const title = el('span', 'q-title');
    title.append(el('span','topic-name', topic.name + (item.topic === 'G' ? ' · Study design' : topic.link ? '' : ' · Further idea')),
      el('strong', '', item.question), el('span', 'scope', scopes[item.ratings[2]]));
    const score = el('span', 'score', item.score);
    score.append(el('small', '', ' / 100'));
    summary.append(el('span', 'key', item.id), title, score);
    const body = el('div','answer');
    const ratings = el('ul','ratings');
    item.ratings.forEach((n,i) => ratings.append(el('li','',labels[i] + '  ' + n + '/5')));
    body.append(ratings,el('h3','','Why it matters'),el('p','',item.why),
      el('h3','','Suggested method'),el('p','', item.method),el('h3','','Starting sources'));
    const sources = el('div','sources');
    item.refs.forEach(([text,url]) => sources.append(link(text,url)));
    if (topic.link) sources.append(link('Read the project',topic.link));
    sources.append(link('Link to ' + item.id,'./#' + item.id));
    const actions = el('div','actions');
    const copy = el('button','primary','Copy research prompt');
    const save = el('button','','Save .md');
    const status = el('span','message');
    status.setAttribute('role','status');
    const prompt = el('details','prompt');
    const text = el('textarea');
    text.readOnly = true;
    text.setAttribute('aria-label',item.id + ' Deep Research prompt');
    text.value = promptFor(item);
    prompt.append(el('summary','','Read the complete prompt'),text);
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(text.value);
        status.textContent = 'Prompt copied';
      } catch {
        prompt.open = true;
        text.focus();
        text.select();
        status.textContent = 'Text selected. Use Copy on your device.';
      }
    };
    save.onclick = () => {
      const url = URL.createObjectURL(new Blob([text.value + '\n'],{type:'text/markdown;charset=utf-8'}));
      const a = link('Download',url);
      a.download = item.id + '.md';
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    };
    actions.append(copy, save, status);
    body.append(sources, actions, prompt);
    row.append(summary, body);
    return row;
  }

  function render(target) {
    const [query, topic, scope, sort] = fields.map(id => get(id).value);
    const terms = query.toLowerCase().trim().split(/\s+/);
    const matches = questions.filter(q => {
      if (topic && topic !== q.topic) return false;
      if (scope && (scope === 'desk' ? q.ratings[2] < 4 : q.ratings[2] !== Number(scope))) return false;
      const haystack = [q.id, researchTopics[q.topic].name, q.question, q.method, q.why, q.terms].join(' ').toLowerCase();
      return terms.every(t => haystack.includes(t));
    });
    if (sort === 'id') matches.sort((a,b) => a.id.localeCompare(b.id));
    else if (sort) matches.sort((a,b) => b.ratings[sort] - a.ratings[sort]);
    const pages = Math.ceil(matches.length / perPage);
    const index = matches.findIndex(q => q.id === target);
    if (index >= 0) page = Math.floor(index / perPage) + 1;
    page = Math.max(1,Math.min(page,pages));
    const start = (page - 1) * perPage;
    const shown = matches.slice(start,start + perPage);
    get('results').replaceChildren(...shown.map(entry));
    get('count').textContent = matches.length ?
      (start + 1) + '–' + (start + shown.length) + ' of ' + matches.length + (matches.length === 1 ? ' question' : ' questions') :
      'No matches. Try a different keyword or clear the filters.';
    get('reset').hidden = !fields.some(id => get(id).value);
    get('pager').hidden = pages <= 1;
    get('prev').disabled = page === 1;
    get('next').disabled = page >= pages;
    get('position').textContent = 'Page ' + page + ' of ' + pages;
    if (index >= 0) {
      get(target).open = true;
      get(target).scrollIntoView();
    }
  }

  function update(change = 0) {
    page = change ? page + change : 1;
    render();
    const url = new URL(location.pathname, location.origin);
    fields.forEach(id => { if (get(id).value) url.searchParams.set(id,get(id).value); });
    if (page > 1) url.searchParams.set('page', page);
    history.replaceState(null,'',url);
    if (change) {
      get('results').focus({preventScroll:true});
      get('count').scrollIntoView();
    }
  }

  function restore() {
    const params = new URLSearchParams(location.search);
    fields.forEach(id => { get(id).value = params.get(id) || ''; });
    page = parseInt(params.get('page'),10) || 1;
    const target = location.hash.slice(1).toUpperCase();
    if (questions.some(q => q.id === target)) fields.forEach(id => { get(id).value = ''; });
    render(target);
  }
  get('filters').hidden = false;
  get('filters').onsubmit = event => event.preventDefault();
  get('filters').oninput = () => update();
  get('reset').onclick = () => {
    fields.forEach(id => { get(id).value = ''; });
    update();
    get('keywords').focus();
  };
  get('prev').onclick = () => update(-1);
  get('next').onclick = () => update(1);
  window.addEventListener('popstate', restore);
  restore();
})();
