// Internship Board frontend. All dynamic text is inserted with textContent (never innerHTML) to prevent XSS.
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const state = { page: 1, limit: 6, q: '', domain: '', mode: '' };
  let listController = null;
  let activeInternship = null;
  let opener = null;

  // ---------- API helper (timeout + consistent errors) ----------
  class ApiFailure extends Error {
    constructor(message, { status = 0, code = 'NETWORK', details } = {}) { super(message); this.status = status; this.code = code; this.details = details; }
  }

  async function api(path, { method = 'GET', body, signal } = {}) {
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), 10000);
    signal?.addEventListener('abort', () => timeout.abort());
    try {
      const res = await fetch(path, {
        method,
        headers: body ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        signal: timeout.signal,
      });
      let json = null;
      try { json = await res.json(); } catch { /* non-JSON response */ }
      if (!res.ok) {
        const e = json && json.error;
        throw new ApiFailure(e?.message || `Request failed (${res.status})`, { status: res.status, code: e?.code, details: e?.details });
      }
      return json;
    } catch (err) {
      if (err instanceof ApiFailure) throw err;
      if (signal?.aborted) throw err; // cancelled on purpose (newer request replaced it)
      throw new ApiFailure(err.name === 'AbortError' ? 'The server took too long to respond.' : 'Could not reach the server. Check your connection.');
    } finally {
      clearTimeout(timer);
    }
  }

  // ---------- List states: loading / error / empty / data ----------
  function showState(kind, message, retry) {
    const box = $('state');
    box.className = 'state' + (kind === 'error' ? ' error' : '');
    box.replaceChildren();
    if (kind === 'loading') {
      const sp = document.createElement('span'); sp.className = 'spinner'; sp.setAttribute('aria-hidden', 'true');
      box.append(sp, document.createTextNode(message));
    } else {
      const p = document.createElement('p'); p.textContent = message; p.style.margin = '0';
      box.append(p);
      if (retry) {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.textContent = 'Try again';
        b.addEventListener('click', retry); box.append(b);
      }
    }
    box.hidden = false;
  }
  const hideState = () => { $('state').hidden = true; };

  function card(it) {
    const li = document.createElement('li');
    const art = document.createElement('article'); art.className = 'card';

    const h = document.createElement('h2'); h.textContent = it.title;
    const meta = document.createElement('p'); meta.className = 'meta';
    meta.textContent = [it.domain, it.mode, it.location].filter(Boolean).join(' \u00b7 ');

    const chips = document.createElement('ul'); chips.className = 'chips'; chips.setAttribute('aria-label', 'Skills');
    for (const s of it.skills) { const c = document.createElement('li'); c.className = 'chip'; c.textContent = s; chips.append(c); }

    const open = document.createElement('p'); open.className = 'openings';
    open.textContent = it.openings > 0 ? `${it.openings} opening${it.openings === 1 ? '' : 's'}` : 'No openings right now';

    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'btn';
    btn.textContent = it.accepting_applications ? 'Apply' : 'Applications closed';
    btn.disabled = !it.accepting_applications;
    btn.setAttribute('aria-label', `${it.accepting_applications ? 'Apply for' : 'Applications closed for'} ${it.title}`);
    btn.addEventListener('click', () => openDialog(it, btn));

    art.append(h, meta, chips, open, btn);
    li.append(art);
    return li;
  }

  async function loadList() {
    listController?.abort();
    listController = new AbortController();
    const { signal } = listController;

    const list = $('list');
    list.setAttribute('aria-busy', 'true');
    list.replaceChildren();
    $('pager').hidden = true;
    $('result-count').textContent = '';
    showState('loading', 'Loading internships\u2026');

    const qs = new URLSearchParams({ page: state.page, limit: state.limit });
    if (state.q) qs.set('q', state.q);
    if (state.domain) qs.set('domain', state.domain);
    if (state.mode) qs.set('mode', state.mode);

    try {
      const { data, meta } = await api(`/api/internships?${qs}`, { signal });
      if (signal.aborted) return;
      list.setAttribute('aria-busy', 'false');
      if (data.length === 0) {
        showState('empty', 'No internships match your search. Try different filters.');
        return;
      }
      hideState();
      list.replaceChildren(...data.map(card));
      $('result-count').textContent = `${meta.total} internship${meta.total === 1 ? '' : 's'} found`;
      $('page-info').textContent = `Page ${meta.page} of ${meta.total_pages}`;
      $('prev').disabled = meta.page <= 1;
      $('next').disabled = meta.page >= meta.total_pages;
      $('pager').hidden = meta.total_pages <= 1;
    } catch (err) {
      if (signal.aborted) return;
      list.setAttribute('aria-busy', 'false');
      showState('error', err.message || 'Something went wrong.', loadList);
    }
  }

  async function loadFilters() {
    try {
      const { data } = await api('/api/internships/filters');
      for (const [id, values] of [['domain', data.domains], ['mode', data.modes]]) {
        for (const v of values) { const o = document.createElement('option'); o.value = v; o.textContent = v; $(id).append(o); }
      }
    } catch { /* filters are optional; the list still works */ }
  }

  // ---------- Filters ----------
  let debounce;
  $('q').addEventListener('input', (e) => {
    clearTimeout(debounce);
    debounce = setTimeout(() => { state.q = e.target.value.trim(); state.page = 1; loadList(); }, 300);
  });
  for (const id of ['domain', 'mode']) $(id).addEventListener('change', (e) => { state[id] = e.target.value; state.page = 1; loadList(); });
  $('filters').addEventListener('submit', (e) => e.preventDefault());
  // NOTE: the button id must not be "reset" - inside a <form>, an element with id="reset" hides form.reset()
