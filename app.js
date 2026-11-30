'use strict';
/* Papuestudiosa Academy — todo corre en el navegador, sin servidor ni APIs de pago.
   Los apuntes se guardan como TEXTO (no el PDF/Word original) en IndexedDB,
   y los publicados en data/apuntes.json. MiniSearch indexa el contenido. */

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const enc = encodeURIComponent;
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const hash = s => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return (h >>> 0).toString(36); };
const ls = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
const LIB = {
  pdf: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
  pdfWorker: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',
  mammoth: 'https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js',
  supabase: 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js',
};
const scripts = {};
const loadScript = src => scripts[src] ||= new Promise((ok, ko) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => ko(new Error('No se pudo cargar ' + src)); document.head.append(s); });

/* ---------------- almacenamiento (IndexedDB) ---------------- */
const dbp = new Promise((ok, ko) => {
  const r = indexedDB.open('papuestudiosa', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('notes', { keyPath: 'id' });
  r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
});
const store = async (mode, fn) => { const db = await dbp; return new Promise((ok, ko) => { const t = db.transaction('notes', mode); const r = fn(t.objectStore('notes')); t.oncomplete = () => ok(r.result); t.onerror = () => ko(t.error); }); };
const dbAll = () => store('readonly', s => s.getAll());
const dbPut = n => store('readwrite', s => s.put(n));
const dbDel = id => store('readwrite', s => s.delete(id));
navigator.storage?.persist?.();

/* ---------------- texto: normalización y estructura ---------------- */
const STOP = new Set(('a al algo algun alguna ante antes asi aun como con contra cual cuales cuando de del desde donde dos durante e el ella ellas ellos en entre era eran es esa esas ese eso esos esta estas este esto estos fue fueron ha han hay la las le les lo los mas me mi mis muy ni no nos o otra otras otro otros para pero poco por porque pues que quien quienes se sea segun ser si sin sobre son su sus tambien tan te tiene tienen todo todos tu un una uno unos unas y ya yo ' +
  'cual explica explicame dime sabes saber hablame informacion acerca puedes quiero necesito tema define definicion significa hace hacer').split(' '));
const norm = w => w.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const stem = w => w.length <= 4 ? w : w.replace(/([lnrdz])es$/, '$1').replace(/([aeiou])s$/, '$1');
const processTerm = t => { t = norm(t); return t.length < 2 || STOP.has(t) ? null : stem(t); };
const words = s => s.match(/[\p{L}\p{N}]+/gu) || [];
const sentences = t => (t.match(/[^.!?]+[.!?]*/g) || []).map(s => s.trim()).filter(s => s.length > 20);
const minutes = n => Math.max(1, Math.round(words(n.text).length / 200));

// Formato interno: un bloque por línea; las líneas que empiezan por "# " son títulos.
const blocks = n => n._b ||= n.text.split('\n').filter(l => l.trim()).map(l => l.startsWith('# ') ? { h: true, t: l.slice(2) } : { h: false, t: l });

function chunks(n) {
  const out = [], bs = blocks(n);
  let heading = n.title, s = -1, e = -1, buf = '';
  const flush = () => { if (buf) out.push({ id: n.id + '#' + s, noteId: n.id, s, e, title: n.title, subject: n.subject, heading, text: buf }); buf = ''; s = -1; };
  bs.forEach((b, i) => {
    if (b.h) { flush(); heading = b.t; return; }
    if (s < 0) s = i;
    e = i; buf += (buf ? ' ' : '') + b.t;
    if (buf.length > 700) flush();
  });
  flush();
  return out;
}

/* ---------------- estado + índice ---------------- */
let notes = [], byId = new Map(), mini, webIds = new Set();
const hidden = new Set(ls.get('pp_hidden', []));
function toast(msg) {
  const t = Object.assign(document.createElement('div'), { className: 'toast', textContent: msg });
  document.body.append(t); setTimeout(() => t.remove(), 4000);
}

async function loadAll() {
  let web = [];
  try { const r = await fetch('data/apuntes.json', { cache: 'no-cache' }); if (r.ok) web = (await r.json()).notes || []; } catch {}
  web.forEach(n => n.web = true);
  webIds = new Set(web.map(n => n.id));
  const local = await dbAll().catch(() => []);
  // la copia local gana; los publicados que borraste aquí se ocultan (y no salen al exportar)
  byId = new Map([...web, ...local].filter(n => !hidden.has(n.id)).map(n => [n.id, n]));
  notes = [...byId.values()].sort((a, b) => a.subject.localeCompare(b.subject) || a.title.localeCompare(b.title, 'es', { numeric: true }));
  mini = new MiniSearch({
    fields: ['title', 'subject', 'heading', 'text'],
    storeFields: ['noteId', 's', 'e', 'heading', 'text'],
    processTerm,
    searchOptions: { boost: { title: 3, heading: 2, subject: 1.5 }, fuzzy: 0.2, prefix: true },
  });
  // ponytail: el índice se reconstruye en cada carga (~1 s cada 20 MB de texto); si crece mucho, guardar JSON.stringify(mini) en IndexedDB.
  await mini.addAllAsync(notes.flatMap(chunks));
  renderSubjects();
}
const subjects = () => [...new Set(notes.map(n => n.subject))];
const search = (q, limit = 30) => q.trim() ? mini.search(q).slice(0, limit) : [];

/* ---------------- extracción de texto ---------------- */
async function pdfToText(buf) {
  await loadScript(LIB.pdf);
  pdfjsLib.GlobalWorkerOptions.workerSrc = LIB.pdfWorker;
  const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
  const lines = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const { items } = await (await pdf.getPage(p)).getTextContent();
    let t = '', h = 0;
    for (const it of items) {
      t += it.str; h = Math.max(h, Math.abs(it.transform[3]));
      if (it.hasEOL) { lines.push({ t: t.trim(), h }); t = ''; h = 0; }
    }
    if (t.trim()) lines.push({ t: t.trim(), h });
  }
  const real = lines.filter(l => l.t && !/^\d{1,4}$/.test(l.t)); // quita números de página
  const med = real.map(l => l.h).sort((a, b) => a - b)[real.length >> 1] || 0;
  const isHead = l => l.t.length < 90 && !/[.,;]$/.test(l.t) && (l.h > med * 1.18 || /^\d+(\.\d+)*\.?\s+\p{Lu}/u.test(l.t) && l.t.length < 70);
  const out = []; let para = '';
  const flush = () => { if (para.trim()) out.push(para.trim()); para = ''; };
  for (const l of real) {
    if (isHead(l)) { flush(); out.push('# ' + l.t); continue; }
    if (/^([•●▪◦\-–*]|\d+[.)])\s/.test(l.t)) flush();
    para = para.endsWith('-') ? para.slice(0, -1) + l.t : (para ? para + ' ' : '') + l.t;
    if (/[.!?:]$/.test(l.t)) flush();
  }
  flush();
  return out.join('\n');
}

