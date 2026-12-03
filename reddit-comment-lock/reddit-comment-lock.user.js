// ==UserScript==
// @name         Reddit Comment Lock
// @namespace    reddit-comment-lock
// @version      1.0.0
// @description  Hides comments on www.reddit.com until you enter your PIN.
// @match        https://www.reddit.com/*
// @run-at       document-start
// @grant        GM_getValue
// @grant        GM_setValue
// ==/UserScript==

// This one file is both the extension's content script and a userscript
// (Tampermonkey etc.). Comments are hidden by CSS from the very first paint;
// entering the PIN shows them on the current post only.

(() => {
  'use strict';
  if (window.__redditCommentLock) return;
  window.__redditCommentLock = true;

  // Elements that hold comments on www.reddit.com. The first one found on the
  // page is where the "Show comments" button goes.
  const TARGETS = [
    'shreddit-comment-tree',
    '#comment-tree',
    'shreddit-comment',
    'shreddit-profile-comment',
  ];
  const SEL = TARGETS.join(',');
  const OPEN_ATTR = 'data-rcl-open';
  const MAX_TRIES = 5;
  const LOCKOUT_MS = 30_000;
  const root = document.documentElement;

  // ---- Hide comments before anything renders --------------------------------
  const style = document.createElement('style');
  style.textContent =
    TARGETS.map((s) => `html:not([${OPEN_ATTR}]) ${s}`).join(',\n') +
    ' { display: none !important; }';
  root.appendChild(style);

  // ---- Storage: extension, userscript manager, or page storage --------------
  const store = (() => {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      return {
        get: (k) => chrome.storage.local.get(k).then((r) => r[k] ?? null),
        set: (k, v) => chrome.storage.local.set({ [k]: v }),
      };
    }
    if (typeof GM_getValue === 'function') {
      return {
        get: async (k) => GM_getValue(k) ?? null,
        set: async (k, v) => GM_setValue(k, v),
      };
    }
    return {
      get: async (k) => JSON.parse(localStorage.getItem('rcl:' + k) || 'null'),
      set: async (k, v) => localStorage.setItem('rcl:' + k, JSON.stringify(v)),
    };
  })();

  // ---- PIN ------------------------------------------------------------------
  const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const hash = async (pin, salt) =>
    hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ':' + pin)));
  const validPin = (p) => /^\d{4,12}$/.test(p);

  async function savePin(pin) {
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    await store.set('pin', { salt, hash: await hash(pin, salt) });
  }

  // Checks a PIN, allowing MAX_TRIES wrong guesses before a short lockout.
  async function tryPin(pin) {
    const t = (await store.get('tries')) || { n: 0, until: 0 };
    if (Date.now() < t.until) return { ok: false, wait: t.until - Date.now() };
    const rec = await store.get('pin');
    if (rec && rec.hash === (await hash(pin, rec.salt))) {
      await store.set('tries', { n: 0, until: 0 });
      return { ok: true };
    }
    t.n += 1;
    if (t.n >= MAX_TRIES) {
      t.n = 0;
      t.until = Date.now() + LOCKOUT_MS;
    }
    await store.set('tries', t);
    return { ok: false, wait: Math.max(0, t.until - Date.now()), left: MAX_TRIES - t.n };
  }

  // ---- Unlock state: one post at a time -------------------------------------
  // All URLs of one post (including comment permalinks) share a key.
  const pageKey = () => {
    const m = location.pathname.match(/\/comments\/([a-z0-9]+)/i);
    return m ? 'post:' + m[1] : location.pathname;
  };
  let openKey = null;

  function setOpen(open) {
    openKey = open ? pageKey() : null;
    if (open) root.setAttribute(OPEN_ATTR, '');
    else root.removeAttribute(OPEN_ATTR);
    renderGate();
  }

  // Reddit changes pages without reloading, so watch the URL.
  setInterval(() => {
    if (openKey && openKey !== pageKey()) setOpen(false);
  }, 400);
  // Coming back to a page via Back/Forward cache locks it again too.
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) setOpen(false);
  });

  // ---- The button in the comments section -----------------------------------
  let gate, gateLabel, gateBtn;

  function buildGate() {
    gate = document.createElement('div');
    gate.id = 'rcl-gate';
    const sr = gate.attachShadow({ mode: 'open' });
    sr.innerHTML = `
      <style>
        :host { display: block; margin: 12px 0; }
        .box {
          display: flex; align-items: center; justify-content: space-between; gap: 12px;
          padding: 12px 16px; border-radius: 16px;
          border: 1px solid var(--color-neutral-border, rgba(128,128,128,.35));
          font: 14px/1.4 -apple-system, system-ui, "Segoe UI", Roboto, sans-serif;
          color: var(--color-neutral-content, inherit);
        }
        button {
          flex: none; font: inherit; font-weight: 600; cursor: pointer;
          min-height: 40px; padding: 0 16px; border: 0; border-radius: 999px;
          background: var(--color-button-primary-background, #0a449b);
          color: var(--color-button-primary-text, #fff);
        }
        button.secondary {
          background: var(--color-button-secondary-background, rgba(128,128,128,.18));
          color: var(--color-button-secondary-text, inherit);
        }
      </style>
      <div class="box"><span class="label"></span><button type="button"></button></div>`;
    gateLabel = sr.querySelector('.label');
    gateBtn = sr.querySelector('button');
    gateBtn.addEventListener('click', () => (openKey ? setOpen(false) : showDialog()));
    renderGate();
  }

  function renderGate() {
    if (!gate) return;
    gateLabel.textContent = openKey ? 'Comments are showing.' : 'Comments are hidden.';
    gateBtn.textContent = openKey ? 'Hide comments' : 'Show comments';
    gateBtn.classList.toggle('secondary', !!openKey);
  }

  // Keeps the button just before the first comment container on the page.
  function placeGate() {
    if (!style.isConnected) root.appendChild(style);
    const first = document.querySelector(SEL);
    if (!first) {
      if (gate && gate.isConnected) gate.remove();
      return;
    }
    if (!gate) buildGate();
    if (first.previousElementSibling !== gate) {
      if (first.slot) gate.slot = first.slot;
      else gate.removeAttribute('slot');
      first.before(gate);
    }
  }

  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      placeGate();
    });
  }).observe(root, { childList: true, subtree: true });

  // ---- PIN dialog -----------------------------------------------------------
  let dlgHost = null;

  const MODES = {
    create: {
      title: 'Create a PIN',
      text: 'Choose a 4–12 digit PIN. You will need it each time you want to see comments.',
      fields: [['pin', 'New PIN'], ['pin2', 'Confirm PIN']],
      submit: 'Save PIN',
    },
    enter: {
      title: 'Enter your PIN',
      text: 'Comments on this post will show until you leave it.',
      fields: [['cur', 'PIN']],
      submit: 'Show comments',
    },
    change: {
      title: 'Change PIN',
      text: 'Enter your current PIN, then choose a new 4–12 digit PIN.',
      fields: [['cur', 'Current PIN'], ['pin', 'New PIN'], ['pin2', 'Confirm new PIN']],
      submit: 'Change PIN',
    },
  };

  function closeDialog() {
    if (dlgHost) dlgHost.remove();
    dlgHost = null;
    if (gateBtn && gateBtn.isConnected) gateBtn.focus();
  }

  async function showDialog(mode) {
    closeDialog();
    mode = mode || ((await store.get('pin')) ? 'enter' : 'create');
    const m = MODES[mode];

    dlgHost = document.createElement('div');
    dlgHost.id = 'rcl-dialog';
    const sr = dlgHost.attachShadow({ mode: 'open' });
    sr.innerHTML = `
      <style>
        .overlay {
          position: fixed; inset: 0; z-index: 2147483647;
          display: flex; align-items: center; justify-content: center; padding: 16px;
          background: rgba(0,0,0,.55);
          font: 15px/1.4 -apple-system, system-ui, "Segoe UI", Roboto, sans-serif;
          color-scheme: light dark;
        }
        form {
          width: 100%; max-width: 360px; box-sizing: border-box; padding: 20px;
          border-radius: 20px;
          background: var(--color-neutral-background, Canvas);
          color: var(--color-neutral-content, CanvasText);
          box-shadow: 0 8px 32px rgba(0,0,0,.35);
        }
        h2 { margin: 0 0 6px; font-size: 18px; }
        p { margin: 0 0 14px; opacity: .8; }
        label { display: block; margin: 0 0 4px; font-weight: 600; font-size: 13px; }
        input {
          display: block; width: 100%; box-sizing: border-box; margin: 0 0 12px;
          padding: 10px 12px; font: inherit; font-size: 20px; letter-spacing: .3em;
          border-radius: 12px; border: 1px solid rgba(128,128,128,.5);
          background: transparent; color: inherit;
        }
        .err { min-height: 1.4em; margin: 0 0 8px; color: #d93a00; font-size: 14px; }
        .row { display: flex; gap: 8px; justify-content: flex-end; align-items: center; }
        .row .link { margin-right: auto; }
        button {
          font: inherit; font-weight: 600; cursor: pointer;
          min-height: 40px; padding: 0 16px; border: 0; border-radius: 999px;
        }
        .primary { background: var(--color-button-primary-background, #0a449b); color: #fff; }
        .primary:disabled { opacity: .6; }
        .cancel { background: rgba(128,128,128,.18); color: inherit; }
        .link { background: none; padding: 0 4px; color: inherit; text-decoration: underline; font-weight: 400; font-size: 14px; }
      </style>
      <div class="overlay">
        <form autocomplete="off" novalidate>
          <h2></h2>
          <p></p>
          <div class="fields"></div>
          <div class="err" role="alert"></div>
          <div class="row">
            ${mode === 'enter' ? '<button type="button" class="link">Change PIN</button>' : ''}
            <button type="button" class="cancel">Cancel</button>
            <button type="submit" class="primary"></button>
          </div>
        </form>
      </div>`;

    const form = sr.querySelector('form');
    const err = sr.querySelector('.err');
    const submitBtn = sr.querySelector('.primary');
    sr.querySelector('h2').textContent = m.title;
    sr.querySelector('p').textContent = m.text;
    submitBtn.textContent = m.submit;
    const fields = sr.querySelector('.fields');
    for (const [name, label] of m.fields) {
      const id = 'rcl-' + name;
      const l = document.createElement('label');
      l.htmlFor = id;
      l.textContent = label;
      const i = document.createElement('input');
      Object.assign(i, { id, name, type: 'password', inputMode: 'numeric', maxLength: 12, autocomplete: 'off' });
      i.setAttribute('pattern', '[0-9]*');
      fields.append(l, i);
    }

    const val = (name) => (form.elements[name] ? form.elements[name].value.trim() : '');
    const fail = (msg, clear) => {
      err.textContent = msg;
      if (clear && form.elements[clear]) {
        form.elements[clear].value = '';
        form.elements[clear].focus();
      }
    };

    sr.querySelector('.overlay').addEventListener('click', (e) => {
      if (e.target === e.currentTarget) closeDialog();
    });
    sr.querySelector('.cancel').addEventListener('click', closeDialog);
    const link = sr.querySelector('.link');
    if (link) link.addEventListener('click', () => showDialog('change'));
    // Keep Reddit's keyboard shortcuts from reacting to typing in the dialog.
    dlgHost.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeDialog();
      e.stopPropagation();
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.textContent = '';
      if (mode !== 'enter') {
        if (!validPin(val('pin'))) return fail('The new PIN must be 4–12 digits.', 'pin');
        if (val('pin') !== val('pin2')) return fail("The PINs don't match.", 'pin2');
      }
      submitBtn.disabled = true;
      try {
        if (mode !== 'create') {
          const r = await tryPin(val('cur'));
          if (!r.ok) {
            return fail(
              r.wait
                ? `Too many wrong tries. Wait ${Math.ceil(r.wait / 1000)} seconds.`
                : `Wrong PIN. ${r.left} ${r.left === 1 ? 'try' : 'tries'} left.`,
              'cur'
            );
          }
        }
        if (mode !== 'enter') await savePin(val('pin'));
        closeDialog();
        if (mode !== 'change') setOpen(true);
      } finally {
        submitBtn.disabled = false;
      }
    });

    (document.body || root).appendChild(dlgHost);
    form.querySelector('input').focus();
  }
})();
