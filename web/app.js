/* ==========================================================================
   VOIDTAG — front controller
   Classic script, no modules. Works from file:// for design work, and from
   the Node server for the real thing. Every network call degrades honestly.
   ========================================================================== */
(function () {
  'use strict';

  /* ------------------------------------------------------------- helpers */
  const $  = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));
  const API = '';                       // same origin
  const DISCORD_INVITE = 'https://discord.gg/ZmWnzrQjsm';

  const state = {
    view: 'home',
    user: null,
    license: null,
    api: false,
    apiKnown: false,        /* has the health probe answered yet */
    preset: '4L',
    mode: 'random',
    lanes: 16,
    cats: new Set(['4l']),
    sort: 'default',
    polling: null,
    rails: ['ltc'],         /* ltc and/or paypal — painted from /api/plans */
    checkout: null,         /* the open invoice, while the checkout view is up */
    checkoutTimer: null,
    checkoutCountdown: null,
    checkoutPlan: null,
    checkoutRail: 'ltc',
    paypalReady: false,     /* a live PayPal receiver, not a sandbox page */
    railsSynced: false,     /* /api/plans has answered at least once */
  };

  const hasRail = name => state.rails.indexOf(name) !== -1;

  /* Every string that reaches innerHTML goes through this first. Usernames and
     Discord handles are user-controlled; a table cell is still a parsing
     context. */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));

  /* A sentence with a hole in it. The dictionary is keyed on the template, so
     the words around the value are translated and the value is not. */
  const tr = (en, vars) => {
    let s = window.I18N ? I18N.t(en) : en;
    Object.keys(vars || {}).forEach(k => { s = s.split('{' + k + '}').join(vars[k]); });
    return s;
  };

  /* Thousands separators follow the interface language: 11,881,376 in English
     is 11 881 376 in French. */
  const fmt = n => Number(n || 0).toLocaleString(
    window.I18N && I18N.lang === 'fr' ? 'fr-FR' : 'en-US'
  );

  /* --------------------------------------------------------- paypal art */
  let ppSeq = 0;

  const PP = {
    mark:
      '<svg class="mark-pp" viewBox="0 0 48 48" aria-hidden="true">' +
        '<path fill="#002991" d="M38.914 13.35c0 5.574-5.144 12.15-12.927 12.15H18.49l-.368 2.322L16.373 39H7.056l5.605-36h15.095c5.083 0 9.082 2.833 10.555 6.77a9.687 9.687 0 0 1 .603 3.58z"/>' +
        '<path fill="#60CDFF" d="M44.284 23.7A12.894 12.894 0 0 1 31.53 34.5h-5.206L24.157 48H14.89l1.483-9 1.75-11.178.367-2.322h7.497c7.773 0 12.927-6.576 12.927-12.15 3.825 1.974 6.055 5.963 5.37 10.35z"/>' +
        '<path fill="#008CFF" d="M38.914 13.35C37.31 12.511 35.365 12 33.248 12h-12.64L18.49 25.5h7.497c7.773 0 12.927-6.576 12.927-12.15z"/>' +
      '</svg>',

    /* Official wordmark, the two blues it ships with: "Pay" in #003087 and
       "Pal" in #009CE0. The gradient stops are hard, so the join is a colour
       change and not a fade. The id is unique per render because the button
       this sits in appears on every plan card. */
    get word() {
      const id = 'ppw' + (++ppSeq);
      return '<svg class="word-pp" viewBox="0 0 135 48" role="img" aria-label="PayPal">' +
        '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2="1" y2="0">' +
          '<stop offset="0" stop-color="#003087"/>' +
          '<stop offset=".566" stop-color="#003087"/>' +
          '<stop offset=".566" stop-color="#009CE0"/>' +
          '<stop offset="1" stop-color="#009CE0"/>' +
        '</linearGradient></defs>' +
        '<path fill="url(#' + id + ')" d="M133 2.02v32.83h-7.47V2.02H133zM122.78 13.1v21.81h-6.64v-1.88c-.84.82-1.8 1.44-2.86 1.88-1.07.46-2.23.7-3.47.7-1.56 0-3.01-.29-4.34-.87-1.33-.61-2.49-1.44-3.47-2.48-.99-1.05-1.77-2.27-2.35-3.66-.55-1.42-.82-2.95-.82-4.58s.27-3.14.82-4.53c.58-1.42 1.36-2.66 2.35-3.71a10.45 10.45 0 0 1 3.47-2.44c1.33-.61 2.78-.92 4.34-.92 1.24 0 2.4.23 3.47.7 1.07.44 2.03 1.06 2.86 1.88v-1.88h6.64v-.02zm-11.77 15.87c1.36 0 2.47-.46 3.34-1.4.9-.93 1.35-2.12 1.35-3.57 0-1.45-.45-2.65-1.35-3.57-.87-.93-1.99-1.4-3.34-1.4-1.35 0-2.49.46-3.39 1.4-.87.93-1.31 2.12-1.31 3.57 0 1.45.44 2.65 1.31 3.57.9.93 2.03 1.4 3.39 1.4zM88.17 2.02c1.97 0 3.65.28 5.04.83 1.39.55 2.56 1.32 3.52 2.31.98 1.02 1.75 2.18 2.3 3.49.55 1.31.82 2.72.82 4.23 0 1.51-.27 2.92-.82 4.23a11.15 11.15 0 0 1-2.3 3.49c-.95.99-2.13 1.76-3.52 2.31-1.39.55-3.07.83-5.04.83h-3.6V34.9h-7.6V2.02h11.2zm-1.09 14.96c1.02 0 1.79-.1 2.35-.31.58-.23 1.06-.53 1.43-.87.78-.73 1.17-1.7 1.17-2.92s-.39-2.19-1.17-2.92c-.38-.35-.85-.63-1.43-.83-.55-.23-1.33-.35-2.35-.35h-2.52v8.2h2.52zM48.97 13.1h8.25l5.6 10.46h.09L67.9 13.1h7.64L59.17 45.98h-7.6l7.47-15.04L48.97 13.1zm-1.47 0v21.81h-6.64v-1.88c-.84.82-1.8 1.44-2.86 1.88-1.07.46-2.23.7-3.47.7-1.56 0-3.01-.29-4.34-.87-1.33-.61-2.49-1.44-3.47-2.48-.99-1.05-1.77-2.27-2.35-3.66-.55-1.42-.82-2.95-.82-4.58s.27-3.14.82-4.53c.58-1.42 1.36-2.66 2.35-3.71a10.35 10.35 0 0 1 3.47-2.44c1.33-.61 2.78-.92 4.34-.92 1.24 0 2.4.23 3.47.7 1.07.44 2.03 1.06 2.86 1.88v-1.88h6.64v-.02zM35.73 28.97c1.36 0 2.47-.46 3.35-1.4.9-.93 1.35-2.12 1.35-3.57 0-1.45-.45-2.65-1.35-3.57-.87-.93-1.99-1.4-3.35-1.4s-2.49.46-3.39 1.4c-.87.93-1.3 2.12-1.3 3.57 0 1.45.44 2.65 1.3 3.57.9.93 2.03 1.4 3.39 1.4zM13.2 2.02c1.97 0 3.65.28 5.04.83 1.39.55 2.56 1.32 3.52 2.31.98 1.02 1.75 2.18 2.3 3.49.55 1.31.82 2.72.82 4.23 0 1.51-.27 2.92-.82 4.23a11.15 11.15 0 0 1-2.3 3.49c-.95.99-2.13 1.76-3.52 2.31-1.39.55-3.07.83-5.04.83H9.6V34.9H2V2.02h11.2zm-1.08 14.96c1.02 0 1.79-.1 2.35-.31.58-.23 1.06-.53 1.43-.87.78-.73 1.17-1.7 1.17-2.92s-.39-2.19-1.17-2.92c-.38-.35-.85-.63-1.43-.83-.55-.23-1.33-.35-2.35-.35H9.6v8.2h2.52z"/>' +
      '</svg>';
    },
  };

  /* --------------------------------------------------------------- plans
     Everything that costs money — price, strike-through, lanes, daily cap —
     is repainted from /api/plans as soon as the API answers. The numbers below
     are the fallback for file://, where no server is listening; once the site
     runs on the server they are never the source of truth. Change a price in
     the database, reload, and the card follows. */
  const say = (en, fr) => (window.I18N && I18N.lang === 'fr' ? fr : en);

  const PLANS = [
    {
      id: 'free', name: 'Free', tag: '', per: 'forever, to test your pool',
      now: 0, was: null, lanes: 16, checks: 500,
      feats: ['All 21 categories', 'Sequential cursor kept', 'Key issued on Discord'],
      on: [1, 1, 1],
    },
    {
      id: 'day', name: '24 hours', tag: '', per: 'one day of full access',
      now: 1.99, was: 4.99, lanes: 128, checks: 25000,
      feats: ['All 21 categories', 'Sequential cursor carried over', 'CSV export'],
      on: [1, 1, 1],
    },
    {
      id: 'week', name: '7 days', tag: 'BEST VALUE', per: 'seven days, no renew',
      now: 4.99, was: 12.99, lanes: 256, checks: 60000,
      feats: ['Priority queue', 'CSV export', 'Pool health checks'],
      on: [1, 1, 1],
    },
    {
      id: 'month', name: 'Monthly', tag: 'MOST PICKED', per: '30 days, one payment',
      now: 9.99, was: 29.99, lanes: 512, checks: 150000, feat: true,
      feats: ['Private lane pool', 'Priority queue', 'CSV export'],
      on: [1, 1, 1],
    },
    {
      id: 'lifetime', name: 'Lifetime', tag: '', per: 'one payment, no expiry',
      now: 24.99, was: 79.99, lanes: 512, checks: 150000,
      feats: ['Private lane pool', 'Every future category', 'CSV export'],
      on: [1, 1, 1],
    },
  ];

  /* The two leading lines are generated, so a lane cap or a daily limit edited
     in the database can never contradict the card that sells it. */
  const planFeats = p => [
    fmt(p.lanes) + ' lanes',
    fmt(p.checks) + say(' checks per day', ' vérifications par jour'),
  ].concat(p.feats);

  /* Which door a paid plan opens depends on what the server can take. With at
     least one rail open the buyer lands on the checkout page and picks there —
     the choice is theirs, not a default baked into the card. With none, every
     button points at the Discord, which is the only route left. */
  const payHref = p => {
    if (p.now === 0) return DISCORD_INVITE;
    if (!state.rails.length) return DISCORD_INVITE;
    return '#/checkout?plan=' + p.id;
  };

  /* French prices read 4,99 € — the decimal separator is a language decision,
     not a currency one. */
  const dec = () => (window.I18N && I18N.lang === 'fr') ? ',' : '.';
  const money = v => v.toFixed(2).replace('.', dec()) + ' €';

  const priceMarkup = p => {
    if (p.now === 0) return '<span class="price-now">0<sup class="cur">€</sup></span>';
    const parts = p.now.toFixed(2).split('.');
    return '<span class="price-now">' + parts[0] +
      '<sup class="dec">' + dec() + parts[1] + '</sup><sup class="cur">€</sup></span>';
  };

  /* A free tier has nothing to check out, so it points at the Discord claim
     instead of pretending to be a checkout button. */
  const payButton = (p, cls) => {
    if (p.now === 0) {
      return '<a class="btn btn-ghost wide" href="' + DISCORD_INVITE + '" target="_blank" rel="noopener">' +
        'Claim free on Discord</a>';
    }

    if (!state.rails.length) {
      return '<a class="btn btn-ghost wide" href="' + DISCORD_INVITE + '" target="_blank" rel="noopener">' +
        'Buy on Discord</a>';
    }

    const only = state.rails.length === 1 ? state.rails[0] : null;
    const logo = only === 'paypal'
      ? '<span class="pay-logo">' + PP.mark + PP.word + '</span>'
      : only === 'ltc'
        ? '<span class="pay-logo"><span class="ltc-mark sm" aria-hidden="true">Ł</span></span>'
        : '<span class="pay-mix"><span class="ltc-mark xs" aria-hidden="true">Ł</span>' +
          PP.mark + '<em>LTC · PayPal</em></span>';

    return '<a class="pay-btn ' + (cls || 'primary') + '" href="' + payHref(p) + '" data-plan="' + p.id + '">' +
      logo +
      '<span class="pay-txt">' + money(p.now) + '</span>' +
    '</a>';
  };

  function renderPlans() {
    const host = $('#plans');
    if (!host) return;
    host.innerHTML = PLANS.filter(p => p.id !== 'lifetime').map((p, i) => {
      const save = p.was ? '<span class="save">−' + Math.round((1 - p.now / p.was) * 100) + ' %</span>' : '';
      const was = p.was ? '<span class="price-was">' + money(p.was) + '</span>' : '';
      const feats = planFeats(p).map(f => '<li>' + f + '</li>').join('');
      return '<article class="plan reveal' + (p.feat ? ' is-feat' : '') + '" style="transition-delay:' + (i * 70) + 'ms">' +
        '<div class="plan-tag">' + (p.tag || '') + '</div>' +
        '<h3 class="plan-name">' + p.name + '</h3>' +
        '<div class="price">' + priceMarkup(p) + was + '</div>' +
        '<div class="price-per">' + p.per + '</div>' + save +
        '<ul>' + feats + '</ul>' +
        payButton(p) +
      '</article>';
    }).join('');

    const wide = $('#planWide');
    const life = PLANS.find(p => p.id === 'lifetime');
    if (wide && life) {
      wide.innerHTML = '<article class="plan-wide reveal">' +
        '<div class="pw-l">' +
          '<h3 class="plan-name">Lifetime</h3>' +
          '<div class="price">' + priceMarkup(life) +
            '<span class="price-was">' + money(life.was) + '</span></div>' +
          '<p class="price-per">One payment. No renewal, no expiry, every category added later.</p>' +
        '</div>' +
        '<ul class="pw-feats">' + planFeats(life).map(f => '<li>' + f + '</li>').join('') + '</ul>' +
        '<div class="pw-r">' + payButton(life) +
          '<span class="price-per" style="text-align:center">≈ ' +
            (life.now / 365).toFixed(2).replace('.', dec()) + ' €' +
            say(' per day over a year', ' par jour sur un an') +
          '</span></div>' +
      '</article>';
    }

    /* The entry price is repeated at the bottom of the home page, beside the
       last call to action — the moment a visitor decides. */
    const entry = PLANS.filter(p => p.now > 0).sort((a, b) => a.now - b.now)[0];
    const anchor = $('#ctaFrom');
    if (anchor && entry) {
      anchor.textContent = (window.I18N && I18N.lang === 'fr')
        ? 'Dès ' + money(entry.now) + ' — palier 24 h'
        : 'From ' + money(entry.now) + ' — 24 h entry tier';
    }

    observeReveals();
  }

  /* ------------------------------------------------------------- checkout
     The invoice is created server side and the browser never decides what is
     owed. It shows the amount, keeps the reference, and polls — the key is
     minted by the server the moment the chain agrees. */
  const LTC_DECIMALS = 8;

  function coState(kind, text) {
    const el = $('#coState');
    if (!el) return;
    el.className = 'co-state' + (kind ? ' ' + kind : '');
    el.textContent = text;
  }

  function ltcAmount(v) {
    if (v == null) return '—';
    return Number(v).toFixed(LTC_DECIMALS) + ' Ł';
  }

  function startCountdown(expiresAt) {
    const el = $('#coExp');
    if (!el) return;
    const end = Date.parse(expiresAt || '');
    if (!Number.isFinite(end)) { el.textContent = '—'; return; }

    const tick = () => {
      const left = end - Date.now();
      if (left <= 0) { el.textContent = 'expired'; return; }
      const m = Math.floor(left / 60000);
      const s = Math.floor((left % 60000) / 1000);
      el.textContent = m + ':' + String(s).padStart(2, '0');
    };
    tick();
    if (state.checkoutCountdown) clearInterval(state.checkoutCountdown);
    state.checkoutCountdown = setInterval(tick, 1000);
  }

  function paintOrder(o) {
    if (!o) return;
    if (!$('#coPlan')) return;         /* view swapped out mid-poll */
    state.checkout = o;

    /* A PayPal order carries no address and no litoshi amount. Painting the
       Litecoin panel over it would invent a payment that does not exist. */
    if (o.chain === 'paypal' && state.checkoutRail !== 'paypal') setRail('paypal');

    $('#coPlan').textContent = o.plan_label || planLabel(o.plan_id);
    $('#coEur').textContent = money(o.amount_cents / 100);
    $('#coRef').textContent = o.ref || '—';
    if (o.chain !== 'paypal') {
      $('#coLtc').textContent = ltcAmount(o.ltc);
      $('#coAddr').textContent = o.address || '—';
      startCountdown(o.expires_at);
    }

    const btn = $('#coPaid');
    if (o.status === 'approved') {
      btn.disabled = true;
      btn.textContent = 'Paid — key issued';
      coState('ok', 'Payment confirmed. Your key is in the vault.');
      $('#coLtc').dataset.copy = '';
      $('#coAddr').dataset.copy = '';
    } else if (o.status === 'rejected' || o.status === 'expired') {
      btn.disabled = true;
      btn.textContent = 'Invoice closed';
      coState('warn', o.note === 'expired'
        ? 'This invoice expired before the payment arrived. Open a new one from the pricing page.'
        : 'This invoice was closed.');
    } else if (o.seen_at) {
      coState('warn', 'Transaction seen — waiting for a confirmation.');
    } else {
      btn.disabled = false;
      btn.textContent = 'I have paid — check now';
      coState('', o.chain === 'paypal'
        ? 'Waiting for PayPal to report the payment…'
        : 'Waiting for the payment…');
    }

    if (window.I18N) I18N.apply();
  }

  function stopCheckout() {
    if (state.checkoutTimer) { clearInterval(state.checkoutTimer); state.checkoutTimer = null; }
    if (state.checkoutCountdown) { clearInterval(state.checkoutCountdown); state.checkoutCountdown = null; }
  }

  async function refreshOrder() {
    const o = state.checkout;
    if (!o || !o.ref) return;
    try {
      const fresh = await api('/api/order/' + encodeURIComponent(o.ref));
      const changed = fresh.status !== o.status || Boolean(fresh.seen_at) !== Boolean(o.seen_at);
      paintOrder(fresh);
      if (fresh.status === 'approved' && changed) {
        stopCheckout();
        await loadSession();
        toast('Payment confirmed — your key is in the vault', 5200);
        setDrawer(true);
      }
      if (fresh.status === 'rejected') stopCheckout();
    } catch (_) { /* transient: keep the last known state on screen */ }
  }

  /* Two rails, one choice. The picker only appears when both are open; with a
     single rail the page simply shows that rail's panel. Switching to PayPal
     does not touch the Litecoin invoice — it expires on its own. */
  function setRail(rail) {
    const ltcBody = $('#coLtcBody');
    const ppBody = $('#coPpBody');
    if (!ltcBody || !ppBody) return;

    state.checkoutRail = rail;
    ltcBody.hidden = rail !== 'ltc';
    ppBody.hidden = rail !== 'paypal';

    /* The amount belongs to the plan, not to the rail: PayPal opens with the
       same figure filled in, so it is painted before the branch below. */
    const ppAmt = $('#coPpAmt');
    const planNow = (PLANS.find(p => p.id === state.checkoutPlan) || {}).now;
    if (ppAmt) ppAmt.textContent = planNow != null ? money(planNow) : '—';

    $$('#coRails .rail').forEach(b => b.classList.toggle('on', b.dataset.rail === rail));

    /* The summary follows the rail: a Litecoin reference and a countdown mean
       nothing on a PayPal page, and the reverse is true. */
    const note = $('#coNote');
    if (note) {
      note.textContent = rail === 'paypal'
        ? (state.paypalReady
          ? 'You will be handed to PayPal to finish, then brought back here. The key appears in your vault as soon as the payment is confirmed.'
          : 'PayPal is settled with the operator on the Discord. Nothing here takes a card, and no PayPal page opens from this server.')
        : 'Send the amount below to the address below. Any amount that differs by more than a few litoshis cannot be matched to your order.';
    }

    if (rail === 'paypal') {
      const ref = $('#coRef');
      const exp = $('#coExp');
      const plan = PLANS.find(p => p.id === state.checkoutPlan);
      const amt = $('#coPpAmt');
      if (amt) amt.textContent = plan ? money(plan.now) : '—';
      if (ref) ref.textContent = state.paypalReady ? 'created on PayPal' : 'on Discord';
      if (exp) exp.textContent = '—';
      if (state.checkoutCountdown) { clearInterval(state.checkoutCountdown); state.checkoutCountdown = null; }

      const live = state.paypalReady;
      const go = $('#coPpGo');
      if (go) {
        if (live) {
          go.href = API + '/pay/' + (state.checkoutPlan || '');
          go.removeAttribute('target');
          go.removeAttribute('rel');
        } else {
          go.href = DISCORD_INVITE;
          go.target = '_blank';
          go.rel = 'noopener';
        }
        go.textContent = live ? 'Continue to PayPal' : 'Open a ticket on Discord';
      }

      const copy = $('#coPpBody .co-pp-t');
      if (copy) {
        copy.textContent = live
          ? 'PayPal opens with this exact amount already filled in. The key is minted on your account here the moment PayPal reports the payment — nothing to type by hand.'
          : 'A ticket on the server, the operator reads the payment, and the key is minted on your account. Fastest route while the card rail is not connected.';
      }

      const st = $('#coPpState');
      if (st) st.textContent = live ? 'Opens in this tab.' : 'Opens on Discord.';
    } else if (state.checkout && state.checkout.ref) {
      const ref = $('#coRef');
      const exp = $('#coExp');
      if (ref) ref.textContent = state.checkout.ref;
      if (exp) startCountdown(state.checkout.expires_at);
    }

    if (window.I18N) I18N.apply();
  }

  function paintRails() {
    const row = $('#coRails');
    if (!row) return;

    const both = hasRail('ltc') && hasRail('paypal');
    row.hidden = !both;

    if (!both) {
      setRail(hasRail('paypal') ? 'paypal' : 'ltc');
      return;
    }
    setRail(state.checkoutRail === 'paypal' ? 'paypal' : 'ltc');
  }

  async function startCheckout(planId) {
    const wrap = $('#coWrap');
    const gate = $('#coGate');
    if (!wrap || !gate) return;

    stopCheckout();
    state.checkout = null;

    const plan = PLANS.find(p => p.id === planId);
    if (!plan || plan.now === 0) { location.hash = '#/pricing'; return; }
    try { sessionStorage.setItem('vt_plan', plan.id); } catch (_) { /* private mode */ }
    state.checkoutPlan = plan.id;

    /* The invoice lives on the server: from file:// there is nothing to open,
       and the failure is the page's fault, not the buyer's. */
    if (location.protocol === 'file:') {
      wrap.hidden = true;
      gate.hidden = false;
      gate.querySelector('p').textContent =
        'Checkout needs the API running. Start the server, then reload this page.';
      $('#coLogin').hidden = true;
      return;
    }

    if (!state.api && !state.apiKnown) await apiReachable();

    if (!state.api) {
      wrap.hidden = true;
      gate.hidden = false;
      gate.querySelector('p').textContent =
        'Checkout needs the API running. Start the server, then reload this page.';
      $('#coLogin').hidden = true;
      return;
    }

    /* A cold load straight onto #/checkout has not read the rails yet, and the
       rail picker is built from them. */
    if (!state.railsSynced) await syncPlans();

    if (!state.user) await loadSession();
    if (!state.user) {
      wrap.hidden = true;
      gate.hidden = false;
      $('#coLogin').hidden = false;
      return;
    }

    wrap.hidden = false;
    gate.hidden = true;
    paintRails();

    /* PayPal only: there is no address to watch, so no invoice is opened here.
       The summary is filled from the plan and the button carries the buyer to
       the server route that creates the order and redirects. */
    if (!hasRail('ltc')) {
      $('#coPlan').textContent = plan.name;
      $('#coEur').textContent = money(plan.now);
      $('#coRef').textContent = 'on PayPal';
      $('#coExp').textContent = '—';
      return;
    }

    $('#coPaid').disabled = true;
    coState('', 'Opening the invoice…');

    try {
      const r = await api('/api/order', {
        method: 'POST',
        body: JSON.stringify({ plan: plan.id }),
      });
      paintOrder(r.order);
      state.checkoutTimer = setInterval(refreshOrder, 5000);
    } catch (err) {
      if (err.status === 401) {
        wrap.hidden = true;
        gate.hidden = false;
        $('#coLogin').hidden = false;
        return;
      }
      if (err.status === 409) {
        coState('warn', 'Litecoin checkout is closed right now — use PayPal or the Discord.');
        return;
      }
      coState('err', 'Could not open the invoice (' + (err.message || 'error') + '). Try again in a moment.');
    }
  }

  /* The buyer's own proof. The id is the only thing they supply: the server
     reads the transaction from an explorer and checks destination, amount and
     confirmations against the invoice. A wrong id cannot become a key. */
  async function verifyTxid() {
    const o = state.checkout;
    const input = $('#coTxid');
    const out = $('#coVState');
    const btn = $('#coVerify');
    if (!o || !o.ref || !input || !out) return;

    const raw = input.value.trim().toLowerCase();
    const say = (kind, text) => {
      out.className = 'co-state' + (kind ? ' ' + kind : '');
      out.textContent = text;
      if (window.I18N) I18N.apply();
    };

    if (!/^[0-9a-f]{64}$/.test(raw)) {
      say('warn', 'That is not a transaction id — 64 hexadecimal characters, no spaces.');
      input.focus();
      return;
    }

    if (btn) btn.disabled = true;
    say('', 'Reading the transaction…');

    try {
      const r = await api('/api/order/' + encodeURIComponent(o.ref) + '/check', {
        method: 'POST',
        body: JSON.stringify({ txid: raw }),
      });
      const v = r.verify || {};
      paintOrder(r.order || o);

      if (v.state === 'paid' || (r.order && r.order.status === 'approved')) {
        say('ok', 'Confirmed on chain. The key is in your vault.');
        input.value = '';
        stopCheckout();
        await loadSession();
        toast('Payment confirmed — your key is in the vault', 5200);
        setDrawer(true);
        return;
      }

      if (v.state === 'awaiting_confirmations') {
        say('warn', 'Seen in the mempool. Waiting for the first confirmation — usually a few minutes.');
      } else if (v.state === 'amount_mismatch') {
        say('err', 'That transaction paid a different amount. It cannot be matched to this invoice.');
      } else if (v.state === 'wrong_address') {
        say('err', 'That transaction did not pay the address on this invoice.');
      } else if (v.state === 'used') {
        say('err', 'That transaction already settled another order. One payment, one key.');
      } else if (v.state === 'not_found') {
        say('warn', 'No transaction with that id is on the network yet. Give it a minute, then verify again.');
      } else if (v.state === 'explorer_down') {
        say('err', 'The explorer is not answering. The invoice keeps polling — try again shortly.');
      } else if (v.state === 'bad_txid') {
        say('err', 'That is not a valid transaction id.');
      } else {
        say('warn', 'Nothing to confirm yet. The invoice keeps polling every five seconds.');
      }
    } catch (err) {
      say('err', 'Could not reach the server.');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  /* Copy is delegated: the address and the amount live in nodes that are
     repainted, so a listener per button would go stale on the first refresh. */
  function wireCopy() {
    document.addEventListener('click', async ev => {
      const btn = ev.target.closest('[data-copy]');
      if (!btn) return;
      const kind = btn.dataset.copy;
      const text = kind === 'addr'
        ? ($('#coAddr')?.textContent || '')
        : ($('#coLtc')?.textContent || '').replace(/\s*Ł$/, '');
      if (!text || text === '—') return;

      try {
        await navigator.clipboard.writeText(text);
      } catch (_) {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); } catch (_) { /* nothing else to try */ }
        document.body.removeChild(ta);
      }

      const was = btn.textContent;
      btn.classList.add('done');
      btn.textContent = 'Copied';
      setTimeout(() => { btn.classList.remove('done'); btn.textContent = was; }, 1400);
    });
  }

  function wireCheckout() {
    const paid = $('#coPaid');
    if (paid) {
      paid.addEventListener('click', async () => {
        const o = state.checkout;
        if (!o || !o.ref) return;
        paid.disabled = true;
        coState('', 'Reading the chain…');
        try {
          const r = await api('/api/order/' + encodeURIComponent(o.ref) + '/check', { method: 'POST' });
          const fresh = r.order || r;
          paintOrder(fresh);
          if (fresh.status === 'approved') {
            stopCheckout();
            await loadSession();
            toast('Payment confirmed — your key is in the vault', 5200);
            setDrawer(true);
          } else if (fresh.status === 'pending') {
            coState('warn', 'Nothing matching yet. A Litecoin send usually shows within a minute.');
            paid.disabled = false;
          }
        } catch (err) {
          coState('err', 'Could not reach the chain. Try again.');
          paid.disabled = false;
        }
      });
    }

    const verify = $('#coVerify');
    if (verify) verify.addEventListener('click', () => verifyTxid());
    const txid = $('#coTxid');
    if (txid) {
      txid.addEventListener('keydown', ev => {
        if (ev.key === 'Enter') { ev.preventDefault(); verifyTxid(); }
      });
    }

    const login = $('#coLogin');
    if (login) login.addEventListener('click', () => goLogin('#/checkout'));

    const rails = $('#coRails');
    if (rails) {
      rails.addEventListener('click', ev => {
        const btn = ev.target.closest('[data-rail]');
        if (!btn) return;
        const rail = btn.dataset.rail;
        setRail(rail);

        if (rail === 'paypal' && state.checkoutTimer) {
          clearInterval(state.checkoutTimer);
          state.checkoutTimer = null;
        }
        if (rail === 'ltc' && state.checkout && !state.checkoutTimer) {
          state.checkoutTimer = setInterval(refreshOrder, 5000);
          refreshOrder();
        }
      });
    }
  }

  /* The pricing footer describes whichever rail is actually live. Painting it
     from the same value the buttons use keeps the promise and the button from
     disagreeing. */
  function paintPayTrust() {
    const l = $('#payTrustL');
    const r = $('#payTrustR');
    if (!l || !r) return;

    const ltcOn = hasRail('ltc');
    const ppOn = hasRail('paypal');

    if (ltcOn && ppOn) {
      l.innerHTML = '<b>Pay in Litecoin or on PayPal</b><span>Both rails are open. You pick on the checkout page.</span>';
      r.innerHTML =
        '<li>Litecoin — one address, one exact amount, no account</li>' +
        '<li>PayPal — card or balance, handled entirely on their page</li>' +
        '<li>Key lands in your vault the moment the payment verifies</li>';
    } else if (ltcOn) {
      l.innerHTML = '<b>Checkout runs on Litecoin</b><span>One address, one exact amount. Nothing is stored here.</span>';
      r.innerHTML =
        '<li>The amount identifies your order — nothing to type</li>' +
        '<li>Key lands in your vault the moment the chain shows the payment</li>' +
        '<li>No processor, no card details, no chargeback</li>';
    } else if (ppOn) {
      l.innerHTML = '<b>Checkout runs on PayPal</b><span>Card or balance. Nothing is stored here.</span>';
      r.innerHTML =
        '<li>Order reference attached to the payment</li>' +
        '<li>Amount checked against the plan before a key exists</li>' +
        '<li>Key lands in your vault the moment it verifies</li>';
    } else {
      l.innerHTML = '<b>Orders are handled on Discord</b><span>Open a ticket, the operator mints the key.</span>';
      r.innerHTML =
        '<li>Payment arranged directly with the operator</li>' +
        '<li>Key bound to your account when it is issued</li>' +
        '<li>Fastest route while card checkout is closed</li>';
    }

    const ftr = $('#ftrPay');
    if (ftr) {
      ftr.textContent = (ltcOn && ppOn)
        ? 'Payments settle in Litecoin or on PayPal. VOIDTAG never sees a card number.'
        : ltcOn
          ? 'Payments settle in Litecoin. VOIDTAG never sees a card number.'
          : ppOn
            ? 'Payments are processed by PayPal. VOIDTAG never sees a card number.'
            : 'Orders are arranged on the Discord. VOIDTAG never sees a card number.';
    }

    /* The badge on the left of the trust strip has to match the pitch next to
       it: a PayPal logo on a Litecoin-only shop is a lie, and with both rails
       open the badge has to name both. */
    const mark = $('#ppMark');
    if (mark) {
      if (ltcOn && ppOn) {
        mark.className = 'pay-mix';
        mark.innerHTML = '<span class="ltc-mark xs" aria-hidden="true">Ł</span>' +
          PP.mark + '<em>LTC · PayPal</em>';
        mark.hidden = false;
      } else if (ltcOn) {
        mark.className = 'pp-mark';
        mark.textContent = '';
        mark.hidden = true;
      } else {
        mark.className = 'pp-mark';
        mark.textContent = '';
        mark.hidden = false;
      }
    }

    /* The first "why" card is the pitch for whichever rail is open. With both
       open it has to argue for the pair, not for Litecoin alone. */
    const whyL = $('#coWhyL');
    if (whyL) {
      whyL.innerHTML = (ltcOn && ppOn)
        ? '<b>Two ways to pay</b><span>Litecoin to one address, or PayPal on their own page. ' +
          'Neither hands this server a card number.</span>'
        : ltcOn
          ? '<b>Why Litecoin</b><span>No card processor holding your details, no account to create, ' +
            'fees measured in cents. The address is watched, never touched.</span>'
          : '<b>Why PayPal</b><span>Card or balance, handled entirely by them. ' +
            'This server stores an order reference and nothing else.</span>';
    }
  }

  /* ---------------------------------------------------------------- demo
     The console is a rendering demo. Its handles are generated to fit the
     category printed next to them, so the shape on screen is the shape the
     engine actually works in — same alphabets, same separator rule. */
  const LOWER = 'abcdefghijklmnopqrstuvwxyz';
  const DIGITS = '0123456789';
  const MIXED = LOWER + DIGITS;

  const EN_WORDS = ['amber', 'ashen', 'cobalt', 'drift', 'ember', 'harbor', 'hollow',
    'lantern', 'midnight', 'nectar', 'onyx', 'quartz', 'raven', 'sable', 'thistle',
    'vapor', 'velvet', 'wander', 'willow', 'zephyr'];
  const FR_WORDS = ['brume', 'cendre', 'clair', 'ecume', 'flamme', 'givre', 'lueur',
    'maree', 'nuage', 'nuit', 'ombre', 'orage', 'pluie', 'rive', 'sable', 'souffle',
    'tempete', 'vague', 'voile'];

  const DEMO_CATS = ['3n', '4n', '5n', '6n', '3l', '4l', '5l', '6l', '3c', '4c', '5c', '6c',
    'semi3n', 'semi3l', 'semi3c', 'semi4n', 'semi4l', 'semi4c', 'repeat', 'words-en', 'words-fr'];

  const pick = a => a[Math.floor(Math.random() * a.length)];
  const run = (set, n) => Array.from({ length: n }, () => pick(set)).join('');
  const alphaOf = k => (k === 'n' ? DIGITS : k === 'l' ? LOWER : MIXED);

  function demoHandle(id) {
    if (id === 'words-en') return pick(EN_WORDS);
    if (id === 'words-fr') return pick(FR_WORDS);

    if (id === 'repeat') {
      if (Math.random() < 0.5) return pick(LOWER + DIGITS).repeat(2 + Math.floor(Math.random() * 5));
      return run(LOWER, 2).split('').map(c => c + c).join('');
    }

    const semi = /^semi(\d)([nlc])$/.exec(id);
    if (semi) {
      const body = run(alphaOf(semi[2]), Number(semi[1]));
      const at = 1 + Math.floor(Math.random() * (body.length - 1));
      return body.slice(0, at) + (Math.random() < 0.5 ? '_' : '.') + body.slice(at);
    }

    const plain = /^(\d)([nlc])$/.exec(id);
    if (plain) return run(alphaOf(plain[2]), Number(plain[1]));
    return run(MIXED, 4);
  }

  /* ---------------------------------------------------------- categories */
  /* Counts are exact for the fixed alphabets. A semi format is one separator
     in any of four positions, either character, over the base alphabet — so
     4 positions × 2 separators. Words and repeat are dictionary driven and
     carry no fixed size. */
  const CATS = [
    { id: '3n',     group: 'n',    name: '3n',      len: 3, base: 1000,      tag: ['hot',  'Very searched'] },
    { id: '4n',     group: 'n',    name: '4n',      len: 4, base: 10000,     tag: ['hot',  'Very searched'] },
    { id: '5n',     group: 'n',    name: '5n',      len: 5, base: 100000,    tag: ['rare', 'Rare'] },
    { id: '6n',     group: 'n',    name: '6n',      len: 6, base: 1000000 },

    { id: '3l',     group: 'l',    name: '3l',      len: 3, base: 17576,     tag: ['sat',  'Nearly saturated'] },
    { id: '4l',     group: 'l',    name: '4l',      len: 4, base: 456976,    tag: ['hot',  'Very sought after'] },
    { id: '5l',     group: 'l',    name: '5l',      len: 5, base: 11881376,  note: 'Aesthetic and readable' },
    { id: '6l',     group: 'l',    name: '6l',      len: 6, base: 308915776, note: 'Very readable' },

    { id: '3c',     group: 'c',    name: '3c',      len: 3, base: 46656,     tag: ['hot',  'High demand'] },
    { id: '4c',     group: 'c',    name: '4c',      len: 4, base: 1679616,   note: 'Good short compromise' },
    { id: '5c',     group: 'c',    name: '5c',      len: 5, base: 60466176,  note: 'Wide choice' },
    { id: '6c',     group: 'c',    name: '6c',      len: 6, base: 2176782336, note: 'Huge volume' },

    { id: 'semi3n', group: 'semi', name: 'semi 3n', len: 4, base: 8000 },
    { id: 'semi3l', group: 'semi', name: 'semi 3l', len: 4, base: 140608 },
    { id: 'semi3c', group: 'semi', name: 'semi 3c', len: 4, base: 373248 },
    { id: 'semi4n', group: 'semi', name: 'semi 4n', len: 5, base: 100000 },
    { id: 'semi4l', group: 'semi', name: 'semi 4l', len: 5, base: 4569760 },
    { id: 'semi4c', group: 'semi', name: 'semi 4c', len: 5, base: 16796160 },

    { id: 'repeat', group: 'word', name: 'repeat',  len: 0, base: null, note: 'Repeated runs — aaa, 7777, vvoo' },
    { id: 'words-en', group: 'word', name: 'words en', len: 0, base: null, note: 'English dictionary, no dots or accents' },
    { id: 'words-fr', group: 'word', name: 'words fr', len: 0, base: null, note: 'French dictionary, no dots or accents' },
  ];

  const GROUPS = [
    ['n',    'Numeric'],
    ['l',    'Letters'],
    ['c',    'Alphanumeric'],
    ['semi', 'Semi — one separator'],
    ['word', 'Words & repeat'],
  ];

  function pseudo() {
    const r = Math.random;
    const pick = a => a[Math.floor(r() * a.length)];
    const roll = r();
    if (roll < 0.28) return pick(SYL_A) + pick(SYL_B) + pick(TAILS.slice(0, 4));
    if (roll < 0.5) return pick(SYL_A) + pick(SYL_B) + pick(SYL_B);
    if (roll < 0.68) return pick(SYL_A) + pick(SYL_A) + pick(SYL_B) + pick(SYL_A);
    if (roll < 0.84) return String(Math.floor(1000 + r() * 89999));
    return pick(SYL_A) + pick(SYL_B) + pick(SYL_A) + String(Math.floor(r() * 9));
  }

  const VERDICTS = [
    { k: 'OPEN', cls: 'v-open', w: 16 },
    { k: 'TAKEN', cls: 'v-taken', w: 62 },
    { k: 'INVALID', cls: 'v-invalid', w: 9 },
    { k: 'RATE_LIMIT', cls: 'v-rate', w: 7 },
    { k: 'PROXY_ERR', cls: 'v-proxy', w: 6 },
  ];
  const V_TOTAL = VERDICTS.reduce((a, v) => a + v.w, 0);
  function verdict() {
    let x = Math.random() * V_TOTAL;
    for (const v of VERDICTS) { x -= v.w; if (x <= 0) return v; }
    return VERDICTS[0];
  }

  function initDemo() {
    const feed = $('#demoFeed');
    if (!feed) return;

    const ck = $('#demoChecked'), op = $('#demoOpen'), cp = $('#demoCps');
    const spark = $('#spark');
    let checked = 0, open = 0, cps = 0, tick = 0;
    const hist = new Array(60).fill(0);

    $('#demoRun').textContent = String(Math.floor(1000 + Math.random() * 8999));

    function push(at) {
      if (!at && (document.hidden || state.view !== 'home')) return;
      const n = 14 + Math.floor(Math.random() * 26);
      const v = verdict();
      checked += n;
      if (v.k === 'OPEN') open += 1;
      cps = Math.round(cps * 0.7 + n * 3.3);

      const catId = pick(DEMO_CATS);
      const cat = catById(catId);

      /* The feed shows eighteen rows; a duplicate handle inside it looks like a
         bug in the engine rather than a coincidence in a demo. */
      const live = new Set(
        Array.from(feed.children).map(r => {
          const h = r.querySelector('.dr-h');
          return h ? h.textContent : '';
        })
      );
      let handle = demoHandle(catId);
      for (let i = 0; i < 6 && live.has(handle); i++) handle = demoHandle(catId);

      const row = document.createElement('div');
      row.className = 'dr';
      const now = at || new Date();
      const t = String(now.getHours()).padStart(2, '0') + ':' +
                String(now.getMinutes()).padStart(2, '0') + ':' +
                String(now.getSeconds()).padStart(2, '0');
      row.innerHTML =
        '<span class="dr-t">' + t + '</span>' +
        '<span class="dr-h">' + handle + '</span>' +
        '<span class="' + v.cls + ' v">' + v.k + '</span>' +
        '<span class="dr-p">' + (cat ? cat.name : catId) + '</span>';
      feed.insertBefore(row, feed.firstChild);
      while (feed.children.length > 18) feed.removeChild(feed.lastChild);

      hist[tick % 60] = n;
      tick++;
      countTo(ck, checked, 520);
      countTo(op, open, 520);
      countTo(cp, cps, 520);
      drawSpark();
    }

    function drawSpark() {
      if (!spark) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = spark.clientWidth || 600, h = 72;
      if (spark.width !== Math.floor(w * dpr)) {
        spark.width = Math.floor(w * dpr);
        spark.height = Math.floor(h * dpr);
      }
      const ctx = spark.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const max = Math.max(30, Math.max.apply(null, hist));
      const step = w / 59;
      const pts = hist.map((v, i) => [i * step, h - 8 - (v / max) * (h - 24)]);

      const grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, '#A78BFA');
      grad.addColorStop(1, '#5AA0F7');

      ctx.beginPath();
      ctx.moveTo(0, h);
      pts.forEach((p, i) => {
        if (i === 0) ctx.lineTo(p[0], p[1]);
        else {
          const prev = pts[i - 1];
          ctx.quadraticCurveTo(prev[0], prev[1], (prev[0] + p[0]) / 2, (prev[1] + p[1]) / 2);
        }
      });
      ctx.lineTo(w, h);
      ctx.closePath();
      const fill = ctx.createLinearGradient(0, 0, 0, h);
      fill.addColorStop(0, 'rgba(139,124,246,.22)');
      fill.addColorStop(1, 'rgba(90,160,247,0)');
      ctx.fillStyle = fill;
      ctx.fill();

      ctx.beginPath();
      pts.forEach((p, i) => {
        if (i === 0) ctx.moveTo(p[0], p[1]);
        else {
          const prev = pts[i - 1];
          ctx.quadraticCurveTo(prev[0], prev[1], (prev[0] + p[0]) / 2, (prev[1] + p[1]) / 2);
        }
      });
      ctx.strokeStyle = grad;
      ctx.lineWidth = 1.6;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }

    // seed so the panel never opens empty — oldest first, newest lands on top
    for (let i = 13; i >= 1; i--) push(new Date(Date.now() - i * 1700));
    drawSpark();

    setInterval(push, 420);
    window.addEventListener('resize', drawSpark, { passive: true });
  }

  /* -------------------------------------------------------------- faq */
  const FAQ = [
    ['Is the console on the home page a real run?',
     'No. It is a rendering demo. Every handle, verdict and counter in that panel is generated in your browser from a fixed word list — no request is sent, no proxy is touched, and none of those results are real. The live console only exists inside VoidTag once a key is active.'],
    ['Do I need my own proxies?',
     'Yes. VOIDTAG is bring-your-own-pool by design. You paste a list or point at an API that returns one, and the engine runs your lanes over it. We do not operate, resell or rotate a shared pool, which is why a 512-lane tier is cheap and why your throughput depends on what you feed it.'],
    ['How is a handle marked OPEN?',
     'Only when the response body parses as JSON and contains taken:false. A timeout, a challenge page, a truncated body, a proxy that closes the tunnel — each one has its own status and none of them can produce a hit. It is slower than guessing and it never invents a username.'],
    ['What happens when a key is bound to my account?',
     'The first account that activates a key owns it permanently. It shows up in your vault with the full string, the plan, the lane cap, the expiry and today\'s counter. Change browser, change machine, come back in a year — sign in and it is there.'],
    ['Can someone else use my key?',
     'No. Activation binds the key to one Discord account and the server refuses every other account with BOUND_TO_OTHER. Sharing it does not extend anyone\'s access; it just locks them out.'],
    ['How does payment work, exactly?',
     'You pick a tier, the server creates an order with a reference, and PayPal handles the payment. The reference travels with the transaction. When PayPal notifies the server, the amount and currency are checked against the plan before a key is created — a mismatched or unverified notification issues nothing.'],
    ['What if my payment goes through but no key appears?',
     'Open a ticket in Discord with the transaction id. The order lookup takes a minute and the key is issued or refunded from there. Nothing is lost: every notification is logged with its verification result.'],
    ['Which currencies and methods are accepted?',
     'PayPal in euros. A PayPal balance, a linked bank or any card PayPal accepts. VOIDTAG never sees a card number and does not store payment details.'],
    ['Will my plan expire mid-run?',
     'A run stops when the plan expires; it does not silently downgrade your lanes. The vault always shows the exact expiry timestamp in your local time, and the engine re-checks it server side on every call.'],
    ['Is any of this against Discord\'s terms?',
     'VoidTag reads a public endpoint the Discord client itself calls. It does not create accounts, does not log in, does not touch anyone\'s data, and cannot claim a handle for you — you still take the name in Discord yourself. Whether and how you use the results is your call.'],
  ];

  function renderFaq() {
    const host = $('#faqList');
    if (!host) return;
    host.innerHTML = FAQ.map(([q, a], i) =>
      '<div class="acc' + (i === 0 ? ' on' : '') + '">' +
        '<button class="acc-h" type="button" aria-expanded="' + (i === 0) + '">' +
          '<span>' + q + '</span>' +
          '<span class="acc-ico" aria-hidden="true"><i></i><i></i></span>' +
        '</button>' +
        '<div class="acc-b"><div><p>' + a + '</p></div></div>' +
      '</div>'
    ).join('');

    host.addEventListener('click', e => {
      const btn = e.target.closest('.acc-h');
      if (!btn) return;
      const item = btn.parentElement;
      const wasOpen = item.classList.contains('on');
      $$('.acc', host).forEach(a => {
        a.classList.remove('on');
        $('.acc-h', a).setAttribute('aria-expanded', 'false');
      });
      if (!wasOpen) {
        item.classList.add('on');
        btn.setAttribute('aria-expanded', 'true');
      }
    });
  }

  /* ------------------------------------------------------- category UI */
  let repaintCatInk = null;

  function catById(id) { return CATS.find(c => c.id === id) || null; }

  function catCard(c, i) {
    const tag = c.tag ? '<span class="cat-tag ' + c.tag[0] + '">' + c.tag[1] + '</span>' : '';
    const len = c.len
      ? '<em>' + c.len + ' chars</em>'
      : '<em>variable</em>';
    return '<button class="cat" type="button" data-id="' + c.id + '" data-ord="' + i + '" aria-pressed="false">' +
      '<span class="cat-k">' + c.name + len + '</span>' +
      '<span class="cat-m">' + (c.base ? '<b>' + fmt(c.base) + '</b>' : '') +
        (c.base ? ' combinations' : (c.note || 'variable')) + '</span>' +
      tag +
    '</button>';
  }

  function renderCats() {
    const host = $('#catGroups');
    if (!host) return;

    host.innerHTML = GROUPS.map(([g, label]) =>
      '<div class="cat-group" data-group="' + g + '">' +
        '<h3>' + label + '</h3>' +
        '<div class="cat-grid">' + CATS.filter(c => c.group === g).map(catCard).join('') + '</div>' +
      '</div>'
    ).join('');

    const filter = $('#catFilter');
    const ink = $('#catInk');

    function moveInk() {
      if (!ink || !filter) return;
      const on = $('button.on', filter);
      if (!on) return;
      ink.style.width = on.offsetWidth + 'px';
      ink.style.transform = 'translate3d(' + on.offsetLeft + 'px,0,0)';
      ink.classList.add('ready');
    }
    repaintCatInk = moveInk;

    filter.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      $$('button', filter).forEach(x => x.classList.toggle('on', x === b));
      const f = b.dataset.filter;
      $$('.cat-group', host).forEach(g => {
        g.hidden = f !== 'all' && g.dataset.group !== f;
      });
      moveInk();
    });

    host.addEventListener('click', e => {
      const card = e.target.closest('.cat');
      if (!card) return;
      const id = card.dataset.id;
      if (state.cats.has(id)) state.cats.delete(id);
      else state.cats.add(id);
      card.classList.toggle('on', state.cats.has(id));
      card.setAttribute('aria-pressed', String(state.cats.has(id)));
      flipChips(paintSelection);
    });

    /* Clearing is the one destructive click in the workspace, so it comes with
       a way back. The undo restores the same set, in the same order. */
    $('#catsClear').addEventListener('click', () => {
      if (!state.cats.size) return;
      const before = Array.from(state.cats);
      state.cats.clear();
      paintCatCards();
      flipChips(paintSelection);
      toast(
        lang() === 'fr' ? 'Sélection vidée' : 'Selection cleared',
        5200,
        {
          label: lang() === 'fr' ? 'Annuler' : 'Undo',
          fn: () => {
            before.forEach(id => state.cats.add(id));
            paintCatCards();
            flipChips(paintSelection);
          },
        }
      );
    });

    requestAnimationFrame(moveInk);
    window.addEventListener('resize', moveInk, { passive: true });

    $('#catsSort').addEventListener('click', cycleSort);

    paintCatCards();
    paintSelection();
  }

  /* Cards mirror the set; used by render, undo and every reset path. */
  function paintCatCards() {
    $$('.cat').forEach(card => {
      const on = state.cats.has(card.dataset.id);
      card.classList.toggle('on', on);
      card.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  /* Sorting runs inside each group: default order, largest space first, then
     smallest. Variable-length categories always sit last — a dictionary has no
     finite count to rank. Moved cards FLIP to their new slot. */
  const sizeRank = el => {
    const c = catById(el.dataset.id);
    return c && c.base ? c.base : null;
  };

  function orderCards(grid, mode) {
    const cards = $$('.cat', grid);
    const ranked = cards.filter(el => sizeRank(el) !== null);
    const loose = cards.filter(el => sizeRank(el) === null);

    ranked.sort((a, b) => {
      if (mode === 'default') return Number(a.dataset.ord) - Number(b.dataset.ord);
      return mode === 'desc' ? sizeRank(b) - sizeRank(a) : sizeRank(a) - sizeRank(b);
    });

    const next = ranked.concat(loose);
    const moved = next.some((el, i) => cards[i] !== el);
    next.forEach(el => grid.appendChild(el));
    return moved;
  }

  function cycleSort() {
    const box = $('#catsSort');
    const host = $('#catGroups');
    if (!box || !host) return;

    state.sort = state.sort === 'default' ? 'desc'
      : state.sort === 'desc' ? 'asc' : 'default';
    box.dataset.sort = state.sort;
    box.setAttribute('aria-label',
      state.sort === 'default' ? 'Sort categories by searchable space'
        : state.sort === 'desc' ? 'Sorted largest first — switch to smallest'
        : 'Sorted smallest first — back to default');

    const before = new Map();
    $$('.cat', host).forEach(el => before.set(el.dataset.id, el.getBoundingClientRect()));

    let moved = false;
    $$('.cat-grid', host).forEach(grid => {
      if (orderCards(grid, state.sort)) moved = true;
    });
    if (!moved || REDUCE) return;

    $$('.cat', host).forEach(el => {
      const from = before.get(el.dataset.id);
      if (!from) return;
      const to = el.getBoundingClientRect();
      const dx = from.left - to.left, dy = from.top - to.top;
      if (!dx && !dy) return;
      el.animate(
        [{ transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'none' }],
        { duration: 380, easing: 'cubic-bezier(.22,.61,.36,1)' }
      );
    });
  }

  const lang = () => (window.I18N ? I18N.lang : 'en');

  function paintSelection() {
    const ids = Array.from(state.cats);
    const sel = $('#catsSel');
    const clear = $('#catsClear');
    const space = $('#catSpace');
    const picked = $('#picked');

    if (sel) {
      if (!ids.length) sel.textContent = lang() === 'fr' ? 'aucune sélection' : 'none selected';
      else if (lang() === 'fr') sel.textContent = ids.length + (ids.length === 1 ? ' sélectionnée' : ' sélectionnées');
      else sel.textContent = ids.length + ' selected';
    }
    if (clear) clear.disabled = ids.length === 0;

    let total = 0, variable = false;
    for (const id of ids) {
      const c = catById(id);
      if (!c) continue;
      if (c.base) total += c.base;
      else variable = true;
    }

    if (space) {
      if (!ids.length) space.textContent = '—';
      else space.textContent = fmt(total) + (variable ? ' + variable' : '');
    }

    if (picked) {
      picked.innerHTML = ids.length
        ? ids.map(id => {
            const c = catById(id);
            return '<span class="pk">' + (c ? c.name : id) +
              '<button type="button" data-unpick="' + id + '" aria-label="Remove ' + id + '">' +
              '<svg viewBox="0 0 24 24" width="11" height="11" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>' +
              '</button></span>';
          }).join('')
        : '<p class="picked-empty" id="pickedEmpty">No category selected. Pick above.</p>';
    }
  }

  function wirePicked() {
    const picked = $('#picked');
    if (!picked) return;
    picked.addEventListener('click', e => {
      const b = e.target.closest('[data-unpick]');
      if (!b) return;
      const id = b.dataset.unpick;
      state.cats.delete(id);
      paintCatCards();
      flipChips(paintSelection);
    });
  }

  /* ---------------------------------------------------------------- api */
  async function api(path, opts) {
    const res = await fetch(API + path, Object.assign({
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      cache: 'no-store',
    }, opts || {}));
    let data = null;
    try { data = await res.json(); } catch (_) { data = null; }
    if (!res.ok) {
      const err = new Error((data && (data.error || data.message)) || ('HTTP ' + res.status));
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  async function apiReachable() {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 2600);
      const res = await fetch(API + '/api/health', { signal: ctrl.signal, cache: 'no-store' });
      clearTimeout(t);
      if (!res.ok) return false;
      const j = await res.json();
      state.api = true;
      state.apiKnown = true;
      setEngine(Boolean(j.engine));
      return true;
    } catch (_) {
      state.api = false;
      state.apiKnown = true;
      setEngine(false);
      return false;
    }
  }

  /* Prices live in the database: this repaints the cards the moment the API
     answers. If it never answers, the fallback constants stay on screen and
     the page still reads correctly from file://. */
  async function syncPlans() {
    try {
      const res = await fetch(API + '/api/plans', { cache: 'no-store' });
      if (!res.ok) return;
      const j = await res.json();
      state.railsSynced = true;

      let changed = false;

      const rails = Array.isArray(j.payments)
        ? j.payments.filter(x => x === 'ltc' || x === 'paypal')
        : (j.payments === 'ltc' || j.payments === 'paypal' ? [j.payments] : []);

      if (rails.join(',') !== state.rails.join(',')) {
        state.rails = rails;
        changed = true;
      }

      const ppReady = Boolean(j.paypal_ready);
      if (ppReady !== state.paypalReady) {
        state.paypalReady = ppReady;
        changed = true;
      }

      for (const p of PLANS) {
        const src = (j.plans || []).find(x => x.id === p.id);
        if (!src) continue;
        const now = src.price_cents / 100;
        const was = src.strike_cents == null ? null : src.strike_cents / 100;
        if (p.now !== now || p.was !== was ||
            p.lanes !== src.max_lanes || p.checks !== src.max_checks_per_day) changed = true;
        p.now = now;
        p.was = was;
        p.lanes = src.max_lanes;
        p.checks = src.max_checks_per_day;
      }
      if (changed) {
        renderPlans();
        paintPayTrust();
        paintRails();
        if (window.I18N) I18N.apply();
      }
    } catch (_) { /* no API: the fallback constants stand */ }
  }

  function setEngine(on) {
    const pill = $('#enginePill');
    if (!pill) return;
    pill.classList.toggle('on', on);
    $('#engineTxt').textContent = on ? 'live' : 'offline';
  }

  async function loadSession() {
    if (!state.api) { paintAccount(); return; }
    try {
      const me = await api('/api/me');
      state.user = me.user || null;
      state.license = me.license || null;
    } catch (_) {
      state.user = null;
      state.license = null;
    }
    paintAccount();
    /* A run survives a reload. Re-attach the stream and repaint the panels so
       the console shows the truth instead of a fresh, idle shell. */
    if (wireChecker.attach) wireChecker.attach();
  }

  /* ------------------------------------------------------------ account */
  function avatarUrl(user) {
    if (!user || !user.avatar) return null;
    const ext = String(user.avatar).startsWith('a_') ? 'gif' : 'png';
    return 'https://cdn.discordapp.com/avatars/' + user.discord_id + '/' + user.avatar + '.' + ext + '?size=128';
  }

  function paintAvatar(el, user, fallbackLetter) {
    if (!el) return;
    const url = avatarUrl(user);
    if (url) {
      el.innerHTML = '<img src="' + url + '" alt="" loading="lazy" referrerpolicy="no-referrer">';
    } else {
      const name = (user && (user.global_name || user.username)) || '';
      el.textContent = (fallbackLetter || name.charAt(0) || '?').toUpperCase();
    }
  }

  function planLabel(id) {
    const p = PLANS.find(x => x.id === id);
    return p ? p.name : (id || '—');
  }

  function fmtDate(iso) {
    if (!iso) return 'never';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function paintAccount() {
    const user = state.user;

    $('#authNm').textContent = user
      ? (user.global_name || user.username || 'Account')
      : 'Sign in';
    paintAvatar($('#authAv'), user, '?');

    const profile = $('#profile');
    profile.hidden = !user;
    if (user) {
      paintAvatar($('#pav'), user, '?');
      $('#pName').textContent = user.global_name || user.username;
      $('#pId').textContent = '@' + user.username + ' · ' + user.discord_id;
    }

    $('#drawerLogin').hidden = Boolean(user);
    $('#guestBlurb').hidden = Boolean(user);
    $('#drawerLogout').hidden = !user;
    $('#installCard').hidden = !user;

    /* The owner panel is a link, not a secret: the server refuses every route
       to anyone else, and the id list lives in .env. Hiding the link is only
       manners. */
    const own = Boolean(user && user.is_admin);
    const na = $('#navAdmin');
    if (na) na.hidden = !own;
    const da = $('#drawerAdmin');
    if (da) da.hidden = !own;

    const lic = state.license;
    const vault = $('#vault');
    vault.hidden = !lic;
    if (lic) {
      $('#vaultKey').textContent = lic.key_display || lic.key || '—';
      $('#vPlan').textContent = planLabel(lic.plan_id);
      $('#vLanes').textContent = lic.max_lanes != null ? String(lic.max_lanes) : '—';
      $('#vExp').textContent = lic.expires_at ? fmtDate(lic.expires_at) : 'never';
      $('#vChecks').textContent = fmt(lic.checks_today || 0) +
        (lic.max_checks_per_day ? ' / ' + fmt(lic.max_checks_per_day) : '');
      const dead = lic.revoked;
      const st = $('#vState');
      st.textContent = dead ? 'revoked' : 'active';
      st.classList.toggle('dead', Boolean(dead));
      $('#vNote').textContent = dead
        ? 'This key was revoked. Open a ticket in Discord if that is unexpected.'
        : 'Binding is permanent. Keep the string somewhere safe — it is also here, forever.';
    }

    if (lic && lic.max_lanes) {
      const lanes = $('#lanes');
      lanes.max = String(lic.max_lanes);
      if (state.lanes > lic.max_lanes) {
        state.lanes = lic.max_lanes;
        lanes.value = String(state.lanes);
        $('#lanesLbl').textContent = String(state.lanes);
        $('#tLanes').textContent = String(state.lanes);
      }
      $('#lanesMax').textContent = String(lic.max_lanes);
      $('#planTag').textContent = planLabel(lic.plan_id);
    }

    paintGate();
    if (window.I18N) I18N.apply();
  }

  function paintGate() {
    const gate = $('#gate');
    const body = $('#checkerBody');
    if (!gate || !body) return;

    const live = Boolean(state.license && !state.license.revoked);
    gate.hidden = live;
    body.hidden = !live;

    if (live) return;

    if (!state.user) {
      $('#gateTitle').textContent = 'VoidTag is locked';
      $('#gateBody').textContent =
        'Sign in with Discord and load a key to open the engine. Keys are issued by the server the moment a payment verifies.';
      $('#gateLogin').textContent = 'Sign in with Discord';
    } else {
      $('#gateTitle').textContent = 'No active key on this account';
      $('#gateBody').textContent =
        'Your account is linked but no key is active on it. Buy a tier, or paste a key you were given — the gate opens as soon as it binds.';
      $('#gateLogin').textContent = 'See plans';
    }
    if (window.I18N) I18N.apply();
  }

  function setDrawer(open) {
    const drawer = $('#drawer');
    const scrim = $('#scrim');
    drawer.hidden = false;
    scrim.hidden = false;
    requestAnimationFrame(() => drawer.classList.toggle('open', open));
    document.body.classList.toggle('locked', open);
    $('#authBtn').setAttribute('aria-expanded', String(open));
    if (!open) {
      setTimeout(() => {
        if (!drawer.classList.contains('open')) {
          drawer.hidden = true;
          scrim.hidden = true;
        }
      }, 470);
    }
  }

  function toast(msg, ms, action) {
    const host = $('#toasts');
    if (!host) return;
    const el = document.createElement('div');
    el.className = 'toast';

    const span = document.createElement('span');
    span.textContent = msg;
    el.appendChild(span);

    if (action) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'toast-act';
      b.textContent = action.label;
      b.addEventListener('click', () => {
        action.fn();
        el.classList.add('out');
        setTimeout(() => el.remove(), 320);
      });
      el.appendChild(b);
    }

    host.appendChild(el);
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 320);
    }, ms || 3000);
  }

  /* ------------------------------------------------------------- motion kit
     Six small behaviours, each one tied to a control that already exists.
     Everything is transform/opacity, everything bails under reduced-motion,
     and every loop is bounded. */

  const REDUCE = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const FINE = Boolean(window.matchMedia && window.matchMedia('(pointer: fine)').matches);

  /* A number that slides to its target. One rAF handle per element, so a new
     call interrupts the previous one instead of stacking. */
  const ticking = new WeakMap();
  function countTo(el, value, ms) {
    if (!el) return;
    const to = Number(value) || 0;
    const prev = ticking.get(el);
    if (prev) cancelAnimationFrame(prev);
    if (REDUCE) { el.textContent = fmt(to); return; }

    const from = Number(el.dataset.num || 0);
    if (from === to) { el.textContent = fmt(to); return; }

    const dur = ms || 460;
    const t0 = performance.now();
    const step = now => {
      const p = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - p, 3);
      el.textContent = fmt(Math.round(from + (to - from) * e));
      if (p < 1) ticking.set(el, requestAnimationFrame(step));
      else {
        el.dataset.num = String(to);
        el.textContent = fmt(to);
        ticking.delete(el);
      }
    };
    ticking.set(el, requestAnimationFrame(step));
  }

  /* The pointer pulls a primary button a few pixels toward it. Fine pointers
     only — on touch it would just fight the tap. */
  function initMagnetic() {
    if (REDUCE || !FINE) return;
    $$('.btn-primary, .pay-btn, .dh-btns .btn-primary').forEach(btn => {
      let raf = 0;
      const move = e => {
        const r = btn.getBoundingClientRect();
        if (!r.width) return;
        const dx = (e.clientX - (r.left + r.width / 2)) / r.width;
        const dy = (e.clientY - (r.top + r.height / 2)) / r.height;
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(() => {
          btn.style.transform =
            'translate3d(' + (dx * 9).toFixed(2) + 'px,' + (dy * 5).toFixed(2) + 'px,0)';
        });
      };
      const reset = () => {
        cancelAnimationFrame(raf);
        btn.style.transform = '';
      };
      btn.addEventListener('pointermove', move);
      btn.addEventListener('pointerleave', reset);
      btn.addEventListener('pointercancel', reset);
      btn.addEventListener('pointerdown', reset);   // let the CSS press take over
    });
  }

  /* Views enter from the side the nav says they are on: forward goes right,
     back goes left. Nothing animates on the first paint. */
  const VIEW_ORDER = ['home', 'checker', 'pricing', 'checkout', 'docs', 'faq', 'discord'];
  function slideView(el, dir) {
    if (!el || REDUCE) return;
    const cls = dir > 0 ? 'slide-fwd' : 'slide-back';
    el.classList.remove('slide-fwd', 'slide-back');
    void el.offsetWidth;
    el.classList.add(cls);
    el.addEventListener('animationend', () => el.classList.remove(cls), { once: true });
  }

  /* Chips animate between their old and new slots. Keys come from the same
     data attribute the chip already carries, so no bookkeeping is needed. */
  function flipChips(mutate) {
    const host = $('#picked');
    if (!host || REDUCE) { mutate(); return; }
    const before = new Map();
    $$('.pk', host).forEach(el => {
      before.set(el.dataset.unpick || el.textContent, el.getBoundingClientRect());
    });
    mutate();
    $$('.pk', host).forEach(el => {
      const key = el.dataset.unpick || el.textContent;
      const from = before.get(key);
      if (!from) {
        el.animate(
          [{ opacity: 0, transform: 'scale(.92)' }, { opacity: 1, transform: 'none' }],
          { duration: 220, easing: 'cubic-bezier(.22,.61,.36,1)' }
        );
        return;
      }
      const to = el.getBoundingClientRect();
      const dx = from.left - to.left, dy = from.top - to.top;
      if (!dx && !dy) return;
      el.animate(
        [{ transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'none' }],
        { duration: 260, easing: 'cubic-bezier(.22,.61,.36,1)' }
      );
    });
  }

  /* Bento cells clamp on a phone; a cell whose text is actually cut becomes a
     tap target. On desktop nothing overflows, so nothing pretends to be one. */
  function initExpanders() {
    const bento = $('.bento');
    if (!bento) return;
    const cells = $$('.cell', bento);

    const measure = () => {
      cells.forEach(c => {
        const p = $('p', c);
        const cut = Boolean(p) && p.scrollHeight - p.clientHeight > 4;
        c.classList.toggle('can-expand', cut);
        if (!cut) c.classList.remove('open');
      });
    };

    measure();
    window.addEventListener('resize', measure, { passive: true });

    bento.addEventListener('click', e => {
      const cell = e.target.closest('.cell.can-expand');
      if (!cell) return;
      cell.classList.toggle('open');
    });
  }

  /* A proxy list is a file most of the time. Drop it on the pool field and the
     lines land in the textarea; nothing is sent anywhere until Start. */
  function initProxyDrop() {
    const ta = $('#pool');
    if (!ta) return;
    const zone = ta.closest('.field') || ta;
    zone.dataset.dropHint = window.I18N ? I18N.t('Drop a proxy list') : 'Drop a proxy list';

    const hasFiles = e => Boolean(e.dataTransfer) &&
      Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') !== -1;

    zone.addEventListener('dragover', e => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      zone.classList.add('drop');
    });

    zone.addEventListener('dragleave', e => {
      if (zone.contains(e.relatedTarget)) return;
      zone.classList.remove('drop');
    });

    zone.addEventListener('drop', e => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      zone.classList.remove('drop');

      const file = e.dataTransfer.files[0];
      if (!file) return;
      if (file.size > 2 * 1024 * 1024) {
        toast('That file is over 2 MB — split it first', 3600);
        return;
      }

      const reader = new FileReader();
      reader.onerror = () => toast('Could not read that file', 3200);
      reader.onload = () => {
        const lines = String(reader.result || '')
          .split(/\r?\n/)
          .map(s => s.trim())
          .filter(s => s && s.charAt(0) !== '#');
        if (!lines.length) { toast('No proxy lines in that file', 3200); return; }
        const current = ta.value.trim();
        ta.value = (current ? current + '\n' : '') + lines.join('\n');
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        toast(lines.length + ' lines loaded from ' + file.name, 3400);
      };
      reader.readAsText(file);
    });

    /* A file dropped anywhere else would navigate the page away from the file
       protocol. Swallow it outside the field, leave the field's handler alone. */
    ['dragover', 'drop'].forEach(evt => {
      document.addEventListener(evt, e => {
        if (zone.contains(e.target)) return;
        if (!e.dataTransfer) return;
        if (Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') === -1) return;
        e.preventDefault();
      });
    });
  }

  /* ------------------------------------------------------------- routing */
  const TITLES = {
    home: 'VOIDTAG — Discord handle intelligence',
    checker: 'VoidTag — checker',
    pricing: 'Pricing — VOIDTAG',
    checkout: 'Checkout — VOIDTAG',
    docs: 'Docs — VOIDTAG',
    faq: 'FAQ - VOIDTAG',
    discord: 'Discord - VOIDTAG',
    privacy: 'Privacy - VOIDTAG',
    admin: 'Owner — VOIDTAG',
  };

  function moveInk() {
    const nav = $('#nav');
    const ink = $('#navInk');
    if (!nav || !ink) return;
    const on = $('a.on', nav);
    if (!on) { ink.classList.remove('ready'); return; }
    ink.style.width = on.offsetWidth + 'px';
    ink.style.transform = 'translate3d(' + on.offsetLeft + 'px,0,0)';
    ink.classList.add('ready');
  }

  function route() {
    const raw = location.hash.replace(/^#\/?/, '') || 'home';
    const parts = raw.split('?');
    const name = parts[0];
    const params = new URLSearchParams(parts[1] || '');
    const view = Object.prototype.hasOwnProperty.call(TITLES, name) ? name : 'home';

    if (params.get('auth') === 'failed') toast('Discord sign-in was cancelled or refused', 3600);
    if (params.get('auth') === 'ok') toast('Signed in with Discord');

    const paid = params.get('paid');
    if (paid) {
      toast('Payment returned — waiting for verification', 4200);
      pollOrder(paid);
    }

    /* The invoice view is opened with its plan in the query, then the query is
       stripped so a refresh does not re-open a second invoice. */
    if (view === 'checkout') {
      let planId = params.get('plan');
      if (!planId) {
        try { planId = sessionStorage.getItem('vt_plan'); } catch (_) { planId = null; }
      }
      startCheckout(planId || 'day');
    } else if (state.view === 'checkout') {
      stopCheckout();
      state.checkout = null;
    }

    if (params.toString()) history.replaceState(null, '', '#/' + view);

    const changed = view !== state.view;
    const from = state.view;
    state.view = view;

    $$('.view').forEach(v => { v.hidden = v.dataset.view !== view; });
    $$('#nav a').forEach(a => a.classList.toggle('on', a.dataset.view === view));
    $$('#dock a').forEach(a => a.classList.toggle('on', a.dataset.view === view));
    document.title = window.I18N ? I18N.t(TITLES[view]) : TITLES[view];

    if (changed) {
      if ($('#drawer').classList.contains('open')) setDrawer(false);
      window.scrollTo(0, 0);
      const a = VIEW_ORDER.indexOf(from), b = VIEW_ORDER.indexOf(view);
      if (a !== -1 && b !== -1) slideView($('#view-' + view), b > a ? 1 : -1);
      logVisit(view);
    }
    if (view === 'admin') ensureAdmin();
    requestAnimationFrame(moveInk);
    observeReveals();
    trackProgress();
    if (window.I18N) I18N.apply();
  }

  async function pollOrder(ref) {
    if (state.polling) clearInterval(state.polling);
    let tries = 0;
    state.polling = setInterval(async () => {
      tries += 1;
      if (tries > 12) {
        clearInterval(state.polling);
        state.polling = null;
        toast('Still pending — your key lands in the vault once PayPal confirms', 5000);
        return;
      }
      try {
        const o = await api('/api/order/' + encodeURIComponent(ref));
        if (o && o.status === 'approved') {
          clearInterval(state.polling);
          state.polling = null;
          await loadSession();
          toast('Payment verified — key is in your vault', 4600);
          setDrawer(true);
        }
      } catch (_) { /* server may still be writing; keep polling */ }
    }, 2500);
  }

  /* --------------------------------------------------------------- owner */
  /* One row per view, one day bucket, no cookie. It answers "is anyone in the
     shop" and nothing else — there is no identifier in the payload. */
  function logVisit(view) {
    if (location.protocol === 'file:' || !state.api) return;
    const path = '#/' + view;
    try {
      const last = sessionStorage.getItem('vt_last_visit');
      if (last === path) return;                 /* a reload is not a visit */
      sessionStorage.setItem('vt_last_visit', path);
    } catch (_) { /* private mode: still count it */ }

    fetch(API + '/api/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      cache: 'no-store',
      body: JSON.stringify({ path }),
    }).catch(() => { /* a lost visit row is not worth a toast */ });
  }

  async function ensureAdmin() {
    if (!state.api && !state.apiKnown) await apiReachable();
    if (!state.user) await loadSession();

    const ok = Boolean(state.user && state.user.is_admin);
    const link = $('#navAdmin');
    if (link) link.hidden = !ok;

    if (!ok) {
      /* Signed out on the owner URL: straight to Discord and back here after.
         Signed in with another account: the panel stays shut. */
      if (!state.user && state.api) {
        toast(tr('Sign in with Discord to open the owner panel'), 2600);
        goLogin('#/admin');
        return;
      }
      toast(I18N.t('That page belongs to the owner'), 3600);
      if (location.hash !== '#/home') location.replace('#/home');
      return;
    }
    paintAdmin();
  }

  function adEmpty(tbody, cols, text) {
    tbody.innerHTML = '<tr><td colspan="' + cols + '" class="ad-empty">' + esc(text) + '</td></tr>';
  }

  function planName(id) {
    const p = PLANS.find(x => x.id === id);
    return p ? p.name : (id || '—');
  }

  async function paintAdmin() {
    const orders = $('#adOrders tbody');
    if (!orders) return;

    let j;
    try {
      j = await api('/api/admin/summary');
    } catch (err) {
      adEmpty(orders, 6, 'Could not read the summary.');
      return;
    }

    const t = j.totals || {};
    $('#adVisitsToday').textContent = fmt(t.visits_today || 0);
    $('#adVisits7').textContent = fmt(t.visits_7d || 0);
    $('#adUsers').textContent = fmt(t.users || 0);
    $('#adUsersDay').textContent = fmt(t.users_24h || 0);
    $('#adKeysActive').textContent = fmt(t.licenses_active || 0);
    $('#adKeysTotal').textContent = fmt(t.licenses_total || 0);
    $('#adRevenue').textContent = money((t.revenue_cents || 0) / 100);
    $('#adOrdersPaid').textContent = fmt(t.orders_approved || 0);

    /* orders */
    const rows = j.recent_orders || [];
    if (!rows.length) {
      adEmpty(orders, 6, 'No orders yet.');
    } else {
      orders.innerHTML = rows.map(o => {
        const status = o.status === 'approved'
          ? '<span class="ad-tag ok">paid</span>'
          : o.status === 'pending'
            ? '<span class="ad-tag wait">pending</span>'
            : '<span class="ad-tag dead">' + esc(o.status) + '</span>';
        const rail = o.chain === 'paypal'
          ? 'PayPal'
          : o.chain === 'ltc' ? 'LTC' : '—';
        return '<tr>' +
          '<td class="mono">' + esc(o.ref) + '</td>' +
          '<td>' + esc(planName(o.plan_id)) + '</td>' +
          '<td class="mono">' + esc(money((o.amount_cents || 0) / 100)) + '</td>' +
          '<td>' + rail + '</td>' +
          '<td>' + status + '</td>' +
          '<td class="ad-dim">' + esc(fmtDate(o.created_at)) + '</td>' +
        '</tr>';
      }).join('');
    }

    /* accounts */
    const users = $('#adUsersList tbody');
    const urows = j.recent_users || [];
    if (!urows.length) {
      adEmpty(users, 4, 'No accounts yet.');
    } else {
      users.innerHTML = urows.map(u => (
        '<tr>' +
        '<td>' + esc(u.global_name || u.username) + (u.is_admin ? ' <span class="ad-tag own">owner</span>' : '') + '</td>' +
        '<td class="mono ad-dim">' + esc(u.discord_id) + '</td>' +
        '<td class="ad-dim">' + esc(fmtDate(u.created_at)) + '</td>' +
        '<td class="ad-dim">' + esc(fmtDate(u.last_login_at)) + '</td>' +
        '</tr>'
      )).join('');
    }

    /* keys */
    const keys = $('#adKeysList tbody');
    const krows = j.recent_keys || [];
    if (!krows.length) {
      adEmpty(keys, 5, 'No keys issued yet.');
    } else {
      keys.innerHTML = krows.map(k => (
        '<tr>' +
        '<td class="mono">' + esc(k.key_masked) + (k.revoked ? ' <span class="ad-tag dead">revoked</span>' : '') + '</td>' +
        '<td>' + esc(planName(k.plan_id)) + '</td>' +
        '<td class="mono ad-dim">' + esc(k.discord_id) + '</td>' +
        '<td class="ad-dim">' + esc(k.expires_at ? fmtDate(k.expires_at) : 'never') + '</td>' +
        '<td><button class="mini" type="button" data-revoke="' + esc(k.key) + '">Revoke</button></td>' +
        '</tr>'
      )).join('');
    }

    /* paths */
    const paths = $('#adPaths tbody');
    const prows = j.top_paths || [];
    if (!prows.length) {
      adEmpty(paths, 2, 'No visits recorded yet.');
    } else {
      paths.innerHTML = prows.map(p => (
        '<tr><td class="mono">' + esc(p.path) + '</td><td class="mono">' + fmt(p.n) + '</td></tr>'
      )).join('');
    }

    if (window.I18N) I18N.apply();
  }

  function adSay(el, kind, text) {
    if (!el) return;
    el.className = 'ad-out' + (kind ? ' ' + kind : '');
    el.textContent = text;
  }

  function wireAdmin() {
    const refresh = $('#adRefresh');
    if (refresh) refresh.addEventListener('click', () => paintAdmin());

    const gen = $('#adGen');
    if (gen) {
      gen.addEventListener('click', async () => {
        const out = $('#adGenOut');
        const id = ($('#adGenId').value || '').trim();
        const plan = $('#adGenPlan').value;
        if (!/^\d{5,32}$/.test(id)) { adSay(out, 'err', 'A Discord id is 17 to 20 digits.'); return; }

        gen.disabled = true;
        adSay(out, '', 'Issuing…');
        try {
          const r = await api('/api/admin/genkey', {
            method: 'POST',
            body: JSON.stringify({ discord_id: id, plan }),
          });
          adSay(out, 'ok', r.key + ' — ' + tr('Issued. Expires {d}',
            { d: r.expires_at ? fmtDate(r.expires_at) : 'never' }));
          paintAdmin();
        } catch (err) {
          adSay(out, 'err', err.message === 'ALREADY_CLAIMED'
            ? I18N.t('That account already claimed a free key.')
            : tr('Not issued ({e}).', { e: err.message || 'error' }));
        } finally {
          gen.disabled = false;
        }
      });
    }

    const rev = $('#adRev');
    if (rev) {
      rev.addEventListener('click', async () => {
        const out = $('#adRevOut');
        const key = ($('#adRevKey').value || '').trim();
        if (!key) { adSay(out, 'err', 'Paste a key first.'); return; }
        rev.disabled = true;
        adSay(out, '', 'Revoking…');
        try {
          const r = await api('/api/admin/revoke', {
            method: 'POST',
            body: JSON.stringify({ key, reason: 'panel' }),
          });
          adSay(out, 'ok', r.key + ' revoked.');
          $('#adRevKey').value = '';
          paintAdmin();
        } catch (err) {
          adSay(out, 'err', tr('Not revoked ({e}).', { e: err.message || 'error' }));
        } finally {
          rev.disabled = false;
        }
      });
    }

    /* One delegated listener: the key table is repainted on every refresh. */
    const keys = $('#adKeysList');
    if (keys) {
      keys.addEventListener('click', async ev => {
        const btn = ev.target.closest('[data-revoke]');
        if (!btn) return;
        const key = btn.dataset.revoke;
        btn.disabled = true;
        try {
          await api('/api/admin/revoke', {
            method: 'POST',
            body: JSON.stringify({ key, reason: 'panel' }),
          });
          toast(key + ' revoked');
          paintAdmin();
        } catch (err) {
          toast('Not revoked (' + (err.message || 'error') + ')', 3600);
          btn.disabled = false;
        }
      });
    }
  }

  function trackProgress() {
    const i = $('#prog');
    if (!i) return;
    const max = document.documentElement.scrollHeight - window.innerHeight;
    const p = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
    i.style.transform = 'scaleX(' + p.toFixed(4) + ')';
  }

  /* -------------------------------------------------------------- reveals */
  let io = null;
  function observeReveals() {
    const targets = $$('.reveal:not(.in), .track-i:not(.in)');
    if (!('IntersectionObserver' in window)) {
      targets.forEach(t => t.classList.add('in'));
      return;
    }
    if (!io) {
      io = new IntersectionObserver(entries => {
        entries.forEach(e => {
          if (e.isIntersecting) {
            e.target.classList.add('in');
            io.unobserve(e.target);
          }
        });
      }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    }
    targets.forEach(t => io.observe(t));
  }

  /* ---------------------------------------------------------------- snow */
  function initSnow() {
    const canvas = $('#snow');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let flakes = [], raf = 0, last = 0, w = 0, h = 0;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.round(Math.min(90, (w * h) / 26000));
      flakes = new Array(count).fill(0).map(() => ({
        x: Math.random() * w,
        y: Math.random() * h,
        r: 0.5 + Math.random() * 1.6,
        vy: 6 + Math.random() * 20,
        vx: -6 + Math.random() * 12,
        a: 0.12 + Math.random() * 0.4,
        ph: Math.random() * Math.PI * 2,
      }));
    }

    function frame(t) {
      const dt = Math.min(0.05, (t - last) / 1000 || 0.016);
      last = t;
      ctx.clearRect(0, 0, w, h);
      for (const f of flakes) {
        f.ph += dt * 0.7;
        f.y += f.vy * dt;
        f.x += (f.vx + Math.sin(f.ph) * 9) * dt;
        if (f.y - f.r > h) { f.y = -f.r * 2; f.x = Math.random() * w; }
        if (f.x < -8) f.x = w + 8;
        else if (f.x > w + 8) f.x = -8;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(206,198,245,' + f.a + ')';
        ctx.fill();
      }
      raf = requestAnimationFrame(frame);
    }

    const start = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } };
    const stop  = () => { if (raf) { cancelAnimationFrame(raf); raf = 0; } };

    resize();
    if (!reduced) start();
    window.addEventListener('resize', resize, { passive: true });
    document.addEventListener('visibilitychange', () => (document.hidden ? stop() : (!reduced && start())));

    $('#snowBtn').addEventListener('click', () => {
      const off = document.body.classList.toggle('snow-off');
      $('#snowBtn').setAttribute('aria-pressed', String(!off));
      $('#snowState').textContent = off ? 'calm' : 'snow';
      if (off) stop(); else { resize(); start(); }
    });
  }

  /* ----------------------------------------------------------- pointer fx */
  function initPointer() {
    const spot = $('#spot');
    const spec = $('#spec');
    if (window.matchMedia('(pointer: coarse)').matches) return;

    let sx = 0, sy = 0, queued = false;
    document.addEventListener('pointermove', e => {
      sx = e.clientX;
      sy = e.clientY;
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        if (spot) spot.style.transform = 'translate3d(' + sx + 'px,' + sy + 'px,0)';
        if (spec) {
          const r = spec.getBoundingClientRect();
          if (sx > r.left - 120 && sx < r.right + 120 && sy > r.top - 120 && sy < r.bottom + 120) {
            const px = (sx - r.left) / r.width;
            const py = (sy - r.top) / r.height;
            spec.style.setProperty('--mx', (px * 100).toFixed(1) + '%');
            spec.style.setProperty('--my', (py * 100).toFixed(1) + '%');
            spec.style.setProperty('--ty', ((px - 0.5) * 7).toFixed(2) + 'deg');
            spec.style.setProperty('--tx', ((0.5 - py) * 6).toFixed(2) + 'deg');
          } else {
            spec.style.setProperty('--tx', '0deg');
            spec.style.setProperty('--ty', '0deg');
          }
        }
      });
    }, { passive: true });

    if (spot) spot.style.transform = 'translate3d(-999px,-999px,0)';
  }

  /* ------------------------------------------------------------- console */
  function logLine(name, extra, cls) {
    const log = $('#log');
    if (!log) return;
    const row = document.createElement('div');
    row.className = 'ln';
    const t = new Date();
    const stamp = String(t.getHours()).padStart(2, '0') + ':' +
                  String(t.getMinutes()).padStart(2, '0') + ':' +
                  String(t.getSeconds()).padStart(2, '0');
    row.innerHTML = '<span class="ln-t">' + stamp + '</span>' +
      '<span class="ln-h">' + name + '</span>' +
      '<span class="ln-v ' + (cls || 'v-invalid') + '">' + (extra || '') + '</span>';
    log.insertBefore(row, log.firstChild);
    while (log.children.length > 120) log.removeChild(log.lastChild);
  }

  function countPool() {
    const raw = $('#pool').value || '';
    const n = raw.split(/\r?\n/).map(s => s.trim()).filter(Boolean).length;
    $('#poolStat').textContent = n ? n + ' entries' : '—';
    return n;
  }

  function wireChecker() {
    const lanes = $('#lanes');
    if (!lanes) return;

    lanes.addEventListener('input', () => {
      state.lanes = Number(lanes.value);
      $('#lanesLbl').textContent = String(state.lanes);
      $('#tLanes').textContent = String(state.lanes);
    });
    $('#lanesLbl').textContent = String(state.lanes);

    $('#modeSeg').addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      state.mode = b.dataset.mode;
      $$('#modeSeg button').forEach(x => x.classList.toggle('on', x === b));
    });

    $('#pool').addEventListener('input', countPool);

    $$('.ctab').forEach(tab => {
      tab.addEventListener('click', () => {
        const pane = tab.dataset.pane;
        $$('.ctab').forEach(t => t.classList.toggle('on', t === tab));
        $$('.cbody[data-pane]').forEach(p => { p.hidden = p.dataset.pane !== pane; });
      });
    });

    /* ------------------------------------------------------------------
       The run. Everything below the start button is driven by one SSE
       stream: the server pushes a log line, a hit, a counter snapshot and a
       state change, and this paints them. No polling, no invented numbers —
       a lane that has not checked anything shows zero.
       ------------------------------------------------------------------ */
    const run = { job: null, status: 'stopped', src: null, cps: 0 };
    const VERDICT_CLS = { OPEN: 'v-open', TAKEN: 'v-taken', INVALID: 'v-invalid' };

    function setRunState(status) {
      run.status = status;
      const pill = $('#jobState');
      if (pill) pill.textContent = status;
      const pause = $('#btnPause');
      if (pause) {
        pause.disabled = status !== 'running' && status !== 'paused';
        const label = pause.querySelector('span') || pause;
        label.textContent = status === 'paused' ? 'Resume' : 'Pause';
      }
      if ($('#btnStop')) $('#btnStop').disabled = status !== 'running' && status !== 'paused';
      if ($('#btnStart')) $('#btnStart').disabled = status === 'running' || status === 'paused';
    }

    function paintTele(c) {
      const checked = Number(c.checked || 0);
      const open = Number(c.open || 0);
      run.cps = Number(c.cps || 0);
      $('#tChecked').textContent = fmt(checked);
      $('#tOpen').textContent = fmt(open);
      $('#tCps').textContent = run.cps ? String(run.cps) : '0';
      if (c.lanes) {
        $('#tLanes').textContent = String(c.lanes);
        $('#lanes').value = String(Math.min(Number($('#lanes').value), c.lanes));
        $('#lanesLbl').textContent = String(c.lanes);
      }
      const rate = $('#consoleRate');
      if (rate) rate.textContent = run.status === 'running' ? run.cps + '/s' : (run.status === 'paused' ? 'paused' : 'idle');
      const budget = Number(c.budget || 0);
      if ($('#phaseBar') && budget > 0) {
        $('#phaseBar').style.width = Math.min(100, (checked / budget) * 100).toFixed(2) + '%';
      }
      const jobId = $('#jobId');
      if (jobId && run.job) jobId.textContent = 'job ' + String(run.job).slice(4, 12);
      window.I18N && I18N.apply();
    }

    function addHitRow(handle, cat, at) {
      const body = $('#hitsBody');
      if (!body) return;
      const tr = document.createElement('tr');
      const when = at ? new Date(at) : new Date();
      tr.innerHTML =
        '<td class="mono">' + handle + '</td>' +
        '<td class="mono">' + (cat || '—') + '</td>' +
        '<td class="mono">' + String(when.getHours()).padStart(2, '0') + ':' +
          String(when.getMinutes()).padStart(2, '0') + '</td>' +
        '<td><button class="mini" type="button">copy</button></td>';
      tr.querySelector('button').addEventListener('click', () => {
        navigator.clipboard?.writeText(handle);
        toast(handle + ' copied', 1800);
      });
      body.insertBefore(tr, body.firstChild);
      while (body.children.length > 200) body.removeChild(body.lastChild);
      if ($('#hitsEmpty')) $('#hitsEmpty').hidden = true;
    }

    function paintPool(grid) {
      const host = $('#poolGrid');
      if (!host) return;
      host.innerHTML = (grid || []).map(p => {
        const state = p.state || (p.ok ? 'alive' : p.ok === false ? 'dead' : 'unknown');
        const cls = state === 'alive' ? 'ok' : state === 'banned' ? 'warn' : state === 'dead' ? 'bad' : '';
        return '<div class="pool-cell ' + cls + '">' +
          '<b class="mono">' + p.label + '</b>' +
          '<span class="mono">' + (state === 'alive' && p.latency_ms != null ? p.latency_ms + ' ms' : state) + '</span>' +
        '</div>';
      }).join('');
      if ($('#poolEmpty')) $('#poolEmpty').hidden = (grid || []).length > 0;
      if ($('#poolStat')) {
        const alive = (grid || []).filter(p => (p.state || (p.ok ? 'alive' : '')) === 'alive').length;
        $('#poolStat').textContent = grid && grid.length ? alive + '/' + grid.length + ' alive' : '—';
      }
    }

    function loadHits() {
      if (!state.license) return;
      api('/api/hits?limit=100').then(r => {
        const body = $('#hitsBody');
        if (!body) return;
        body.innerHTML = '';
        (r.hits || []).slice().reverse().forEach(h => addHitRow(h.username, h.preset, h.checked_at));
        if ($('#hitsEmpty')) $('#hitsEmpty').hidden = (r.hits || []).length > 0;
      }).catch(() => {});
    }

    function closeStream() {
      if (run.src) { run.src.close(); run.src = null; }
    }

    function openStream(job) {
      closeStream();
      run.job = job;
      if (!window.EventSource) return;
      const src = new EventSource(API + '/api/stream?job=' + encodeURIComponent(job));
      run.src = src;

      src.onmessage = e => {
        let ev;
        try { ev = JSON.parse(e.data); } catch (_) { return; }
        switch (ev.t) {
          case 'hello':
            setRunState(ev.status);
            paintTele(ev);
            break;
          case 'stat':
            paintTele(ev);
            break;
          case 'log':
            logLine(ev.name, ev.extra, ev.cls);
            break;
          case 'hit':
            addHitRow(ev.handle, ev.cat, ev.at);
            toast('OPEN · ' + ev.handle, 3000);
            break;
          case 'pool':
            paintPool(ev.proxies);
            break;
          case 'state':
            setRunState(ev.status);
            if (ev.status === 'done' || ev.status === 'stopped') {
              const rate = $('#consoleRate');
              if (rate) rate.textContent = 'idle';
              setTimeout(closeStream, 400);
              if (ev.reason === 'cap') toast('Daily limit reached for this key', 4200);
              if (ev.reason === 'no_proxy') toast('No proxy left that reaches Discord', 4200);
            }
            break;
          default: break;
        }
      };

      src.onerror = () => {
        /* EventSource reconnects on its own. If the job is gone the server
           answers 404 and the browser stops retrying. */
      };
    }

    function engineError(err) {
      const code = (err.data && err.data.error) || err.message;
      const map = {
        NO_PROXY: 'Paste at least one working proxy — BYOP',
        PICK_CATEGORY: 'Pick at least one category',
        JOB_RUNNING: 'A run is already live on this key',
        NO_LICENSE: 'No active key on this account',
        DAILY_CAP: 'Daily limit reached — resets at 00:00 UTC',
        EXPORT_LOCKED: 'CSV export starts on the 24 h tier',
        NO_JOB: 'Nothing is running',
        UNAUTHENTICATED: 'Sign in with Discord first',
      };
      logLine('engine', map[code] || String(code).slice(0, 40), 'v-rate');
      toast(map[code] || 'The engine refused that request', 4200);
    }

    async function startRun() {
      if (!state.api) { toast('The API is not running — start the server first', 3600); return; }
      if (!state.cats.size) { toast('Pick at least one category first', 3400); return; }
      if (!countPool()) { toast('Paste at least one proxy — BYOP', 3400); return; }

      const btn = $('#btnStart');
      btn.disabled = true;
      try {
        const r = await api('/api/scan/start', {
          method: 'POST',
          body: JSON.stringify({
            categories: Array.from(state.cats),
            mode: state.mode,
            lanes: state.lanes,
            pool: $('#pool').value,
          }),
        });
        $('#log').innerHTML = '';
        $('#phaseBar').style.width = '0%';
        run.job = r.job_id;
        setRunState('running');
        logLine('engine', 'run ' + String(r.job_id).slice(4, 12) + ' · ' + r.lanes + ' lanes', 'v-open');
        openStream(r.job_id);
      } catch (err) {
        engineError(err);
      } finally {
        if (run.status !== 'running') btn.disabled = false;
      }
    }

    async function pauseRun() {
      if (!run.job) return;
      const going = run.status === 'running' ? 'pause' : 'resume';
      try {
        const r = await api('/api/scan/' + going, { method: 'POST', body: JSON.stringify({ job: run.job }) });
        setRunState(r.status);
        logLine('engine', going === 'pause' ? 'paused' : 'resumed', 'v-invalid');
      } catch (err) { engineError(err); }
    }

    async function stopRun() {
      if (!run.job) return;
      try {
        await api('/api/scan/stop', { method: 'POST', body: JSON.stringify({ job: run.job }) });
        setRunState('stopped');
        logLine('engine', 'stopped', 'v-invalid');
      } catch (err) { engineError(err); }
    }

    $('#btnStart').addEventListener('click', startRun);
    $('#btnPause').addEventListener('click', pauseRun);
    $('#btnStop').addEventListener('click', stopRun);

    $('#btnTest').addEventListener('click', async () => {
      const n = countPool();
      if (!n) { toast('Paste at least one proxy first', 3200); return; }
      if (!state.api) { toast('The API is not running — start the server first', 3600); return; }
      const label = $('#poolStat');
      if (label) label.textContent = 'testing…';
      try {
        const r = await api('/api/pool/test', { method: 'POST', body: JSON.stringify({ list: $('#pool').value }) });
        logLine('pool test', r.alive + '/' + r.total + ' alive', r.alive ? 'v-open' : 'v-rate');
        paintPool(r.proxies);
        if (r.rejected && r.rejected.length) {
          logLine('pool', r.rejected.length + ' line(s) ignored', 'v-rate');
        }
        toast(r.alive + ' of ' + r.total + ' proxies reach Discord', 3600);
      } catch (err) {
        if (label) label.textContent = '—';
        engineError(err);
      }
    });

    $('#btnExport')?.addEventListener('click', () => {
      if (!state.license) return;
      location.href = API + '/api/hits/export';
    });

    /* Reload during a run must not orphan it. The stream is stateless: ask the
       server whether this account still has a live job and re-attach. */
    async function attachLiveJob() {
      if (!state.license || !state.api) return;
      const canExport = Boolean(state.license.allow_export);
      if ($('#btnExport')) $('#btnExport').hidden = !canExport;
      loadHits();
      try {
        const r = await api('/api/scan/live');
        if (!r.job) return;
        run.job = r.job.id;
        setRunState(r.job.status);
        openStream(r.job.id);
      } catch (_) { /* no live job */ }
    }

    wireChecker.attach = attachLiveJob;
    wireChecker.close = closeStream;

    $('#keyForm').addEventListener('submit', async e => {
      e.preventDefault();
      const raw = ($('#keyInput').value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const okShape = (raw.length === 14 && raw.startsWith('VT')) ||
                      (raw.length === 16 && raw.startsWith('VOID'));
      if (!okShape) { toast('Key looks like VT-XXXX-XXXX-XXXX', 3400); return; }
      if (!state.user) { toast('Sign in with Discord first — keys bind to an account', 4200); return; }
      try {
        await api('/api/license/activate', { method: 'POST', body: JSON.stringify({ key: raw }) });
        await loadSession();
        toast('Key bound — VoidTag is open', 3600);
      } catch (err) {
        const map = {
          BOUND_TO_OTHER: 'That key is bound to another account',
          UNKNOWN_KEY: 'No such key',
          REVOKED: 'That key was revoked',
          EXPIRED: 'That key has expired',
        };
        toast(map[err.message] || 'Key could not be activated', 4200);
      }
    });
  }

  /* -------------------------------------------------------------- wiring */
  function wire() {
    $('#authBtn').addEventListener('click', () => setDrawer(!$('#drawer').classList.contains('open')));
    $('#drawerClose').addEventListener('click', () => setDrawer(false));
    $('#scrim').addEventListener('click', () => setDrawer(false));
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && $('#drawer').classList.contains('open')) setDrawer(false);
    });

    $('#drawerLogin').addEventListener('click', () => {
      setDrawer(false);
      goLogin(location.hash || '#/checker');
    });

    $('#drawerLogout').addEventListener('click', async () => {
      try { await api('/auth/logout', { method: 'POST' }); } catch (_) { /* already gone */ }
      state.user = null;
      state.license = null;
      paintAccount();
      setDrawer(false);
      toast('Signed out');
    });

    $('#vaultCopy').addEventListener('click', async () => {
      const key = ($('#vaultKey').textContent || '').trim();
      if (!key || key.indexOf('•') !== -1) { toast('No key to copy yet', 3000); return; }
      try {
        await navigator.clipboard.writeText(key);
        toast('Key copied');
      } catch (_) {
        toast('Copy blocked — select it manually', 3200);
      }
    });

    const install = () => {
      if (!state.api) { toast('Install opens once the API is running', 3400); return; }
      location.href = API + '/auth/discord/install';
    };
    const ib = $('#installBtn');  if (ib) ib.addEventListener('click', install);
    const ib2 = $('#installBtn2'); if (ib2) ib2.addEventListener('click', install);

    $('#gateLogin').addEventListener('click', () => {
      if (!state.user) goLogin('#/checker');
      else location.hash = '#/pricing';
    });

    window.addEventListener('scroll', () => {
      const y = window.scrollY;
      const hdr = $('#hdr');
      hdr.classList.toggle('stuck', y > 8);

      /* Phone reading: the bar tucks away on the way down and comes back the
         moment the thumb goes up. Never while the drawer is open, never near
         the top — the previous position lives on the element itself so this
         stays one self-contained handler. */
      const prev = Number(hdr.dataset.y || y);
      const drawer = $('#drawer');
      if (!drawer || !drawer.classList.contains('open')) {
        if (y > 180 && y > prev + 5) hdr.classList.add('away');
        else if (y < prev - 5 || y < 90) hdr.classList.remove('away');
      }
      hdr.dataset.y = String(y);

      trackProgress();
    }, { passive: true });

    window.addEventListener('resize', moveInk, { passive: true });
    window.addEventListener('hashchange', route);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(moveInk);

    /* French labels change the width of the nav pills, so the ink has to be
       measured again after a language switch. */
    document.addEventListener('vt:lang', () => {
      document.title = window.I18N ? I18N.t(TITLES[state.view]) : TITLES[state.view];
      renderPlans();

      /* Numbers are formatted per language, so every rendered count is rewritten
         before the text pass runs translations over it. */
      $$('.cat').forEach(el => {
        const c = catById(el.dataset.id);
        const m = $('.cat-m', el);
        if (!c || !m) return;
        m.innerHTML = c.base
          ? '<b>' + fmt(c.base) + '</b> combinations'
          : (c.note || 'variable');
      });

      const pool = $('#pool');
      if (pool && window.I18N) {
        const zone = pool.closest('.field');
        if (zone) zone.dataset.dropHint = I18N.t('Drop a proxy list');
      }
      I18N.apply();
      paintSelection();
      if (repaintCatInk) repaintCatInk();
      requestAnimationFrame(moveInk);
    });
  }

  function goLogin(next) {
    if (!state.api) {
      toast('Sign-in needs the API running — start the server first', 4000);
      return;
    }
    location.href = API + '/auth/discord/login?next=' + encodeURIComponent(next || '#/checker');
  }

  /* ---------------------------------------------------------------- boot */
  function boot() {
    $('#year').textContent = String(new Date().getFullYear());

    const pm = $('#ppMark');  if (pm) pm.innerHTML = PP.word;
    const pm2 = $('#ppMark2'); if (pm2) pm2.innerHTML = PP.word;
    $$('.rail-pp').forEach(el => { el.innerHTML = PP.mark; });

    renderPlans();
    paintPayTrust();
    renderCats();
    wirePicked();
    renderFaq();
    initDemo();
    initSnow();
    initPointer();
    initMagnetic();
    initProxyDrop();
    initExpanders();
    wire();
    wireChecker();
    wireCopy();
    wireCheckout();
    wireAdmin();
    route();

    const hdr0 = $('#hdr');
    hdr0.classList.toggle('stuck', window.scrollY > 8);
    hdr0.classList.remove('away');
    hdr0.dataset.y = String(window.scrollY);
    trackProgress();

    apiReachable().then(ok => {
      if (ok) { syncPlans(); loadSession(); }
      else paintAccount();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