async function docxToText(buf) {
  await loadScript(LIB.mammoth);
  const { value } = await mammoth.convertToHtml({ arrayBuffer: buf });
  const doc = new DOMParser().parseFromString(value, 'text/html');
  return $$('h1,h2,h3,h4,h5,h6,p,li', doc).map(el => {
    const t = el.textContent.replace(/\s+/g, ' ').trim();
    if (!t) return '';
    const boldOnly = el.tagName === 'P' && el.children.length === 1 && el.firstElementChild.tagName === 'STRONG' && el.firstElementChild.textContent.trim() === t;
    return /^H\d$/.test(el.tagName) || (boldOnly && t.length < 90) ? '# ' + t : t;
  }).filter(Boolean).join('\n');
}

const plainToText = s => s.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean)
  .flatMap(p => /^#+\s/.test(p) ? p.split('\n').map(l => l.replace(/^#+\s*/, '# ')) : [p.replace(/\s*\n\s*/g, ' ')]).join('\n');

async function fileToText(file) {
  const ext = file.name.split('.').pop().toLowerCase();
  if (ext === 'pdf') return pdfToText(await file.arrayBuffer());
  if (ext === 'docx') return docxToText(await file.arrayBuffer());
  if (ext === 'txt' || ext === 'md') return plainToText(await file.text());
  throw new Error('Formato no soportado (usa PDF, DOCX, TXT o MD; los .doc antiguos guárdalos como .docx)');
}

/* ---------------- resumen, flashcards y preguntas ---------------- */
function summary(n, k = 5) {
  const ss = blocks(n).filter(b => !b.h).flatMap(b => sentences(b.t));
  const tf = {};
  ss.forEach(s => words(s).forEach(w => { const t = processTerm(w); if (t) tf[t] = (tf[t] || 0) + 1; }));
  const score = s => { const ws = words(s).map(processTerm).filter(Boolean); return ws.reduce((a, t) => a + tf[t], 0) / Math.sqrt(ws.length + 1); };
  const top = new Set(ss.map((s, i) => [score(s), i]).sort((a, b) => b[0] - a[0]).slice(0, k).map(x => x[1]));
  return ss.filter((_, i) => top.has(i));
}

const DEF_COLON = /^([^:]{3,60}):\s*(.{15,})$/;
const DEF_ES = /^(?:(?:el|la|los|las|un|una)\s+)?(.{3,50}?)\s+(?:es|son|se define como|consiste en|se denomina|se refiere a|significa)\s+(.{15,})$/i;
const cleanTerm = t => t.trim().replace(/^¿?qu[eé]\s+(es|son)\s+/i, '').replace(/^(el|la|los|las|un|una)\s+/i, '').replace(/[?:]$/, '').trim();
const goodTerm = t => words(t).length <= 6 && !STOP.has(norm(words(t)[0] || 'y'));

function cardsFor(n) {
  if (n._c) return n._c;
  const out = [], seen = new Set(), clozeCands = [], headDefs = [];
  const add = c => {
    const key = c.kind === 'def' ? norm(c.term) : c.text;
    if (seen.has(key)) return;
    seen.add(key); out.push({ id: n.id + ':' + hash(c.term + '|' + (c.def || c.text)), noteId: n.id, ...c });
  };
  const bs = blocks(n);
  bs.forEach((b, i) => {
    if (b.h) {
      const next = bs[i + 1], term = cleanTerm(b.t);
      const def = next && !next.h ? sentences(next.t).slice(0, 2).join(' ') : '';
      if (def.length > 30 && goodTerm(term)) headDefs.push({ kind: 'def', term, def, at: i + 1 });
      return;
    }
    for (const s of sentences(b.t)) {
      const m = s.match(DEF_COLON) || s.match(DEF_ES), term = m && cleanTerm(m[1]);
      if (m && goodTerm(term)) add({ kind: 'def', term, def: m[2].trim(), at: i });
      else if (s.length >= 50 && s.length <= 220) clozeCands.push([s, i]);
    }
  });
  headDefs.forEach(add); // las definiciones explícitas ("X es…") ganan a las de título
  // ponytail: huecos = palabra más larga de la frase; heurística simple, sin IA.
  const step = Math.max(1, Math.ceil(clozeCands.length / 25));
  for (let k = 0; k < clozeCands.length; k += step) {
    const [s, i] = clozeCands[k];
    const key = words(s).filter(w => w.length >= 7 && processTerm(w)).sort((a, b) => b.length - a.length)[0];
    if (key) add({ kind: 'cloze', term: key, text: s.replace(new RegExp(`(?<![\\p{L}])${key}(?![\\p{L}])`, 'u'), '_____'), at: i });
  }
  return n._c = out;
}

const mask = (text, term) => text.replace(new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '_____');

function makeQuiz(cards, count) {
  const pool = kind => [...new Map(cards.filter(c => !kind || c.kind === kind).map(c => [norm(c.term), c.term])).values()];
  return shuffle(cards).slice(0, count).map(c => {
    let others = pool(c.kind).filter(t => norm(t) !== norm(c.term));
    if (others.length < 3) others = pool().filter(t => norm(t) !== norm(c.term));
    return {
      card: c,
      prompt: c.kind === 'def' ? '¿Qué concepto corresponde a esta definición?' : 'Completa la frase:',
      body: c.kind === 'def' ? mask(c.def, c.term) : c.text,
      opts: shuffle([c.term, ...shuffle(others).slice(0, 3)]),
    };
  }).filter(q => q.opts.length > 1);
}

/* ---------------- repaso espaciado (Leitner) ---------------- */
const DAYS = [0, 0, 1, 3, 7, 16, 35];
const progress = ls.get('pp_progress', {});
const isDue = c => !progress[c.id] || progress[c.id].due <= Date.now();
const grade = (c, ok) => {
  const box = ok ? Math.min(6, (progress[c.id]?.box || 1) + 1) : 1;
  progress[c.id] = { box, due: Date.now() + DAYS[box] * 864e5, t: Date.now() };
  ls.set('pp_progress', progress); queueProgress();
};

/* ---------------- nube: cuenta y sincronización (Supabase, opcional) ----------------
   IndexedDB sigue siendo la copia rápida/offline. Un apunte con `owner` ya está en la nube de esa usuaria;
   sin `owner` = solo en este navegador (se sube en la próxima sincronización). */
const CFG = window.PP_CONFIG || {};
const cloudOn = !!(CFG.supabaseUrl && CFG.supabaseKey);
let sb = null, user = null, syncing = null, progTimer;
const sync$ = { state: cloudOn ? 'out' : 'off', msg: '', at: 0 };
const here = location.origin + location.pathname;
const currentRoute = () => location.hash.replace(/^#\/?/, '').split('/')[0];

function setSync(state, msg = '') {
  Object.assign(sync$, { state, msg });
  if (state === 'ok') sync$.at = Date.now();
  const label = { off: '', out: '☁ Inicia sesión para sincronizar', syncing: '⟳ Sincronizando…', ok: '☁ Sincronizado', error: '⚠ Error al sincronizar', offline: '⚠ Sin conexión (guardado aquí)' }[state];
  const a = $('#acct'); a.hidden = !label; a.textContent = label; a.dataset.state = state;
  if (location.hash === '#/cuenta') route();
}

async function cloudInit() {
  if (!cloudOn) return;
  try { await loadScript(LIB.supabase); } catch { return setSync('offline'); }
  sb = supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, { auth: { flowType: 'pkce' } });
  setSync('out');
  sb.auth.onAuthStateChange((ev, session) => {
    if (ev === 'PASSWORD_RECOVERY') location.hash = '#/cuenta/nueva-clave';
    const changed = (session?.user?.id || null) !== (user?.id || null);
    user = session?.user || null;
    // fuera del callback: Supabase recomienda no llamar a la API dentro de él
    if (changed) setTimeout(() => user ? sync() : setSync('out'));
  });
  addEventListener('online', () => sync());
  // al volver a la pestaña, trae lo que hayas cambiado en otro dispositivo
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - sync$.at > 60e3) sync(); });
}

