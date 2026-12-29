{
const { TOOLS, ROUTES, ALIAS, AREAS, run, read, num, list, example, f } = ING;
const app = document.getElementById('app'), savedEl = document.getElementById('saved');
const by = Object.fromEntries(TOOLS.map(t => [t.id, t]));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const CATS = [...new Set(TOOLS.map(t => t.cat))];
const ACC = { id: '_acc', type: 'table', label: 'Plan de acción', cols: [{ label: 'Qué se va a hacer' }, { label: 'Responsable' }, { label: 'Fecha' }, { label: 'Estado', opts: ['Pendiente', 'En curso', 'Hecho'] }] };
const S = { studies: {}, cur: null, route: 0, cat: '', q: '' };
let db = null, uid = null, dl = null, mode = 'espera', dirty = new Set();

// ---------- Guardado: base privada de cada persona; si no está disponible, este navegador ----------
const LS = 'guia-ing-v1';
const PWA = !window.claude && location.protocol.startsWith('http'); // instalada como app web, fuera de Claude
const fileSaver = { async save({ filename, data }) { const u = URL.createObjectURL(new Blob([data], { type: filename.endsWith('.json') ? 'application/json' : 'text/html' })), a = document.createElement('a'); a.href = u; a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); } };
// Copia de respaldo: al importar, por cada estudio repetido queda el más reciente.
function importar(txt) {
  const o = JSON.parse(txt), l = Array.isArray(o?.estudios) ? o.estudios : null; if (!l) throw 0; let n = 0;
  for (const s of l) {
    if (!s || !/^e-[a-z0-9]+$/.test(s.id) || !by[s.tool] || !s.vals || typeof s.vals !== 'object' || !Array.isArray(s.acc) || !s.acc.every(Array.isArray)) continue;
    if (by[s.tool].fields.some(fd => { const v = s.vals[fd.id]; return v != null && (fd.type === 'table' ? !Array.isArray(v) || !v.every(Array.isArray) : fd.type === 'score' ? !Array.isArray(v) : typeof v === 'object'); })) continue;
    if (S.studies[s.id]?.t >= s.t) continue;
    S.studies[s.id] = { ...nuevo(s.tool), ...s, name: String(s.name || ''), pend: s.pend && typeof s.pend === 'object' ? s.pend : {}, t: +s.t || Date.now() }; dirty.add(s.id); n++;
  }
  if (n) flush(); return n;
}
const say = t => savedEl.textContent = t;
const has = s => Object.values(s.vals).some(v => Array.isArray(v) ? v.flat().some(x => x != null && x !== '') : v) || s.acc.some(r => r.some(Boolean));
let timer, busy = false;
function touch(s) { s.t = Date.now(); S.studies[s.id] = s; dirty.add(s.id); say('Guardando…'); clearTimeout(timer); timer = setTimeout(flush, 700); }
async function flush() {
  if (busy || mode === 'espera') return; busy = true;
  try {
    if (mode === 'db') { for (const id of [...dirty]) { dirty.delete(id); try { const ref = db.collection('data/users/' + uid).doc(id), s = S.studies[id]; if (s) await ref.set({ j: JSON.stringify(s), t: s.t }); else await ref.delete(); } catch (e) { dirty.add(id); throw e; } } say('Guardado en tu cuenta.'); }
    else { localStorage.setItem(LS, JSON.stringify(S.studies)); dirty.clear(); say(PWA ? 'Guardado en este dispositivo.' : 'Guardado solo en este navegador.'); }
  } catch { say('No se pudo guardar. Descarga o copia el informe para no perderlo.'); }
  busy = false; if (dirty.size && mode === 'db') { clearTimeout(timer); timer = setTimeout(flush, 5000); }
}
async function connect() {
  const c = window.claude, use = n => c?.use ? c.use(n).catch(() => null) : null;
  (PWA ? Promise.resolve(fileSaver) : use('downloads'))?.then(d => { dl = d; document.getElementById('dl')?.toggleAttribute('hidden', !d); });
  const lim = new Promise(r => setTimeout(r, 12000, null));
  try {
    const [d, u] = await Promise.race([Promise.all([use('db'), use('user')]), lim.then(() => [null, null])]);
    if (!d || !u) throw 0; const id = await u.id(); if (!id) throw 0;
    const snap = await d.collection('data/users/' + id).get();
    db = d; uid = id; mode = 'db';
    for (const x of snap.docs) if (!dirty.has(x.id)) try { S.studies[x.id] = JSON.parse(x.data().j); } catch {}
  } catch { mode = 'local'; try { const o = JSON.parse(localStorage.getItem(LS) || '{}'); for (const k in o) if (!dirty.has(k)) S.studies[k] = o[k]; } catch {} }
  if (dirty.size) flush(); else say(mode === 'db' ? 'Tus estudios se guardan en tu cuenta.' : PWA ? 'Tus estudios se guardan solo en este dispositivo. Exporta una copia con frecuencia.' : 'Tus estudios se guardan solo en este navegador.');
  const h = location.hash.slice(1); if (h === 'estudios' || (h.startsWith('e-') && S.cur?.id !== h)) route();
}
const nuevo = tool => ({ id: 'e-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), tool, name: '', vals: {}, pend: {}, acc: [], step: 0, all: false, ex: false, t: 0 });

// ---------- Rutas ----------
const go = h => { if (location.hash === '#' + h) route(); else location.hash = h; };
function route() {
  stopCrono(); const h = location.hash.slice(1) || 'inicio';
  document.querySelectorAll('header [data-go]').forEach(b => b.dataset.go === h ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  if (by[h]) { if (S.cur?.tool !== h) S.cur = nuevo(h); viewTool(); }
  else if (h.startsWith('e-') && S.studies[h] && by[S.studies[h].tool]) { S.cur = S.studies[h]; viewTool(); }
  else if (h === 'estudios') viewStudies(); else if (h === 'cobertura') viewCover(); else viewHome();
  scrollTo(0, 0);
}

// ---------- Inicio ----------
const toolBtn = t => `<button class="tool" data-go="${t.id}"><b>${t.name}</b><span>${t.q}</span></button>`;
function viewHome() {
  app.innerHTML = `<div class="hero"><div class="w"><div class="top"><div><h1>¿Qué quieres resolver?</h1><p>Elige un problema y sigue la ruta. Cada herramienta te pide los datos uno por uno y te explica cómo levantarlos si no los tienes.</p></div>
  <div><label for="prob">Mi problema es</label><select id="prob">${ROUTES.map((r, i) => `<option value="${i}" ${i === S.route ? 'selected' : ''}>${r[0]}</option>`).join('')}</select></div></div><div class="scale" id="ruta"></div></div></div>
  <section class="w"><div class="head"><h2>O ve directo a una herramienta</h2><div style="flex:0 1 340px"><input id="busca" type="search" aria-label="Buscar herramienta" placeholder="Busca: OEE, inventario, defectos…" value="${esc(S.q)}"></div></div>
  <div class="chips" id="cats">${['', ...CATS].map(c => `<button data-cat="${c}" aria-pressed="${c === S.cat}">${c || 'Todas'}</button>`).join('')}</div><div id="lista"></div></section>`;
  drawRoute(); drawList();
}
const drawRoute = () => document.getElementById('ruta').innerHTML = ROUTES[S.route][1].map(([id, w]) => `<button data-go="${id}"><b>${by[id].name}</b><span>${w}</span></button>`).join('');
function drawList() {
  const w = norm(S.q).split(/\s+/).filter(Boolean), ok = t => (!S.cat || t.cat === S.cat) && w.every(x => norm([t.name, t.full, t.q, t.use, t.cat, ALIAS[t.id]].join(' ')).includes(x));
  document.getElementById('lista').innerHTML = CATS.map(c => { const l = TOOLS.filter(t => t.cat === c && ok(t)); return l.length ? `<div class="cat"><h3>${c}</h3><div>${l.map(toolBtn).join('')}</div></div>` : ''; }).join('') || `<p style="padding-block:24px">No encontré esa herramienta. Prueba con otra palabra o mira en Cobertura lo que está pendiente.</p>`;
}
function viewStudies() {
  const l = Object.values(S.studies).filter(s => by[s.tool]).sort((a, b) => b.t - a.t), open = l.flatMap(s => s.acc.filter(r => r[0] && r[3] !== 'Hecho').map(r => [s, r]));
  app.innerHTML = `<section class="w"><h1>Mis estudios</h1>${l.length ? `<div style="margin-top:24px">${l.map(s => { const r = run(by[s.tool], s.vals), p = Object.keys(s.pend).filter(k => s.pend[k] && r.miss.includes(k)).length; return `<div class="study"><button class="tool" data-go="${esc(s.id)}"><b>${esc(s.name || by[s.tool].name)}</b><span>${by[s.tool].name} · ${new Date(s.t).toLocaleDateString('es-CO')}${s.ex ? ' · con datos de ejemplo' : ''}</span></button><b>${r.res ? esc(r.res.big[0]) : p ? `${p} dato(s) por levantar` : 'Sin terminar'}</b><button data-del="${esc(s.id)}">Eliminar</button></div>`; }).join('')}</div>
  <h2 style="margin-top:40px">Acciones abiertas</h2>${open.length ? `<div class="scroll" style="margin-top:12px"><table class="view"><tr><th>Acción</th><th>Responsable</th><th>Fecha</th><th>Estudio</th></tr>${open.map(([s, r]) => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td>${esc(r[2])}</td><td>${esc(s.name || by[s.tool].name)}</td></tr>`).join('')}</table></div>` : '<p style="margin-top:8px">No tienes acciones pendientes. Se agregan al final de cada estudio.</p>'}`
    : `<p style="margin:12px 0 20px;max-width:60ch">${mode === 'espera' ? 'Buscando tus estudios…' : 'Todavía no tienes estudios. Se guardan solos en cuanto escribes el primer dato.'}</p><button class="main" data-go="inicio">Elegir una herramienta</button>`}
  ${PWA ? `<h2 style="margin-top:40px">Copia de respaldo</h2><p style="margin:8px 0 14px;max-width:62ch">Los estudios viven solo en este dispositivo. Exporta una copia y guárdala en tu Drive o correo.</p><div class="acts"><button data-act="exp" ${l.length ? '' : 'disabled'}>Exportar copia</button><button data-act="imp">Importar copia</button><input id="arch" type="file" accept=".json,application/json" hidden></div><p class="msg" id="actmsg" aria-live="polite"></p>` : ''}</section>`;
}
function viewCover() {
  app.innerHTML = `<section class="w"><h1>Qué cubre esta guía</h1><p style="max-width:68ch;margin:12px 0 24px">Son ${TOOLS.length} herramientas ordenadas según las 14 áreas del cuerpo de conocimiento de ingeniería industrial y de sistemas del IISE. A la derecha está lo que falta por construir.</p>
  ${AREAS.map(([a, l, p]) => `<div class="area"><h3>${a}</h3><div>${l.map(i => `<button class="link" data-go="${i}">${by[i].name}</button>`).join('') || 'Sin herramientas todavía'}</div><p>Pendiente: ${p}.</p></div>`).join('')}</section>`;
}

// ---------- Herramienta ----------
const opts = (o, v) => o.map(x => `<option ${x === (v || o[0]) ? 'selected' : ''}>${esc(x)}</option>`).join('');
function rowsOf(s, fd) { if (fd.id === '_acc') { if (!s.acc.length) s.acc.push([]); return s.acc; } const r = s.vals[fd.id] ||= []; while (r.length < 3) r.push([]); return r; }
const tableHTML = (s, fd) => `<div class="scroll"><table class="edit"><tr>${fd.cols.map(c => `<th>${c.label}</th>`).join('')}<th></th></tr>${rowsOf(s, fd).map((r, i) => `<tr>${fd.cols.map((c, j) => `<td>${c.opts ? `<select data-t="${fd.id}" data-i="${i}" data-j="${j}" aria-label="${c.label}, fila ${i + 1}">${opts(c.opts, r[j])}</select>` : `<input data-t="${fd.id}" data-i="${i}" data-j="${j}" ${c.num ? 'inputmode="decimal"' : ''} aria-label="${c.label}, fila ${i + 1}" ${!i && fd.ex ? `placeholder="${esc(fd.ex[0][j])}"` : ''} value="${esc(r[j])}">`}</td>`).join('')}<td><button data-rm="${fd.id}" data-i="${i}" aria-label="Quitar fila ${i + 1}">×</button></td></tr>`).join('')}</table></div><button data-add="${fd.id}" style="margin-top:8px">Agregar fila</button>`;
function control(s, fd) {
  const v = s.vals[fd.id], id = 'f-' + fd.id;
  if (fd.type === 'num') return `<div class="unit"><input id="${id}" data-f="${fd.id}" inputmode="decimal" autocomplete="off" aria-label="${fd.label}" placeholder="Ej.: ${typeof fd.ex === 'number' ? f(fd.ex, 3) : fd.ex}" value="${esc(v)}"><span>${fd.unit}</span></div>`;
  if (fd.type === 'text') return `<textarea id="${id}" data-f="${fd.id}" aria-label="${fd.label}" placeholder="Ej.: ${esc(fd.ex)}">${esc(v)}</textarea>`;
  if (fd.type === 'list') return `${fd.cron ? `<div class="crono"><output id="reloj">0,0 s</output><button class="main" data-cron="go" id="cgo">Iniciar</button><button data-cron="lap" id="clap" disabled>Registrar ciclo</button></div>` : ''}<textarea id="${id}" data-f="${fd.id}" inputmode="text" aria-label="${fd.label}" placeholder="Ej.: ${esc(fd.ex.split(' ').slice(0, 6).join(' '))}">${esc(v)}</textarea><p class="msg">${fd.unit[0].toUpperCase() + fd.unit.slice(1)}. Separa los datos con espacios o pégalos desde Excel. Usa coma o punto para decimales, sin separador de miles.</p>`;
  if (fd.type === 'score') return fd.items.map((t, i) => `<fieldset><legend>${t}</legend><div class="rate">${[0, 1, 2, 3, 4].map(n => `<label><input type="radio" name="${id}-${i}" data-s="${fd.id}" data-i="${i}" value="${n}" ${v?.[i] === n ? 'checked' : ''}><span>${n}</span></label>`).join('')}</div></fieldset>`).join('');
  return tableHTML(s, fd) + '<p class="msg">Puedes pegar varias filas y columnas desde Excel en la primera casilla.</p>';
}
const helpHTML = fd => `<h3>Cómo conseguir este dato</h3><p style="margin-top:8px"><b>Dónde buscar:</b> ${fd.help.src}</p><ol>${fd.help.how.map(x => `<li>${x}</li>`).join('')}</ol>${fd.help.tip ? `<p>${fd.help.tip}</p>` : ''}${fd.help.tool ? `<button class="link" data-go="${fd.help.tool}">Abrir: ${by[fd.help.tool].name}</button>` : ''}`;
const fieldHTML = (s, fd) => `<div class="field" data-field="${fd.id}"><h3>${fd.label}${fd.opt ? ' (opcional)' : ''}</h3><p class="why">${fd.why}</p>${control(s, fd)}<p class="msg" id="m-${fd.id}" aria-live="polite"></p><button data-help="${fd.id}" aria-expanded="${!!s.pend[fd.id]}">No tengo este dato</button><div class="help" id="h-${fd.id}" ${s.pend[fd.id] ? '' : 'hidden'}>${helpHTML(fd)}</div></div>`;
function viewTool() {
  const s = S.cur, t = by[s.tool];
  app.innerHTML = `<section class="w"><div class="head"><div><h1>${t.name}</h1><p>${t.full}. ${t.use}</p></div><div class="acts"><button data-act="ex">Ver con ejemplo</button><button data-act="clear">Empezar de cero</button></div></div>
  <div class="cols"><div class="panel" id="form"></div><div class="panel" id="res" aria-live="off"></div></div>
  <div class="panel" style="margin-top:20px"><div class="head"><div><h2>Plan de acción</h2><p>Convierte el resultado en tareas con responsable y fecha.</p></div></div><div id="acc">${tableHTML(s, ACC)}</div>
  <div class="head" style="margin:24px 0 0"><div style="flex:1 1 280px"><label for="nom">Nombre del estudio</label><input id="nom" value="${esc(s.name)}" placeholder="Ej.: Prensa 2, semana 14"></div><div class="acts"><button data-act="copy">Copiar resumen</button><button data-act="dl" id="dl" ${dl ? '' : 'hidden'}>Descargar informe</button></div></div><p class="msg" id="actmsg" aria-live="polite"></p></div></section>`;
  drawForm(); drawRes();
}
function drawForm() {
  stopCrono(); const s = S.cur, t = by[s.tool], n = t.fields.length; s.step = Math.min(s.step, n - 1);
  const el = document.getElementById('form');
  el.innerHTML = `${s.ex ? '<p class="note">Estás viendo datos de ejemplo. Usa «Empezar de cero» para escribir los tuyos.</p>' : ''}${!s.all && n > 1 ? `<div class="steps" id="pasos"></div>` : ''}${(s.all ? t.fields : [t.fields[s.step]]).map(fd => fieldHTML(s, fd)).join('')}
  <div class="nav">${s.all || n < 2 ? '' : `<button data-act="prev" ${s.step ? '' : 'disabled'}>Anterior</button>${s.step < n - 1 ? '<button class="main" data-act="next">Siguiente</button>' : '<button class="main" data-act="see">Ver resultado</button>'}`}${n > 1 ? `<button class="link" data-act="all" style="margin-inline-start:auto">${s.all ? 'Ir paso a paso' : 'Ver todos los datos'}</button>` : ''}</div>`;
  marks();
}
function marks() {
  const s = S.cur, t = by[s.tool], p = document.getElementById('pasos');
  if (p) p.innerHTML = t.fields.map((fd, i) => { const r = read(fd, s.vals[fd.id]); return `<button data-step="${i}" class="${r.v !== undefined ? 'done' : s.pend[fd.id] ? 'pend' : ''}" ${i === s.step ? 'aria-current="step"' : ''} aria-label="Dato ${i + 1} de ${t.fields.length}: ${fd.label}" title="${fd.label}"></button>`; }).join('');
  for (const fd of t.fields) { const m = document.getElementById('m-' + fd.id); if (!m) continue; const r = read(fd, s.vals[fd.id]); m.className = 'msg' + (r.err ? ' bad' : ''); m.textContent = r.err || (r.v === undefined ? '' : fd.type === 'num' ? (r.v >= 1000 ? `Se lee como ${f(r.v, 4)}` : '') : fd.type === 'list' ? `${r.v.length} datos, de ${f(Math.min(...r.v), 4)} a ${f(Math.max(...r.v), 4)}` : ''); }
}
let lastRes = null;
function drawRes() {
  const s = S.cur, t = by[s.tool], el = document.getElementById('res'); if (!el) return; const empty = !Object.values(s.vals).some(v => Array.isArray(v) ? v.flat().some(x => x != null && x !== '') : v);
  const r = run(t, empty ? example(t) : s.vals), pend = t.fields.filter(fd => s.pend[fd.id] && read(fd, s.vals[fd.id]).v === undefined);
  const plan = pend.length ? `<details open><summary>Datos por levantar (${pend.length})</summary>${pend.map(fd => `<h3 style="margin-top:12px">${fd.label}</h3><p>${fd.help.src}</p><ol>${fd.help.how.map(x => `<li>${x}</li>`).join('')}</ol>`).join('')}</details>` : '';
  lastRes = null;
  if (r.res) {
    const x = r.res; lastRes = x;
    el.innerHTML = `${empty ? '<p class="note">Así se verá tu resultado. Estos números son de ejemplo.</p>' : s.ex ? '<p class="note">Resultado con datos de ejemplo.</p>' : ''}<p style="color:var(--soft)">${esc(x.big[1])}</p><div class="big ${x.big[0].length > 9 ? 'long' : ''}">${esc(x.big[0])}</div>${x.bigText ? `<p style="font-size:20px;margin-top:10px">${esc(x.bigText)}</p>` : ''}
    ${x.kpis.length ? `<div class="kpis">${x.kpis.map(k => `<div><span>${esc(k[0])}</span><b>${esc(k[1])}</b></div>`).join('')}</div>` : ''}<ul class="say">${x.say.filter(Boolean).map(y => `<li>${esc(y)}</li>`).join('')}</ul><div class="ch" id="ch"></div>
    <details><summary>Cómo se calculó</summary><ul>${x.how.map(y => `<li>${esc(y)}</li>`).join('')}</ul></details><h3 style="margin-top:20px">Qué sigue</h3><div class="chips">${x.next.map(i => `<button data-go="${i}">${by[i].name}</button>`).join('')}</div>${plan}`;
    chart();
  } else {
    const todo = t.fields.filter(fd => r.miss.includes(fd.id) || r.errs[fd.id]);
    el.innerHTML = r.fail ? `<h2>Revisa los datos</h2><p style="margin-top:10px">${esc(r.fail)}</p>${plan}` : `<h2>Falta${todo.length > 1 ? 'n' : ''} ${todo.length} dato${todo.length > 1 ? 's' : ''} para calcular</h2><div style="margin-top:12px">${todo.map(fd => `<button class="tool" style="width:100%" data-jump="${fd.id}"><b>${fd.label}</b><span>${esc(r.errs[fd.id] || (s.pend[fd.id] ? 'Por levantar' : 'Sin responder'))}</span></button>`).join('')}</div>${plan}`;
  }
}

// ---------- Gráficos ----------
function chartHTML(c, W) {
  const T = `<h3>${esc(c.title)}</h3>`, P = x => Math.max(0, Math.min(100, x));
  if (c.t === 'bars') { const m = c.max || Math.max(...c.rows.map(r => r[1]), 1e-9); return T + c.rows.map(r => `<div class="row ${r[3] || ''}"><div><span>${esc(r[0])}</span><b>${esc(r[2])}</b></div><div class="track"><i style="width:${P(r[1] / m * 100)}%"></i>${c.mark ? `<u style="left:${P(c.mark / m * 100)}%"></u>` : ''}</div></div>`).join(''); }
  if (c.t === 'stack') { const s = c.rows.reduce((a, r) => a + r[1], 0) || 1; return T + `<div class="stack">${c.rows.filter(r => r[1] > 0).map(r => `<i class="${r[2]}" style="flex:${r[1] / s}" title="${esc(r[0])}: ${f(r[1], 1)} ${c.unit}"></i>`).join('')}</div>${c.rows.map(r => `<div class="key ${r[2]}"><i class="${r[2]}"></i><span>${esc(r[0])}</span><b>${f(r[1], 1)} ${c.unit}</b></div>`).join('')}`; }
  if (c.t === 'chain') return T + `<ol class="chain">${c.rows.map((r, i) => `<li class="${i === c.rows.length - 1 ? 'hot' : ''}"><small>${i ? 'porque' : 'Problema'}</small>${esc(r)}</li>`).join('')}</ol><p><b>Contramedida:</b> ${esc(c.end)}</p>`;
  if (c.t === 'grid') return T + `<div class="scroll"><table class="view"><tr>${c.cols.map(x => `<th>${esc(x)}</th>`).join('')}</tr>${c.rows.map(r => `<tr>${r.map(x => `<td>${esc(x)}</td>`).join('')}</tr>`).join('')}</table></div>`;
  if (c.t === 'gantt') return T + c.rows.map(r => `<div class="row ${r[3] ? 'hot' : ''}"><div><span>${esc(r[0])}${r[3] ? ' (crítica)' : ''}</span><b>${f(r[1], 1)} a ${f(r[2], 1)}${r[3] ? '' : `, holgura ${f(r[4], 1)}`}</b></div><div class="track"><i style="margin-left:${r[1] / c.max * 100}%;width:${(r[2] - r[1]) / c.max * 100}%"></i></div></div>`).join('');
  const Hh = 230, L = 8, R = W - 8, top = 26, bot = Hh - 26, svg = b => T + `<svg viewBox="0 0 ${W} ${Hh}" height="${Hh}" role="img" aria-label="${esc(c.title)}">${b}</svg>`;
  const tx = (x, y, s, a = 'start') => `<text x="${x}" y="${y}" text-anchor="${a}">${esc(s)}</text>`, ln = (x1, y1, x2, y2, e = '') => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="var(--line)" ${e}/>`;
  if (c.t === 'line') {
    const all = [...c.data, ...c.refs.map(r => r[0])], a = Math.min(...all), b = Math.max(...all), k = (b - a) * .08 || 1, y = v => bot - (v - a + k) / (b - a + 2 * k) * (bot - top), x = i => L + i * (R - L) / Math.max(1, c.data.length - 1), hot = c.hot || [], n = c.data.length, last = c.dash ? n - 1 : n;
    return svg(`${ln(L, bot, R, bot)}${c.refs.map(r => ln(L, y(r[0]), R, y(r[0]), 'stroke-dasharray="5 4" style="stroke:var(--bar)"') + tx(L, y(r[0]) - 5, `${r[1]} ${f(r[0], c.dec)}`)).join('')}<polyline fill="none" stroke="var(--ok)" stroke-width="2" points="${c.data.slice(0, last).map((v, i) => x(i) + ',' + y(v)).join(' ')}"/>${c.dash ? `<line x1="${x(n - 2)}" y1="${y(c.data[n - 2])}" x2="${x(n - 1)}" y2="${y(c.data[n - 1])}" stroke="var(--hot)" stroke-width="2" stroke-dasharray="4 4"/>` + tx(R, y(c.data[n - 1]) - 12, `${c.hotLabel} ${f(c.data[n - 1], c.dec)}`, 'end') : ''}${c.data.map((v, i) => `<circle cx="${x(i)}" cy="${y(v)}" r="${hot.includes(i) ? 6 : n > 60 ? 2 : 4}" fill="${hot.includes(i) ? 'var(--hot)' : 'var(--ok)'}" stroke="var(--panel)"><title>${i + 1}: ${f(v, 4)}</title></circle>`).join('')}${tx(L, Hh - 8, '1')}${tx(R, Hh - 8, n, 'end')}`);
  }
  if (c.t === 'hist') {
    const a = Math.min(...c.data), b = Math.max(...c.data), k = Math.min(20, Math.max(4, Math.round(Math.sqrt(c.data.length)))), w = (b - a) / k || 1, n = Array(k).fill(0); c.data.forEach(v => n[Math.min(k - 1, Math.floor((v - a) / w))]++);
    const lo = Math.min(a, c.lo), hi = Math.max(b, c.hi), p = (hi - lo) * .04, x = v => L + (v - lo + p) / (hi - lo + 2 * p) * (R - L), m = Math.max(...n);
    return svg(`${ln(L, bot, R, bot)}${n.map((q, i) => q ? `<rect x="${x(a + i * w) + 1}" width="${Math.max(1, x(a + w) - x(a) - 2)}" y="${bot - q / m * (bot - top - 6)}" height="${q / m * (bot - top - 6)}" fill="var(--bar)"><title>${f(a + i * w, 3)} a ${f(a + (i + 1) * w, 3)}: ${q}</title></rect>` : '').join('')}${[[c.lo, 'Inferior', 'start'], [c.hi, 'Superior', 'end']].map(q => `<line x1="${x(q[0])}" x2="${x(q[0])}" y1="${top - 6}" y2="${bot}" stroke="var(--hot)" stroke-width="2"/>` + tx(x(q[0]), 13, `${q[1]} ${f(q[0], 3)}`, q[2])).join('')}`);
  }
  if (c.t === 'scatter') {
    const e = q => { const a = Math.min(...q), b = Math.max(...q), k = (b - a) * .06; return [a - k, b + k]; }, [xa, xb] = e(c.x), [ya, yb] = e(c.y), x = v => L + (v - xa) / (xb - xa) * (R - L), y = v => bot - (v - ya) / (yb - ya) * (bot - top), Y = v => c.m * v + c.c, x0 = Math.min(...c.x), x1 = Math.max(...c.x);
    return svg(`${ln(L, bot, R, bot)}${ln(L, top, L, bot)}<line x1="${x(x0)}" y1="${y(Y(x0))}" x2="${x(x1)}" y2="${y(Y(x1))}" stroke="var(--hot)" stroke-width="2"/>${c.x.map((v, i) => `<circle cx="${x(v)}" cy="${y(c.y[i])}" r="4.5" fill="var(--ok)" stroke="var(--panel)"><title>X ${f(v, 4)}, Y ${f(c.y[i], 4)}</title></circle>`).join('')}${tx(L, 14, 'Y')}${tx(L, Hh - 8, f(x0, 3))}${tx(R, Hh - 8, 'X hasta ' + f(x1, 3), 'end')}`);
  }
  const pts = Array.from({ length: 81 }, (_, i) => { const x = c.x0 + (c.x1 - c.x0) * i / 80; return [x, c.fn(x)]; }), mx = c.pct ? 1 : Math.max(...pts.map(p => p[1])), mn = c.pct ? 0 : Math.min(...pts.map(p => p[1])) * .9, x = v => L + (v - c.x0) / (c.x1 - c.x0) * (R - L), y = v => bot - (v - mn) / (mx - mn) * (bot - top);
  return svg(`${ln(L, bot, R, bot)}<polyline fill="none" stroke="var(--ok)" stroke-width="2" points="${pts.map(p => x(p[0]) + ',' + y(p[1])).join(' ')}"/>${c.pts.map(p => { const v = c.fn(p[0]), X0 = x(p[0]), s = `${p[1]}: ${f(p[0], 2)}${c.pct ? ' %, acepta ' + f(v * 100, 1) + ' %' : ' und, $ ' + f(v)}`, right = X0 > W * .5; return `<circle cx="${X0}" cy="${y(v)}" r="6" fill="${p[2] ? 'var(--hot)' : 'var(--ok)'}" stroke="var(--panel)" stroke-width="2"/>` + tx(right ? X0 - 4 : X0 + 4, y(v) + (!c.pct && p[2] ? -24 : -14), s, right ? 'end' : 'start'); }).join('')}${tx(L, Hh - 8, f(c.x0))}${tx(R, Hh - 8, f(c.x1) + (c.pct ? ' % defectuoso' : ' unidades por pedido'), 'end')}`);
}
function chart() { const el = document.getElementById('ch'); if (el && lastRes) el.innerHTML = chartHTML(lastRes.chart, Math.max(240, el.clientWidth)); }
let lastW = 0; const ro = new ResizeObserver(() => { if (app.clientWidth !== lastW) { lastW = app.clientWidth; chart(); } }); ro.observe(app);

// ---------- Cronómetro ----------
let c0 = 0, cInt = null;
function stopCrono() { clearInterval(cInt); cInt = null; }
function crono(k) {
  const out = document.getElementById('reloj'), a = document.getElementById('cgo'), b = document.getElementById('clap');
  if (k === 'go') { if (cInt) { stopCrono(); a.textContent = 'Iniciar'; b.disabled = true; } else { c0 = performance.now(); cInt = setInterval(() => out.textContent = f((performance.now() - c0) / 1000, 1) + ' s', 100); a.textContent = 'Detener'; b.disabled = false; } }
  else { const n = performance.now(), v = ((n - c0) / 1000).toFixed(1).replace('.', ','); c0 = n; const x = document.getElementById('f-obs'); x.value = (x.value.trim() + ' ' + v).trim(); x.dispatchEvent(new Event('input', { bubbles: true })); }
}

// ---------- Informe ----------
function resumen() {
  const s = S.cur, t = by[s.tool], r = run(t, s.vals), L = [`${s.name || t.name} (${t.full})`, new Date().toLocaleDateString('es-CO')];
  if (s.ex) L.push('Contiene datos de ejemplo');
  const show = fd => { const v = s.vals[fd.id]; if (read(fd, v).empty || v == null) return s.pend[fd.id] ? 'Por levantar' : 'Sin dato'; return fd.type === 'table' ? v.filter(x => x.some(Boolean)).map(x => x.map(y => y || '').join(' | ')).join('; ') : fd.type === 'score' ? fd.items.map((x, i) => `${x}: ${v[i] ?? '-'}`).join('; ') : v + (fd.type === 'num' ? ' ' + fd.unit : ''); };
  const sec = [['Resultado', r.res ? [`${r.res.big[1]}: ${r.res.big[0]}${r.res.bigText ? ' (' + r.res.bigText + ')' : ''}`, ...r.res.kpis.map(k => k.join(': '))] : [r.fail || 'Incompleto']], ...(r.res ? [['Interpretación', r.res.say.filter(Boolean)]] : []), ['Datos', t.fields.map(fd => `${fd.label} ${show(fd)}`)], ...(r.res ? [['Cálculo', r.res.how]] : []),
    ['Datos por levantar', t.fields.filter(fd => s.pend[fd.id] && read(fd, s.vals[fd.id]).v === undefined).map(fd => `${fd.label} ${fd.help.src} ${fd.help.how.join(' ')}`)], ['Plan de acción', s.acc.filter(a => a[0]).map(a => `${a[0]} | ${a[1] || 'Sin responsable'} | ${a[2] || 'Sin fecha'} | ${a[3] || 'Pendiente'}`)]].filter(x => x[1].length);
  return { L, sec, r };
}
const plain = () => { const { L, sec } = resumen(); return L.join('\n') + '\n\n' + sec.map(([h, a]) => h + '\n' + a.map(x => '- ' + x).join('\n')).join('\n\n'); };
function informe() {
  const { L, sec, r } = resumen(), css = 'body{font:15px/1.5 system-ui,sans-serif;max-width:760px;margin:32px auto;padding:0 20px;color:#121315;--hot:#ff4f00;--bar:#8d929a;--ok:#26292d;--line:#c9ccd1;--panel:#fff;--ink:#121315}h1{margin-bottom:0}.row{margin:9px 0}.row div:first-child{display:flex;justify-content:space-between}.track{height:12px;position:relative;print-color-adjust:exact;-webkit-print-color-adjust:exact}.track i{display:block;height:100%;background:var(--bar)}.hot i,i.hot{background:var(--hot)!important}.ok i,i.ok{background:var(--ok)}.track u{position:absolute;top:-4px;bottom:-4px;width:2px;background:#121315}.stack{display:flex;gap:2px;height:40px;print-color-adjust:exact;-webkit-print-color-adjust:exact}.stack i:not(.ok):not(.hot){background:var(--bar)}.key{display:flex;gap:10px}.key b{margin-left:auto}.key i{width:14px;height:14px}.key i:not(.ok):not(.hot){background:var(--bar)}table{border-collapse:collapse;width:100%}td,th{border-top:1px solid #c9ccd1;padding:6px;text-align:left}svg{width:100%}svg text{font-size:13px}';
  return `<!DOCTYPE html><html lang="es"><meta charset="utf-8"><title>${esc(L[0])}</title><style>${css}</style><h1>${esc(L[0])}</h1><p>${L.slice(1).map(esc).join('. ')}</p>${sec.map(([h, a], i) => `<h2>${h}</h2><ul>${a.map(x => `<li>${esc(x)}</li>`).join('')}</ul>${!i && r.res ? chartHTML(r.res.chart, 720) : ''}`).join('')}</html>`;
}

// ---------- Eventos ----------
const note = m => { const e = document.getElementById('actmsg'); if (e) e.textContent = m; };
function changed(redraw) { const s = S.cur; if (has(s) || S.studies[s.id]) touch(s); marks(); if (redraw !== 0) drawRes(); }
const store = id => id === '_acc' ? S.cur.acc : S.cur.vals[id];
const fdOf = id => id === '_acc' ? ACC : by[S.cur.tool].fields.find(x => x.id === id);
const redrawTable = (id, focus) => { if (id === '_acc') document.getElementById('acc').innerHTML = tableHTML(S.cur, ACC); else drawForm(); if (focus != null) document.querySelector(`[data-t="${id}"][data-i="${focus}"][data-j="0"]`)?.focus(); };
document.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset, s = S.cur;
  if (d.go) return go(d.go);
  if (d.cat !== undefined) { S.cat = d.cat; document.querySelectorAll('[data-cat]').forEach(x => x.setAttribute('aria-pressed', x === b)); return drawList(); }
  if (d.del) { if (!d.sure) { d.sure = 1; b.textContent = '¿Seguro? Eliminar'; return; } delete S.studies[d.del]; if (s?.id === d.del) S.cur = null; dirty.add(d.del); flush(); return viewStudies(); }
  if (d.help) { const on = !s.pend[d.help]; s.pend[d.help] = on; document.getElementById('h-' + d.help).hidden = !on; b.setAttribute('aria-expanded', on); touch(s); marks(); return drawRes(); }
  if (d.add) { const r = store(d.add); r.push([]); return redrawTable(d.add, r.length - 1); }
  if (d.rm) { store(d.rm).splice(+d.i, 1); redrawTable(d.rm); return changed(d.rm === '_acc' ? 0 : 1); }
  if (d.cron) return crono(d.cron);
  if (d.step) { s.step = +d.step; return drawForm(); }
  if (d.jump) { s.step = by[s.tool].fields.findIndex(x => x.id === d.jump); if (!s.all) drawForm(); const el = document.querySelector(`[data-field="${d.jump}"]`); el?.scrollIntoView({ block: 'center' }); el?.querySelector('input,textarea')?.focus({ preventScroll: true }); return; }
  if (d.act === 'next' || d.act === 'prev') { s.step += d.act === 'next' ? 1 : -1; drawForm(); document.querySelector('#form .field input,#form .field textarea')?.focus({ preventScroll: true }); if (document.getElementById('form').getBoundingClientRect().top < 0) document.getElementById('form').scrollIntoView(); }
  if (d.act === 'see') document.getElementById('res').scrollIntoView({ block: 'start' });
  if (d.act === 'all') { s.all = !s.all; drawForm(); }
  if (d.act === 'ex' || d.act === 'clear') { const n = nuevo(s.tool); if (d.act === 'ex') { n.vals = example(by[s.tool]); n.ex = true; n.all = by[s.tool].fields.length > 1; } S.cur = n; history.replaceState(null, '', '#' + s.tool); viewTool(); }
  if (d.act === 'exp') { await fileSaver.save({ filename: `guia-respaldo-${new Date().toLocaleDateString('sv-SE')}.json`, data: JSON.stringify({ version: 1, estudios: Object.values(S.studies) }) }); return note('Copia creada. Revisa tus descargas.'); }
  if (d.act === 'imp') return document.getElementById('arch').click();
  if (d.act === 'copy') navigator.clipboard.writeText(plain()).then(() => note('Resumen copiado.'), () => note('El navegador no permitió copiar.'));
  if (d.act === 'dl' && dl) try { await dl.save({ filename: (norm(s.name || by[s.tool].name).replace(/[^a-z0-9]+/g, '-') || 'informe') + '.html', data: informe() }); note('Informe listo. Ábrelo y usa Imprimir para guardarlo como PDF.'); } catch { note('La descarga no se completó.'); }
});
document.addEventListener('input', e => {
  const x = e.target, d = x.dataset, s = S.cur;
  if (x.id === 'busca') { S.q = x.value; return drawList(); }
  if (x.id === 'prob') { S.route = +x.value; return drawRoute(); }
  if (x.id === 'nom') { s.name = x.value; if (has(s)) touch(s); return; }
  if (d.f) { s.vals[d.f] = x.value; return changed(); }
  if (d.s) { (s.vals[d.s] ||= [])[+d.i] = +x.value; return changed(); }
  if (d.t) { const r = store(d.t)[+d.i]; r[+d.j] = x.value; for (let j = 0; j < r.length; j++) r[j] ??= ''; const c = fdOf(d.t).cols; c.forEach((q, j) => { if (q.opts && !r[j]) r[j] = q.opts[0]; }); changed(d.t === '_acc' ? 0 : 1); }
});
document.addEventListener('paste', e => {
  const d = e.target.dataset; if (!d?.t || e.target.tagName !== 'INPUT') return; const tx = e.clipboardData.getData('text'); if (!/[\t\n]/.test(tx.trim())) return; e.preventDefault();
  const r = store(d.t), c = fdOf(d.t).cols; tx.replace(/\r/g, '').replace(/\n+$/, '').split('\n').slice(0, 500).forEach((l, i) => { const q = r[+d.i + i] ||= []; l.split('\t').forEach((v, j) => { if (c[+d.j + j]) q[+d.j + j] = v.trim(); }); c.forEach((k, j) => { q[j] = k.opts ? (k.opts.includes(q[j]) ? q[j] : k.opts[0]) : q[j] ?? ''; }); });
  redrawTable(d.t); changed(d.t === '_acc' ? 0 : 1);
});
document.addEventListener('change', async e => {
  if (e.target.id !== 'arch' || !e.target.files[0]) return;
  let m; try { const n = importar(await e.target.files[0].text()); m = n ? `Se importaron ${n} estudio(s).` : 'La copia no tiene estudios nuevos.'; } catch { m = 'Ese archivo no es una copia válida de la guía.'; }
  viewStudies(); note(m);
});
addEventListener('hashchange', route);

const hot = window.claude?.hot;
function start(d) { if (d?.cur && by[d.cur.tool]) { S.cur = d.cur; if (has(d.cur)) { S.studies[d.cur.id] = d.cur; dirty.add(d.cur.id); } } route(); connect(); }
hot?.snapshot?.(() => ({ cur: S.cur }));
hot?.ready ? hot.ready(start) : start(hot?.data);
}
