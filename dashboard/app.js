// Token Radar's board page: rank table, per-protocol panel, factor sandbox and filters over window.RADAR,
// the dataset main.ts writes into data.js. No framework, no network, no state outside this file.
(function () {
  'use strict';

  var FLAT = window.RADAR;
  if (!FLAT) return;
  var mount = document.getElementById('board');
  var view = { q: '', category: 'all', chain: 'all', tab: 'pre-token', sort: 'score', dir: -1, open: null, gear: { unit: 1, pressure: 1, viability: 1, traction: 1, maturity: 1 } };

  var money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

  function usd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return money.format(n);
  }
  function pct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function age(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function mult(n) { return 'x' + Number(n).toFixed(2); }

  // The page recomputes the row's own number from its factors and the sandbox, so the arithmetic the rank
  // rests on is on screen and any factor can be moved by hand.
  function live(row) {
    var g = view.gear;
    return Math.max(1, Math.round(row.implied_value_usd * g.unit * Math.pow(row.pressure, g.pressure) * Math.pow(row.viability, g.viability) * Math.pow(row.traction, g.traction) * Math.pow(row.maturity, g.maturity)));
  }

  function node(tag, attrs) {
    var n = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (k === 'class') n.className = v;
        else if (k === 'text') n.textContent = v;
        else if (k === 'html') n.innerHTML = v;
        else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), v);
        else if (v !== null && v !== undefined) n.setAttribute(k, v);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c === null || c === undefined) continue;
      if (Array.isArray(c)) c.forEach(function (x) { if (x) n.appendChild(x); });
      else if (typeof c === 'string') n.appendChild(document.createTextNode(c));
      else n.appendChild(c);
    }
    return n;
  }

  // The farm plan comes from lib/plan.ts with the row: the page never derives it itself, so the code the
  // board was built with and the plan a reader sees cannot drift.

  function passes(row) {
    if (view.tab === 'pre-token' && !row.pre_token) return false;
    if (view.tab === 'live' && row.pre_token) return false;
    if (view.category !== 'all' && row.category !== view.category) return false;
    if (view.chain !== 'all' && row.chain !== view.chain) return false;
    if (view.q) {
      var hay = (row.name + ' ' + row.slug + ' ' + row.category + ' ' + row.chain).toLowerCase();
      if (hay.indexOf(view.q) < 0) return false;
    }
    return true;
  }

  function compare(a, b) {
    var d = view.dir;
    switch (view.sort) {
      case 'name': return d * a.name.localeCompare(b.name);
      case 'tvl': return d * (a.tvl_usd - b.tvl_usd);
      case 'age': return d * ((a.age_days || 0) - (b.age_days || 0));
      case 'chain': return d * a.chain.localeCompare(b.chain);
      case 'pressure': return d * (a.pressure - b.pressure);
      case 'viability': return d * (a.viability - b.viability);
      case 'traction': return d * (a.traction - b.traction);
      default: return d * (live(a) - live(b));
    }
  }

  function rowFor(row, rank) {
    var shown = live(row);
    return node('tr', { class: row.slug === view.open ? 'is-open' : null, onclick: function () { view.open = view.open === row.slug ? null : row.slug; render(); } },
      node('td', { class: 'rank', text: String(rank) }),
      node('td', { class: 'name c-name' },
        node('span', { class: 'title', text: row.name }),
        node('span', { class: 'slug', text: row.slug }),
        row.pre_token ? node('span', { class: 'tag', text: 'pre-token' }) : node('span', { class: 'tag tag-live', text: 'live' })),
      node('td', { class: 'num', text: usd(row.implied_value_usd) }),
      node('td', { class: 'num', text: usd(shown) }),
      node('td', { class: 'num', text: mult(row.pressure) }),
      node('td', { class: 'num', text: mult(row.viability) }),
      node('td', { class: 'num', text: mult(row.traction) }),
      node('td', { class: 'dim', text: row.chain }),
      node('td', { class: 'dim', text: age(row.age_days) }));
  }

  function renderDetail(row) {
    var p = row.plan;
    return node('section', { class: 'detail', onclick: function (e) { if (e.target === e.currentTarget) { view.open = null; render(); } } }, node('div', { class: 'detail-scroll' },
      node('h2', { text: row.name + ' · ' + row.slug }),
      node('p', { class: 'lede', text: row.summary || 'No summary in the snapshot.' }),
      node('div', { class: 'grid' },
        node('div', { class: 'cell' }, node('span', { class: 'k', text: 'implied value' }), node('span', { class: 'v', text: usd(row.implied_value_usd) })),
        node('div', { class: 'cell' }, node('span', { class: 'k', text: 'ranked value' }), node('span', { class: 'v', text: usd(live(row)) })),
        node('div', { class: 'cell' }, node('span', { class: 'k', text: 'TVL' }), node('span', { class: 'v', text: usd(row.tvl_usd) })),
        node('div', { class: 'cell' }, node('span', { class: 'k', text: 'pressure' }), node('span', { class: 'v', text: mult(row.pressure) })),
        node('div', { class: 'cell' }, node('span', { class: 'k', text: 'viability' }), node('span', { class: 'v', text: mult(row.viability) })),
        node('div', { class: 'cell' }, node('span', { class: 'k', text: 'traction' }), node('span', { class: 'v', text: mult(row.traction) })),
        node('div', { class: 'cell' }, node('span', { class: 'k', text: 'maturity' }), node('span', { class: 'v', text: mult(row.maturity) })),
        node('div', { class: 'cell' }, node('span', { class: 'k', text: 'age' }), node('span', { class: 'v', text: age(row.age_days) }))),
      row.factors ? node('ul', { class: 'factors' }, Object.keys(row.factors).map(function (k) {
        return node('li', null, node('b', { text: k + ': ' }), String(row.factors[k]));
      })) : null,
      node('h3', { class: 'plan-title', text: 'Farm plan' }),
      node('p', { class: 'plan-note', text: 'What to do, in order, from a fresh address. Costs and days are per step.' }),
      node('p', { class: 'plan-head', text: p.action + ' · ' + usd(p.capital_usd) + ' · ' + p.hold_days + ' days · risk ' + p.risk }),
      node('ol', { class: 'steps' }, p.steps.map(function (s) {
        return node('li', null, node('span', { class: 's', text: s.text }), node('span', { class: 'c', text: usd(s.cost_usd) + ' · ' + s.days + 'd' + (s.label ? ' · ' + s.label : '') }));
      })),
      node('div', { class: 'totals' },
        node('span', { text: 'cost ' + usd(p.cost_usd) }),
        node('span', { text: 'net ' + usd(p.net_usd) }),
        node('span', { text: p.hours + ' hours' }))));
  }

  function render() {
    if (mount.isConnected === false) document.body.classList.remove('detail-open');
    var rows = FLAT.rows.filter(passes).sort(compare);
    mount.innerHTML = '';
    mount.appendChild(node('div', { class: 'tabs' },
      ['pre-token', 'live', 'all'].map(function (t) {
        return node('button', { class: 'tab' + (view.tab === t ? ' on' : ''), text: t, onclick: function () { view.tab = t; render(); } });
      })));
    mount.appendChild(node('div', { class: 'table-wrap' }, node('table', { class: 'board' },
      node('colgroup', null,
        node('col', { class: 'c-rank' }), node('col', { class: 'c-name' }), node('col', { class: 'c-num' }),
        node('col', { class: 'c-num' }), node('col', { class: 'c-num' }), node('col', { class: 'c-num' }),
        node('col', { class: 'c-num' }), node('col' ), node('col', { class: 'c-num' })),
      node('thead', null, node('tr', null,
        ['#', 'protocol', 'value', 'ranked', 'pressure', 'viability', 'traction', 'chain', 'age'].map(function (h, i) {
          var key = ['', 'name', 'score', 'score', 'pressure', 'viability', 'traction', 'chain', 'age'][i];
          var arrow = key && view.sort === key ? (view.dir < 0 ? ' v' : ' ^') : '';
          return node('th', { class: i >= 2 ? 'num' : null, text: h + arrow, onclick: key ? function () { view.dir = view.sort === key ? -view.dir : -1; view.sort = key; if (sort) sort.value = key === 'score' ? 'score' : view.sort; render(); } : null });
        }))),
      node('tbody', null, rows.map(function (r, i) { return rowFor(r, i + 1); })))));
    if (!rows.length) {
      mount.appendChild(node('div', { class: 'empty' },
        node('p', { text: 'Nothing matches ' + [view.q && '"' + view.q + '"', view.category !== 'all' && view.category, view.chain !== 'all' && view.chain].filter(Boolean).join(' + ') + ' in the ' + view.tab + ' rows.' }),
        node('button', { class: 'button', text: 'clear the filters', onclick: function () { clear(); } })));
    }
    var open = FLAT.rows.filter(function (r) { return r.slug === view.open; })[0];
    document.body.classList.toggle('detail-open', !!open);
    if (open) mount.appendChild(renderDetail(open));
    mount.appendChild(node('p', { class: 'foot', text: rows.length + ' of ' + FLAT.rows.length + ' protocols · snapshot ' + FLAT.as_of }));
  }

  function clear() {
    view.q = ''; view.category = 'all'; view.chain = 'all'; view.sort = 'score'; view.dir = -1; view.open = null;
    if (search) search.value = '';
    if (cat) cat.value = 'all';
    if (chain) chain.value = 'all';
    var sort = document.getElementById('sort');
    if (sort) sort.value = 'score';
    render();
  }

  function gear() {
    var wrap = document.getElementById('sandbox');
    if (!wrap) return;
    wrap.innerHTML = '';
    Object.keys(view.gear).forEach(function (k) {
      var out = node('output', { text: mult(view.gear[k]) });
      wrap.appendChild(node('label', { class: 'knob' },
        node('span', { text: k }), 
        node('input', { type: 'range', min: 0.2, max: 3, step: 0.05, value: view.gear[k], oninput: function (e) { view.gear[k] = Number(e.target.value); out.textContent = mult(view.gear[k]); render(); } }),
        out));
    });
    wrap.appendChild(node('button', { class: 'reset', text: 'reset', onclick: function () { Object.keys(view.gear).forEach(function (k) { view.gear[k] = 1; }); gear(); render(); } }));
  }

  var search = document.getElementById('q');
  if (search) search.addEventListener('input', function (e) { view.q = e.target.value.trim().toLowerCase(); render(); });
  var cat = document.getElementById('category');
  if (cat) cat.addEventListener('change', function (e) { view.category = e.target.value; render(); });
  var chain = document.getElementById('chain');
  if (chain) chain.addEventListener('change', function (e) { view.chain = e.target.value; render(); });
  var sort = document.getElementById('sort');
  if (sort) sort.addEventListener('change', function (e) { view.sort = e.target.value; render(); });

  gear();
  render();
})();