const toRow = n => ({ user_id: user.id, id: n.id, title: n.title, subject: n.subject, text: n.text, file: n.file || null, orig_size: n.origSize || null, added: n.added || Date.now() });
const fromRow = r => ({ id: r.id, title: r.title, subject: r.subject, text: r.text, file: r.file, origSize: r.orig_size, added: r.added, owner: user.id });
const sync = () => syncing ||= doSync().finally(() => syncing = null);

async function doSync() {
  if (!sb || !user) return;
  setSync('syncing');
  try {
    const cloudIds = new Set();
    for (let from = 0; ; from += 1000) { // la API devuelve como mucho 1000 filas por consulta
      const { data, error } = await sb.from('notes').select('id').range(from, from + 999);
      if (error) throw error;
      data.forEach(r => cloudIds.add(r.id));
      if (data.length < 1000) break;
    }
    const local = await dbAll(), localIds = new Set(local.map(n => n.id));
    let changed = false;

    // 1) subir lo que solo está aquí (en lotes de ~2 MB)
    let batch = [], size = 0;
    const flush = async () => {
      if (!batch.length) return;
      const { error } = await sb.from('notes').upsert(batch.map(toRow), { onConflict: 'user_id,id' });
      if (error) throw error;
      for (const n of batch) await dbPut({ ...n, owner: user.id });
      batch = []; size = 0;
    };
    for (const n of local.filter(n => !n.owner)) { batch.push(n); size += n.text.length; if (size > 2e6 || batch.length >= 50) await flush(); }
    await flush();

    // 2) lo que se borró desde otro dispositivo
    for (const n of local) if (n.owner === user.id && !cloudIds.has(n.id)) { await dbDel(n.id); changed = true; }

    // 3) bajar lo que falta aquí
    const missing = [...cloudIds].filter(id => !localIds.has(id));
    for (let i = 0; i < missing.length; i += 25) {
      const { data, error } = await sb.from('notes').select('*').in('id', missing.slice(i, i + 25));
      if (error) throw error;
      for (const r of data) await dbPut(fromRow(r));
      changed = true;
    }

    await syncProgress();
    if (changed || local.some(n => !n.owner)) {
      await loadAll();
      if (['', 'inicio', 'apuntes'].includes(currentRoute())) route();
      else if (changed) toast('Tus apuntes se actualizaron desde la nube');
    }
    setSync('ok');
  } catch (err) {
    console.error(err);
    setSync(navigator.onLine ? 'error' : 'offline', err.message || String(err));
  }
}

async function syncProgress() {
  const { data, error } = await sb.from('progress').select('data').maybeSingle();
  if (error) throw error;
  const remote = data?.data || {};
  for (const [k, v] of Object.entries(remote.cards || {})) if (!progress[k] || (v.t || 0) > (progress[k].t || 0)) progress[k] = v;
  (remote.seen || []).forEach(id => seen.add(id));
  ls.set('pp_progress', progress); ls.set('pp_seen', [...seen]);
  const { error: e2 } = await sb.from('progress').upsert({ user_id: user.id, data: { cards: progress, seen: [...seen] }, updated_at: new Date().toISOString() });
  if (e2) throw e2;
}
function queueProgress() {
  if (!user) return;
  clearTimeout(progTimer);
  progTimer = setTimeout(() => syncProgress().catch(err => setSync('error', err.message)), 3000);
}

async function removeNote(n) {
  if (n.owner) {
    if (!sb || !user) throw new Error('Inicia sesión para borrar apuntes de tu cuenta');
    const { error } = await sb.from('notes').delete().eq('id', n.id);
    if (error) throw error;
  }
  await dbDel(n.id);
  if (webIds.has(n.id)) { hidden.add(n.id); ls.set('pp_hidden', [...hidden]); }
}

