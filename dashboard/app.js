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

  // The farm plan: category, chain, TVL and age pick the action, the capital, the hold and every cost.
  // No protocol is treated as special.
  function plan(row) {
    var action, capital, hold, risk, effort;
    if (row.category === 'lending' || row.category === 'dex') { action = 'Supply a two-sided position, keep the pool balanced'; capital = 2500; hold = 21; risk = 'medium'; effort = 'an hour a week'; }
    else if (row.category === 'bridge' || row.category === 'infra') { action = 'Bridge a small amount and hold it, chase the volume quest'; capital = 750; hold = 30; risk = 'low'; effort = 'set and forget'; }
    else if (row.category === 'restaking' || row.category === 'staking') { action = 'Stake from a cold address, never move the position mid-epoch'; capital = 1500; hold = 45; risk = 'medium'; effort = 'twenty minutes once'; }
    else { action = 'Test the product on testnet, then a small mainnet position'; capital = 500; hold = 14; risk = 'high'; effort = 'two evenings'; }
    if (row.chain === 'solana') capital = Math.round(capital * 0.7);
    if (row.tvl_usd >= 50e6) capital = Math.round(capital * 1.4);
    if (row.age_days !== null && row.age_days < 120) risk = risk === 'low' ? 'medium' : 'high';
    var gas = row.chain === 'ethereum' ? 45 : row.chain === 'solana' ? 2 : 8;
    var hours = effort === 'set and forget' ? 0.5 : effort === 'twenty minutes once' ? 0.34 : effort === 'an hour a week' ? hold / 7 : 4;
    return {
      action: action,
      capital_usd: capital,
      hold_days: hold,
      gas_usd: gas,
      hours: Math.round(hours * 10) / 10,
      risk: risk,
      cost_usd: capital + gas,
      net_usd: row.implied_value_usd - capital - gas,
      steps: [
        { text: action + ' on ' + row.chain + ', from a fresh address', cost_usd: 0, days: 0 },
        { text: 'Fund it with ' + usd(capital) + ' and bridge ' + usd(gas) + ' for gas', cost_usd: gas, days: 1 },
        { text: 'Hold ' + hold + ' days, claim anything the quest asks', cost_usd: 0, days: hold },
        { text: 'Withdraw in one go and keep the address for the next snapshot', cost_usd: row.chain === 'ethereum' ? gas * 2 : gas, days: 2 }
      ]
    };
  }

  function passes(row) {
    if (view.tab === 'pre-token' && !row.pre_token) return false;
    if (view.tab === 'live' && row.pre_token) return false;
    if (view.category !== 'all' && row.category !== view.category) return false;
    if (view.chain !== 'all' && row.chain !== view.chain) return false;
    if (view.q) {
      var hay = (row.name + ' ' + row.slug + ' ' + row.category + ' ' + row.chain).toLowerCase();
      if (hay.indexOf(view.q) === 0 ? false : hay.indexOf(view.q) < 0) return false;
    }
    return true;
  }

  function compare(a, b) {
    var d = view.dir;
    switch (view.sort) {
      case 'name': return d * a.name.localeCompare(b.name);
      case 'tvl': return d * (a.tvl_usd - b.tvl_usd);
      case 'age': return d * ((a.age_days || 0) - (b.age_days || 0));
      default: return d * (live(a) - live(b));
    }
  }

  function rowFor(row, rank) {
    var shown = live(row);
    return node('tr', { class: row.slug === view.open ? 'is-open' : null, onclick: function () { view.open = view.open === row.slug ? null : row.slug; render(); } },
      node('td', { class: 'rank', text: String(rank) }),
      node('td', { class: 'name' },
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
    var p = plan(row);
    return node('section', { class: 'detail' },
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
      node('h3', { text: 'Farm plan' }),
      node('p', { class: 'plan-head', text: p.action + ' · ' + usd(p.capital_usd) + ' · ' + p.hold_days + ' days · risk ' + p.risk }),
      node('ol', { class: 'steps' }, p.steps.map(function (s) {
        return node('li', null, node('span', { class: 's', text: s.text }), node('span', { class: 'c', text: usd(s.cost_usd) + ' · ' + s.days + 'd' }));
      })),
      node('div', { class: 'totals' },
        node('span', { text: 'cost ' + usd(p.cost_usd) }),
        node('span', { text: 'net ' + usd(p.net_usd) }),
        node('span', { text: p.hours + ' hours' })));
  }

  function render() {
    var rows = FLAT.rows.filter(passes).sort(compare);
    mount.innerHTML = '';
    mount.appendChild(node('div', { class: 'tabs' },
      ['pre-token', 'live', 'all'].map(function (t) {
        return node('button', { class: 'tab' + (view.tab === t ? ' on' : ''), text: t, onclick: function () { view.tab = t; render(); } });
      })));
    mount.appendChild(node('table', { class: 'board' },
      node('thead', null, node('tr', null,
        ['#', 'protocol', 'value', 'ranked', 'pressure', 'viability', 'traction', 'chain', 'age'].map(function (h, i) {
          var key = ['', 'name', '', 'score', '', '', '', '', 'age'][i];
          return node('th', { class: i >= 2 ? 'num' : null, text: h, onclick: key ? function () { view.dir = view.sort === key ? -view.dir : -1; view.sort = key; render(); } : null });
        }))),
      node('tbody', null, rows.map(function (r, i) { return rowFor(r, i + 1); }))));
    var open = FLAT.rows.filter(function (r) { return r.slug === view.open; })[0];
    if (open) mount.appendChild(renderDetail(open));
    mount.appendChild(node('p', { class: 'foot', text: rows.length + ' of ' + FLAT.rows.length + ' protocols · snapshot ' + FLAT.as_of }));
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

  gear();
  render();
})();