$('reset-filters').addEventListener('click', () => {
  clearTimeout(debounce);
  $('q').value = ''; $('domain').value = ''; $('mode').value = '';
  Object.assign(state, { q: '', domain: '', mode: '', page: 1 });
  loadList();
  $('q').focus();
});
  $('prev').addEventListener('click', () => { state.page = Math.max(1, state.page - 1); loadList(); window.scrollTo({ top: 0 }); });
  $('next').addEventListener('click', () => { state.page += 1; loadList(); window.scrollTo({ top: 0 }); });

  // ---------- Application form (client-side validation mirrors the server rules) ----------
  const EMAIL_RE = /^[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/;
  const NAME_RE = /^[\p{L}][\p{L}\p{M} .'-]*$/u;
  const PHONE_RE = /^\+?[0-9][0-9 -]{7,14}[0-9]$/;
  const FIELDS = ['applicant_name', 'applicant_email', 'phone', 'message', 'consent'];

  function validate(v) {
    const e = {};
    const name = v.applicant_name.trim().replace(/\s+/g, ' ');
    if (name.length < 2 || name.length > 80) e.applicant_name = 'Name must be 2-80 characters';
    else if (!NAME_RE.test(name)) e.applicant_name = "Name can contain letters, spaces, . ' and - only";
    const email = v.applicant_email.trim();
    if (!email) e.applicant_email = 'Email is required';
    else if (email.length > 254 || !EMAIL_RE.test(email)) e.applicant_email = 'Enter a valid email address';
    if (v.phone.trim() && !PHONE_RE.test(v.phone.trim())) e.phone = 'Phone must be 9-16 digits (optional + prefix, spaces or dashes allowed)';
    if (v.message.trim().length > 500) e.message = 'Message must be at most 500 characters';
    if (!v.consent) e.consent = 'You must agree before submitting';
    return e;
  }

  function showErrors(errors) {
    let first = null;
    for (const f of FIELDS) {
      const input = $(f), msg = $(`${f}-err`);
      msg.textContent = errors[f] || '';
      if (errors[f]) { input.setAttribute('aria-invalid', 'true'); first ??= input; } else input.removeAttribute('aria-invalid');
    }
    first?.focus();
  }

  function setStatus(kind, text) {
    const s = $('form-status');
    s.className = 'form-status' + (kind ? ` ${kind}` : '');
    s.textContent = text;
  }

  function openDialog(it, trigger) {
    activeInternship = it; opener = trigger;
    $('apply-form').reset();
    showErrors({}); setStatus('', '');
    $('message-count').textContent = '0 / 500';
    $('submit').disabled = false; $('submit').hidden = false;
    $('dialog-title').textContent = `Apply: ${it.title}`;
    $('dialog-sub').textContent = [it.domain, it.mode, it.location].filter(Boolean).join(' \u00b7 ');
    $('apply-dialog').showModal();
    $('applicant_name').focus();
  }

  const dlg = $('apply-dialog');
  $('cancel').addEventListener('click', () => dlg.close());
  dlg.addEventListener('close', () => opener?.focus());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); }); // click on backdrop
  $('message').addEventListener('input', (e) => { $('message-count').textContent = `${e.target.value.length} / 500`; });

  $('apply-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const values = {
      applicant_name: $('applicant_name').value, applicant_email: $('applicant_email').value,
      phone: $('phone').value, message: $('message').value, consent: $('consent').checked,
    };
    const errors = validate(values);
    showErrors(errors);
    if (Object.keys(errors).length) { setStatus('fail', 'Please fix the highlighted fields.'); return; }

    $('submit').disabled = true;
    setStatus('', 'Submitting\u2026');
    try {
      await api(`/api/internships/${encodeURIComponent(activeInternship.id)}/applications`, { method: 'POST', body: values });
      setStatus('ok', 'Application submitted. Thank you!');
      $('submit').hidden = true;
    } catch (err) {
      // Server-side validation errors are mapped back to the matching fields
      if (err.details?.length) {
        const map = {};
        for (const d of err.details) if (FIELDS.includes(d.field)) map[d.field] = d.message;
        showErrors(map);
      }
      const msg = err.status === 429 ? 'Too many attempts. Please wait a few minutes and try again.' : err.message;
      setStatus('fail', msg);
      $('submit').disabled = false;
    }
  });

  loadFilters();
  loadList();
})();