async function logout() {
  await sync();
  if (sync$.state !== 'ok') return toast('No se pudo sincronizar. Conéctate antes de cerrar sesión para no perder cambios.');
  for (const n of await dbAll()) if (n.owner === user.id) await dbDel(n.id); // siguen en la nube
  for (const k in progress) delete progress[k];
  seen.clear(); ls.set('pp_progress', {}); ls.set('pp_seen', []);
  await sb.auth.signOut();
  await loadAll(); location.hash = '#/inicio'; route();
  toast('Sesión cerrada. Tus apuntes siguen guardados en tu cuenta.');
}

const authError = e => ({
  'Invalid login credentials': 'Correo o contraseña incorrectos.',
  'Email not confirmed': 'Aún no confirmaste tu correo: revisa tu bandeja (y spam).',
  'User already registered': 'Ese correo ya tiene cuenta: usa «Entrar».',
  'Signups not allowed for this instance': 'El registro de cuentas nuevas está cerrado.',
}[e.message] || e.message);

function account(sub) {
  const box = inner => view.innerHTML = `<div class="card pad stack auth">${inner}</div>`;
  if (!cloudOn) return box(`<h1>Cuenta y sincronización</h1>
    <p>La sincronización todavía no está configurada. Sigue los pasos de <b>SINCRONIZACION.md</b> y rellena <code>config.js</code>.</p>
    <p class="muted">Mientras tanto, tus apuntes se guardan solo en este navegador.</p>`);
  if (!sb) return box(`<h1>Cuenta</h1><p>No se pudo conectar con el servidor. Tus apuntes siguen disponibles en este navegador; vuelve a intentarlo con conexión.</p>`);
  const msg = (t, bad) => { $('#authmsg').textContent = t; $('#authmsg').style.color = bad ? 'var(--bad)' : ''; };

  if (sub === 'nueva-clave' && user) {
    box(`<h1>Nueva contraseña</h1><form id="pwf" class="stack"><label>Contraseña nueva<input class="input" type="password" id="pw" minlength="6" required autocomplete="new-password"></label>
      <button class="btn primary">Guardar</button><p id="authmsg" class="muted"></p></form>`);
    return $('#pwf').onsubmit = async ev => {
      ev.preventDefault();
      const { error } = await sb.auth.updateUser({ password: $('#pw').value });
      if (error) return msg(authError(error), true);
      toast('Contraseña cambiada'); location.hash = '#/cuenta';
    };
  }

  if (user) {
    const mine = notes.filter(n => n.owner === user.id).length, pending = notes.filter(n => !n.owner && !n.web).length;
    box(`<h1>Tu cuenta</h1><p>Conectada como <b>${esc(user.email)}</b></p>
      <div class="row"><span class="badge">${esc($('#acct').textContent)}</span>${sync$.at ? `<span class="muted">Última vez: ${new Date(sync$.at).toLocaleTimeString()}</span>` : ''}</div>
      ${sync$.msg && sync$.state !== 'ok' ? `<p style="color:var(--bad)">${esc(sync$.msg)}</p>` : ''}
      <p class="muted">${mine} apuntes guardados en tu cuenta${pending ? ` · ${pending} pendientes de subir` : ''}. Se sincronizan solos al subir o borrar apuntes y al volver a esta pestaña, junto con tu progreso de flashcards y quizzes.</p>
      <div class="row"><button class="btn primary" id="syncnow">Sincronizar ahora</button><span class="spacer"></span><button class="btn danger" id="logout">Cerrar sesión</button></div>`);
    $('#syncnow').onclick = () => sync();
    $('#logout').onclick = logout;
    return;
  }

  box(`<h1>Inicia sesión</h1><p class="muted">Tus apuntes se guardan en tu cuenta privada y se sincronizan entre tus dispositivos. Los que ya tienes en este navegador se suben solos al entrar.</p>
    <form id="auth" class="stack">
      <label>Correo<input class="input" type="email" id="em" required autocomplete="email"></label>
      <label>Contraseña<input class="input" type="password" id="pw" minlength="6" required autocomplete="current-password"></label>
      <div class="row"><button class="btn primary" data-act="in">Entrar</button><button class="btn" data-act="up">Crear cuenta</button><span class="spacer"></span><button type="button" class="btn ghost" id="forgot">¿Olvidaste la contraseña?</button></div>
      <p id="authmsg" class="muted"></p></form>`);
  $('#auth').onsubmit = async ev => {
    ev.preventDefault();
    const email = $('#em').value.trim(), password = $('#pw').value, up = ev.submitter?.dataset.act === 'up';
    msg('Un momento…');
    const { data, error } = up
      ? await sb.auth.signUp({ email, password, options: { emailRedirectTo: here } })
      : await sb.auth.signInWithPassword({ email, password });
    if (error) return msg(authError(error), true);
    if (up && !data.session) return msg('Te enviamos un correo para confirmar la cuenta. Ábrelo en este mismo navegador.');
    location.hash = '#/cuenta';
  };
  $('#forgot').onclick = async () => {
    const email = $('#em').value.trim();
    if (!email) return msg('Escribe primero tu correo.', true);
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: here });
    msg(error ? authError(error) : 'Te enviamos un correo para cambiar la contraseña. Ábrelo en este mismo navegador.', !!error);
  };
}

/* ---------------- UI compartida ---------------- */
const view = $('#view');
const noteLink = (n, s, e) => `#/apunte/${enc(n.id)}` + (s != null ? `/${s}/${e}` : '');
const highlight = (s, terms) => s.split(/([\p{L}\p{N}]+)/u).map((p, i) => i % 2 && terms.has(processTerm(p)) ? `<mark>${esc(p)}</mark>` : esc(p)).join('');
function snippet(text, terms, len = 260) {
  const hit = [...text.matchAll(/[\p{L}\p{N}]+/gu)].find(m => terms.has(processTerm(m[0])));
  const start = hit ? Math.max(0, hit.index - 80) : 0;
  return (start ? '…' : '') + highlight(text.slice(start, start + len), terms) + (start + len < text.length ? '…' : '');
}
function groupResults(res) {
  const g = new Map();
  for (const r of res) if (byId.has(r.noteId)) (g.get(r.noteId) || g.set(r.noteId, []).get(r.noteId)).push(r);
  return [...g];
}
function resultsHTML(res, max = 50) {
  const terms = new Set(res.flatMap(r => r.terms));
  return groupResults(res).slice(0, max).map(([id, rs]) => {
    const n = byId.get(id), r = rs[0];
    return `<div class="result">
      <h3><a href="${noteLink(n, r.s, r.e)}">${esc(n.title)}</a></h3>
      <div class="muted">${esc(n.subject)} · ${esc(r.heading)}${rs.length > 1 ? ` · ${rs.length} fragmentos` : ''}</div>
      <p>${snippet(r.text, terms)}</p>
      ${rs.slice(1, 3).map(x => `<p class="muted">↳ <a href="${noteLink(n, x.s, x.e)}">${esc(x.heading)}</a>: ${snippet(x.text, terms, 140)}</p>`).join('')}
    </div>`;
  }).join('');
}
function picker(preselect) {
  return `<div class="picker">${subjects().map(sub => `
    <details ${subjects().length < 6 ? 'open' : ''}><summary><label style="display:inline-flex;padding:0"><input type="checkbox" data-sub="${esc(sub)}" ${preselect ? '' : 'checked'}> ${esc(sub)}</label></summary>
      ${notes.filter(n => n.subject === sub).map(n => `<label><input type="checkbox" data-note value="${esc(n.id)}" ${!preselect || preselect === n.id ? 'checked' : ''}> ${esc(n.title)} <span class="muted">(${cardsFor(n).length})</span></label>`).join('')}
    </details>`).join('')}</div>`;
}
function bindPicker() {
  $$('[data-sub]').forEach(cb => cb.onchange = () => $$('[data-note]', cb.closest('details')).forEach(x => x.checked = cb.checked));
}
const picked = () => $$('[data-note]:checked').map(i => byId.get(i.value)).filter(Boolean);
const emptyState = msg => `<div class="card empty"><h2>${msg}</h2><p class="muted">Sube tus PDF o Word y aquí aparecerá todo.</p><a class="btn primary" href="#/subir">Subir apuntes</a></div>`;

function renderSubjects() {
  $('#subjects').innerHTML = subjects().map(s => `<a href="#/apuntes/${enc(s)}">▸ <span>${esc(s)}</span><span class="count">${notes.filter(n => n.subject === s).length}</span></a>`).join('') || '<div class="muted" style="padding:4px 10px">Aún no hay</div>';
}

/* ---------------- vistas ---------------- */
function home() {
  const due = notes.flatMap(cardsFor).filter(isDue).length;
  view.innerHTML = `<div class="stack">
    <div class="card pad welcome">
      <div><h1>¡Hola! Bienvenida a tu academia de apuntes</h1>
        <p class="muted">Busca por contenido, pregúntale al consultor y repasa con flashcards y quizzes generados de tus propios apuntes.</p>
        <div class="row"><a class="btn primary" href="#/consultor">✦ Preguntar algo</a><a class="btn" href="#/flashcards">Repasar flashcards</a><a class="btn ghost" href="#/subir">+ Subir apuntes</a></div></div>
      <div class="stats"><div class="stat"><b>${notes.length}</b><span class="muted">apuntes</span></div><div class="stat"><b>${subjects().length}</b><span class="muted">asignaturas</span></div><div class="stat"><b>${due}</b><span class="muted">tarjetas por repasar</span></div></div>
    </div>
    ${notes.length ? subjects().map(sub => {
      const ns = notes.filter(n => n.subject === sub);
      return `<section class="stack"><div class="row"><h2>${esc(sub)}</h2><span class="muted">${ns.length} apuntes · ${ns.reduce((a, n) => a + minutes(n), 0)} min</span><span class="spacer"></span><a class="btn ghost" href="#/apuntes/${enc(sub)}">Ver todos →</a></div>
        <div class="grid">${ns.slice(0, 8).map(courseCard).join('')}</div></section>`;
    }).join('') : emptyState('Todavía no has subido apuntes')}
  </div>`;
}
const seen = new Set(ls.get('pp_seen', []));
const courseCard = n => `<a class="card course-card" href="${noteLink(n)}"><div class="thumb">${esc(n.title)}</div>
  <div class="body"><div class="muted">${blocks(n).filter(b => b.h).length} secciones │ ${minutes(n)} min ${seen.has(n.id) ? '· <span style="color:var(--ok)">✓ leído</span>' : ''}</div></div></a>`;

function list(sub) {
  const ns = sub ? notes.filter(n => n.subject === sub) : notes;
  if (!notes.length) return view.innerHTML = emptyState('Todavía no has subido apuntes');
  view.innerHTML = `<div class="card pad stack">
    <div class="row"><h1>${sub ? esc(sub) : 'Mis apuntes'}</h1><span class="muted">${ns.length} apuntes</span><span class="spacer"></span>
      <input class="input" id="filter" placeholder="Filtrar por título…"><a class="btn primary" href="#/subir">+ Subir</a></div>
    <table><thead><tr><th>Título</th><th class="hide-sm">Asignatura</th><th class="hide-sm">Texto guardado</th><th></th></tr></thead><tbody>
    ${ns.map(n => `<tr data-t="${esc(norm(n.title))}"><td><a href="${noteLink(n)}">${esc(n.title)}</a></td><td class="hide-sm">${esc(n.subject)}</td>
      <td class="hide-sm muted">${(n.text.length / 1024).toFixed(0)} KB${n.origSize ? ` <span title="tamaño del archivo original">(orig. ${(n.origSize / 1048576).toFixed(1)} MB)</span>` : ''}</td>
      <td>${n.web ? '<span class="badge">publicado</span> ' : ''}${user && !n.owner && !n.web ? '<span class="badge" title="Se subirá en la próxima sincronización">sin subir</span> ' : ''}<button class="btn ghost" data-del="${esc(n.id)}" title="Eliminar">🗑</button></td></tr>`).join('')}
    </tbody></table></div>`;
  $('#filter').oninput = e => { const q = norm(e.target.value); $$('tbody tr').forEach(tr => tr.hidden = !tr.dataset.t.includes(q)); };
  // Confirmación con doble clic en la página: confirm() no se muestra en algunos navegadores integrados.
  $$('[data-del]').forEach(b => b.onclick = async () => {
    if (!b.dataset.sure) {
      b.dataset.sure = 1; b.textContent = '¿Eliminar? Pulsa otra vez'; b.classList.add('danger');
      return setTimeout(() => { delete b.dataset.sure; b.textContent = '🗑'; b.classList.remove('danger'); }, 4000);
    }
    const n = byId.get(b.dataset.del);
    try { await removeNote(n); } catch (err) { return toast('No se pudo borrar: ' + (err.message || err)); }
    await loadAll(); list(sub); toast(`Eliminado: ${n.title}`);
  });
}

function viewer(id, s, e) {
  const n = byId.get(id);
  if (!n) return view.innerHTML = emptyState('No encontré ese apunte');
  if (!seen.has(id)) { seen.add(id); ls.set('pp_seen', [...seen]); queueProgress(); }
  const bs = blocks(n), sameSub = notes.filter(x => x.subject === n.subject), idx = sameSub.indexOf(n), next = sameSub[idx + 1];
  s = s == null ? -1 : +s; e = e == null ? -1 : +e;
  view.innerHTML = `
    <div class="card course-head">
      <div><h1>${esc(n.title)}</h1><div class="muted">${esc(n.subject)} · ${minutes(n)} min de lectura${n.file ? ' · ' + esc(n.file) : ''}</div></div>
      <span class="spacer"></span>
      <a class="btn" href="#/flashcards/${enc(n.id)}">Flashcards</a>
      <a class="btn primary" href="#/quiz/${enc(n.id)}">Ponme a prueba</a>
    </div>
    <div class="course">
      <div class="card lesson">
        <div class="hero"><h2>${esc(n.title)}</h2><small>Papuestudiosa Academy</small><i class="shape s1"></i><i class="shape s2"></i><i class="shape s3"></i></div>
        <div class="lesson-bar">
          <button class="btn ghost" id="sum"><span class="spark">✦</span> Resumir ideas clave</button>
          <a class="btn ghost" href="#/flashcards/${enc(n.id)}"><span class="spark">✦</span> Flashcards</a>
          <a class="btn ghost" href="#/quiz/${enc(n.id)}"><span class="spark">✦</span> Ponme a prueba</a>
          <span class="spacer"></span>
          ${next ? `<a class="btn" href="${noteLink(next)}">Siguiente</a>` : ''}
        </div>
        <div id="sumbox"></div>
        <article class="note-body">${bs.map((b, i) => b.h ? `<h3 id="b${i}">${esc(b.t)}</h3>` : `<p id="b${i}" class="${i >= s && i <= e ? 'hit' : ''}">${esc(b.t)}</p>`).join('')}</article>
      </div>
      <aside class="card toc"><div class="toc-head">▣ Contenido</div><div class="toc-list">
        ${sameSub.map(x => `<div class="toc-group ${x === n ? 'open' : ''}"><a href="${noteLink(x)}">${esc(x.title)}<span class="muted">${blocks(x).filter(b => b.h).length} secciones │ ${minutes(x)} min</span></a>
          ${x === n ? `<div class="toc-items">${bs.map((b, i) => b.h ? `<a href="#" data-go="${i}"><i class="dot ${seen.has(id) ? 'seen' : ''}"></i>${esc(b.t)}</a>` : '').join('') || '<span class="muted">Sin secciones detectadas</span>'}</div>` : ''}
        </div>`).join('')}
      </div></aside>
    </div>`;
  $$('[data-go]').forEach(a => a.onclick = ev => { ev.preventDefault(); $('#b' + a.dataset.go).scrollIntoView({ behavior: 'smooth' }); });
  $('#sum').onclick = () => {
    const box = $('#sumbox');
    box.innerHTML = box.innerHTML ? '' : `<div class="summary"><b>Ideas clave</b><ul>${summary(n).map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`;
  };
  if (s >= 0) setTimeout(() => $('#b' + s)?.scrollIntoView({ block: 'center' }), 50);
}

function results(q = '') {
  $('#q').value = q;
  const res = search(q, 200);
  view.innerHTML = `<div class="card pad"><h1>Resultados para «${esc(q)}»</h1><p class="muted">${groupResults(res).length} apuntes contienen algo relacionado</p>
    ${res.length ? resultsHTML(res) : '<p>No encontré nada. Prueba con otras palabras o pregúntale al <a href="#/consultor" style="color:var(--accent)">consultor</a>.</p>'}</div>`;
}

/* ---- consultor ---- */
const chatLog = [];
function answer(q) {
  if (!words(q).some(processTerm)) return 'Escríbeme un tema o una pregunta con palabras clave, por ejemplo: <i>¿qué es el marketing inbound?</i>';
  const res = search(q, 40);
  if (!res.length) return `No encontré nada sobre «${esc(q)}» en tus apuntes. Prueba con sinónimos o palabras más concretas.`;
  const terms = new Set(res.flatMap(r => r.terms)), top = res[0], n = byId.get(top.noteId);
  const qt = new Set(words(q).map(processTerm).filter(Boolean));
  let best = '', bestScore = 0;
  for (const s of sentences(top.text)) {
    const sc = new Set(words(s).map(processTerm).filter(t => qt.has(t))).size + (DEF_ES.test(s) || DEF_COLON.test(s) ? 0.5 : 0);
    if (sc > bestScore) { bestScore = sc; best = s; }
  }
  const groups = groupResults(res);
  return `Según <b>${esc(n.title)}</b> (${esc(top.heading)}):
    <blockquote>${highlight(best || top.text.slice(0, 300), terms)}</blockquote>
    <a class="btn" href="${noteLink(n, top.s, top.e)}">Abrir en el apunte →</a>
    ${groups.length > 1 || groups[0][1].length > 1 ? `<p><b>Apuntes relacionados (${groups.length}):</b></p>${resultsHTML(res, 5)}` : ''}`;
}
function chat() {
  const heads = shuffle(notes.flatMap(n => blocks(n).filter(b => b.h && b.t.length < 50).map(b => b.t))).slice(0, 4);
  if (!chatLog.length) chatLog.push(['bot', `¡Hola! Soy tu consultor de apuntes. Pregúntame sobre cualquier tema y te muestro lo que dicen tus apuntes. ${notes.length ? '' : '<br><b>Primero sube algún apunte.</b>'}`]);
  view.innerHTML = `<div class="card chat">
    <div class="pad" style="border-bottom:1px solid var(--line)"><h2><span class="spark">✦</span> Consultor de apuntes</h2><div class="muted">Busca en el contenido de todos tus apuntes. Gratis y sin conexión a ninguna IA externa.</div>
      ${heads.length ? `<div class="chips">${heads.map(h => `<button class="chip">${esc(h)}</button>`).join('')}</div>` : ''}</div>
    <div class="msgs" id="msgs"></div>
    <form id="ask"><input class="input" id="askq" placeholder="Pregunta sobre un tema…" autocomplete="off" required><button class="btn primary">Enviar</button></form></div>`;
  const draw = () => { $('#msgs').innerHTML = chatLog.map(([who, html]) => `<div class="msg ${who}">${html}</div>`).join(''); $('#msgs').scrollTop = 1e9; };
  const ask = q => { chatLog.push(['me', esc(q)], ['bot', answer(q)]); draw(); };
  $('#ask').onsubmit = ev => { ev.preventDefault(); ask($('#askq').value); $('#askq').value = ''; };
  $$('.chip').forEach(c => c.onclick = () => ask(c.textContent));
  draw(); $('#askq').focus();
}

/* ---- flashcards ---- */
function flash(preId) {
  if (!notes.length) return view.innerHTML = emptyState('No hay apuntes para crear flashcards');
  view.innerHTML = `<div class="card pad stack"><div><h1>Flashcards</h1><p class="muted">Se generan solas a partir de definiciones, títulos y frases clave de los apuntes que elijas. Las que aciertes vuelven en unos días; las que falles, enseguida.</p></div>
    ${picker(preId)}<div class="row"><label class="muted"><input type="checkbox" id="all"> Incluir las que no tocan hoy</label><span class="spacer"></span><button class="btn primary" id="go">Empezar repaso</button></div></div>`;
  bindPicker();
  $('#all').checked = !!preId;
  $('#go').onclick = () => {
    const all = picked().flatMap(cardsFor);
    const deck = $('#all').checked ? shuffle(all) : shuffle(all.filter(isDue));
    if (!deck.length) return toast(all.length ? '¡Estás al día! Marca "Incluir las que no tocan hoy" para repasar igualmente.' : 'No se pudieron generar tarjetas de esos apuntes.');
    study(deck);
  };
  if (preId) $('#go').click();
}
function study(deck) {
  let i = 0, ok = 0;
  const show = () => {
    if (i >= deck.length) return view.innerHTML = `<div class="card pad empty"><h1>¡Repaso terminado!</h1><p>Acertaste ${ok} de ${deck.length}.</p><div class="row center"><a class="btn primary" href="#/quiz">Hacer un quiz</a><button class="btn" onclick="route()">Otro repaso</button></div></div>`;
    const c = deck[i], n = byId.get(c.noteId);
    view.innerHTML = `<div class="stack" style="max-width:680px;margin:auto">
      <div class="row"><span class="muted">${i + 1} / ${deck.length}</span><span class="spacer"></span><a class="muted" href="${noteLink(n, c.at, c.at)}">${esc(n.title)} ↗</a></div>
      <div class="progress"><div style="width:${i / deck.length * 100}%"></div></div>
      <div class="flash" id="card"><div class="flash-inner">
        <div class="face"><span class="kind">${c.kind === 'def' ? 'Concepto' : 'Completa'}</span><div class="big">${esc(c.kind === 'def' ? c.term : c.text)}</div><p class="muted">Toca para ver la respuesta</p></div>
        <div class="face back"><span class="kind">Respuesta</span><div class="${c.kind === 'def' ? '' : 'big'}">${esc(c.kind === 'def' ? c.def : c.term)}</div></div>
      </div></div>
      <div class="row center"><button class="btn danger" id="no">✗ Repasar otra vez</button><button class="btn primary" id="yes">✓ Lo sabía</button></div></div>`;
    $('#card').onclick = () => $('#card').classList.toggle('flipped');
    $('#no').onclick = () => { grade(c, false); deck.push(c); i++; show(); };
    $('#yes').onclick = () => { grade(c, true); ok++; i++; show(); };
  };
  show();
}

/* ---- quizzes ---- */
function quiz(preId) {
  if (!notes.length) return view.innerHTML = emptyState('No hay apuntes para crear quizzes');
  view.innerHTML = `<div class="card pad stack"><div><h1>Quizzes</h1><p class="muted">Preguntas de opción múltiple creadas a partir de los apuntes seleccionados.</p></div>
    ${picker(preId)}<div class="row"><label>Preguntas <select class="input" id="num"><option>5</option><option selected>10</option><option>20</option><option>40</option></select></label><span class="spacer"></span><button class="btn primary" id="go">Empezar quiz</button></div></div>`;
  bindPicker();
  $('#go').onclick = () => {
    const qs = makeQuiz(picked().flatMap(cardsFor), +$('#num').value);
    if (!qs.length) return toast('No hay suficiente contenido en esos apuntes para crear preguntas. Elige más apuntes.');
    runQuiz(qs);
  };
}
function runQuiz(qs) {
  let i = 0; const wrong = [];
  const show = () => {
    if (i >= qs.length) {
      const pct = Math.round((qs.length - wrong.length) / qs.length * 100);
      return view.innerHTML = `<div class="card pad stack"><h1>Resultado: ${qs.length - wrong.length}/${qs.length} (${pct}%)</h1>
        <p>${pct >= 80 ? '¡Excelente! 🎉' : pct >= 50 ? 'Bien, pero repasa los fallos.' : 'Toca repasar estos temas.'}</p>
        ${wrong.length ? `<h3>Para repasar</h3>${wrong.map(q => { const n = byId.get(q.card.noteId); return `<div class="result"><b>${esc(q.card.term)}</b> — <a style="color:var(--accent)" href="${noteLink(n, q.card.at, q.card.at)}">${esc(n.title)}</a><p class="muted">${esc(q.body)}</p></div>`; }).join('')}` : ''}
        <div class="row"><button class="btn primary" id="again">Otro quiz</button><a class="btn" href="#/flashcards">Ir a flashcards</a></div></div>`, $('#again').onclick = route;
    }
    const q = qs[i];
    view.innerHTML = `<div class="card pad stack" style="max-width:760px;margin:auto">
      <div class="row"><span class="muted">Pregunta ${i + 1} de ${qs.length}</span><span class="spacer"></span><span class="badge">${esc(byId.get(q.card.noteId).subject)}</span></div>
      <div class="progress"><div style="width:${i / qs.length * 100}%"></div></div>
      <div><h2>${q.prompt}</h2><div class="qbody">${esc(q.body)}</div>
      <div class="opts">${q.opts.map(o => `<button class="opt">${esc(o)}</button>`).join('')}</div></div>
      <div class="row" id="after" hidden><span id="fb"></span><span class="spacer"></span><button class="btn primary" id="next">Siguiente</button></div></div>`;
    $$('.opt').forEach(b => b.onclick = () => {
      const ok = b.textContent === q.card.term;
      $$('.opt').forEach(x => { x.disabled = true; if (x.textContent === q.card.term) x.classList.add('ok'); });
      if (!ok) { b.classList.add('bad'); wrong.push(q); }
      grade(q.card, ok);
      $('#fb').innerHTML = ok ? '<b style="color:var(--ok)">¡Correcto!</b>' : `<b style="color:var(--bad)">Era: ${esc(q.card.term)}</b>`;
      $('#after').hidden = false; $('#next').focus();
    });
    $('#next').onclick = () => { i++; show(); };
  };
  show();
}

/* ---- subir ---- */
function upload() {
  view.innerHTML = `<div class="stack">
    <div class="card pad stack"><div><h1>Subir apuntes</h1><p class="muted">PDF, Word (.docx), TXT o Markdown. Solo se guarda el <b>texto</b> (mucho más ligero que el archivo) y queda buscable por contenido. Todo se procesa en tu navegador.</p></div>
      <div class="row"><label>Asignatura <input class="input" id="sub" list="subs" placeholder="Ej: Marketing digital"></label><datalist id="subs">${subjects().map(s => `<option value="${esc(s)}">`).join('')}</datalist>
        <span class="muted">Si subes una carpeta y no pones asignatura, se usa el nombre de cada carpeta.</span></div>
      <div class="drop" id="drop"><p><b>Arrastra aquí tus archivos</b> o</p>
        <div class="row center"><label class="btn primary">Elegir archivos<input type="file" id="files" multiple accept=".pdf,.docx,.txt,.md" hidden></label>
        <label class="btn">Elegir carpeta<input type="file" id="dir" webkitdirectory multiple hidden></label></div></div>
      <ul class="log" id="log"></ul></div>
    <div class="card pad stack"><div><h2>Dónde se guardan</h2>
      <p class="muted">${user ? `Se guardan en <b>tu cuenta</b> (${esc(user.email)}) y se sincronizan entre tus dispositivos. Exportar sirve como copia extra.`
        : cloudOn ? `Ahora mismo solo en <b>este navegador</b>. <a href="#/cuenta" style="color:var(--accent)">Inicia sesión</a> para guardarlos en tu cuenta y verlos en cualquier dispositivo.`
        : `Se guardan en <b>este navegador</b>. Exporta de vez en cuando como copia de seguridad.`}</p></div>
      <div class="row"><button class="btn primary" id="exp">⇩ Exportar apuntes.json</button><label class="btn">⇧ Importar .json<input type="file" id="imp" accept=".json" hidden></label><span class="muted" id="usage"></span></div></div></div>`;
  const drop = $('#drop');
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); importFiles([...e.dataTransfer.files]); };
  $('#files').onchange = e => importFiles([...e.target.files]);
  $('#dir').onchange = e => importFiles([...e.target.files].filter(f => /\.(pdf|docx|txt|md)$/i.test(f.name)));
  $('#exp').onclick = () => {
    const data = JSON.stringify({ version: 1, exported: new Date().toISOString(), notes: notes.map(({ _b, _c, web, owner, ...n }) => n) });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([data], { type: 'application/json' })), download: 'apuntes.json' });
    a.click(); URL.revokeObjectURL(a.href);
  };
  $('#imp').onchange = async e => {
    try {
      const ns = (JSON.parse(await e.target.files[0].text()).notes || []).filter(n => n && typeof n.id === 'string' && typeof n.title === 'string' && typeof n.text === 'string');
      for (const { owner, ...n } of ns) await dbPut({ ...n, subject: String(n.subject || 'General') });
      ns.forEach(n => hidden.delete(n.id)); ls.set("pp_hidden", [...hidden]);
      await loadAll(); toast(`Importados ${ns.length} apuntes.`); sync();
    } catch (err) { toast('Archivo no válido: ' + err.message); }
  };
  navigator.storage?.estimate?.().then(({ usage }) => $('#usage').textContent = `Ocupado en este navegador: ${(usage / 1048576).toFixed(1)} MB`);
}

async function importFiles(files) {
  if (!files.length) return;
  const log = $('#log'), typed = $('#sub').value.trim();
  let added = 0;
  for (const f of files) {
    const li = document.createElement('li'); li.textContent = `⏳ ${f.name}`; log.prepend(li);
    try {
      const text = (await fileToText(f)).trim();
      if (text.length < 30) throw new Error('no tiene texto seleccionable (¿es un escaneo? pásalo antes por un OCR)');
      const folder = f.webkitRelativePath?.split('/').slice(-2, -1)[0];
      await dbPut({ id: crypto.randomUUID(), title: f.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' '), subject: typed || folder || 'General', text, file: f.name, origSize: f.size, added: Date.now() });
      li.textContent = `✓ ${f.name} — ${(f.size / 1024).toFixed(0)} KB → ${(text.length / 1024).toFixed(0)} KB de texto`; added++;
    } catch (err) { li.textContent = `✗ ${f.name}: ${err.message}`; li.style.color = 'var(--bad)'; }
  }
  if (added) { await loadAll(); $('#subs').innerHTML = subjects().map(s => `<option value="${esc(s)}">`).join(''); sync(); }
}

/* ---------------- router ---------------- */
const routes = { inicio: home, apuntes: list, apunte: viewer, consultor: chat, flashcards: flash, quiz, subir: upload, buscar: results, cuenta: account };
function route() {
  const [name, ...args] = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  (routes[name] || home)(...args);
  $$('[data-r]').forEach(a => a.classList.toggle('on', a.dataset.r === (routes[name] ? name : 'inicio')));
  document.body.classList.remove('nav-open');
  if (name !== 'apunte') scrollTo(0, 0);
}
$('#search').onsubmit = e => { e.preventDefault(); location.hash = '#/buscar/' + enc($('#q').value); };
$('#menu').onclick = () => document.body.classList.toggle('nav-open');
window.onhashchange = route;
loadAll().then(route).then(cloudInit).catch(err => view.innerHTML = `<div class="card pad">Error al cargar: ${esc(err.message)}</div>`);
