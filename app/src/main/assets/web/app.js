'use strict';
/* Tele: TV, radio y podcasts para Android TV / Fire TV, manejable con el mando. */

const RAW = 'https://raw.githubusercontent.com/LaQuay/TDTChannels/master/';
const NATIVO = typeof window.Nativo !== 'undefined';
const $ = s => document.querySelector(s);

const TABS = [
  { id: 'fav', txt: '⭐ Favoritos' },
  { id: 'tv', txt: '📺 Televisión' },
  { id: 'radio', txt: '📻 Radio' },
  { id: 'pod', txt: '🎙️ Podcasts' },
  { id: 'rtve', txt: '⏪ Ya emitido' },
];

const GENEROS = [
  ['top', '🔥 Lo más escuchado', 26], ['1489', 'Noticias', 1489], ['1545', 'Deportes', 1545],
  ['1303', 'Humor', 1303], ['1487', 'Historia', 1487], ['1488', 'Misterio y crímenes', 1488],
  ['1324', 'Sociedad y cultura', 1324], ['1533', 'Ciencia', 1533], ['1318', 'Tecnología', 1318],
  ['1305', 'Niños y familia', 1305], ['1310', 'Música', 1310], ['1304', 'Educación', 1304],
  ['1321', 'Negocios', 1321], ['1512', 'Salud', 1512], ['1483', 'Ficción', 1483], ['1309', 'Cine y TV', 1309],
];

const ICONOS = {
  'Nacionales': '🇪🇸', 'Informativos': '📰', 'Deportivos': '⚽', 'Deportivas': '⚽', 'Infantiles': '🧸',
  'Autonómicos': '🗺️', 'Autonómicas': '🗺️', 'Musicales': '🎵', 'Religiosos': '⛪', 'Eventuales': '📅',
  'Streaming': '📡', 'Internacional': '🌍', 'Internacionales': '🌍', 'Deportivos Int.': '🏟️',
};
const REGION_PREFERIDA = 'Castilla-La Mancha';

/* ---------- Estado ---------- */
const est = { tab: 'tv', cat: {}, sub: {} };
const datos = { tv: null, radio: null };
let listaActual = [];      // canales visibles ahora (para hacer zapping)
let podsActuales = [];
let podAbierto = null;

const guardado = {
  leer(k, def) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch (e) { return def; } },
  poner(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
};
// Lo importante (favoritos, podcasts seguidos) se guarda en la propia app de Android,
// así no se pierde aunque la web se actualice o se use la copia sin conexión.
const fijo = {
  leer(k, def) {
    try { if (NATIVO && Nativo.leer) { const v = Nativo.leer(k); return v ? JSON.parse(v) : guardado.leer(k, def); } } catch (e) {}
    return guardado.leer(k, def);
  },
  poner(k, v) { try { if (NATIVO && Nativo.guardar) Nativo.guardar(k, JSON.stringify(v)); } catch (e) {} guardado.poner(k, v); },
};
let favs = fijo.leer('favs', []);        // canales de tv y radio
let misPods = fijo.leer('pods', []);     // podcasts seguidos

/* ---------- Red (a través de Android para evitar bloqueos CORS) ---------- */
let nPet = 0; const pend = {};
window.__resp = (id, ok, txt) => { const p = pend[id]; if (!p) return; delete pend[id]; ok ? p.res(txt) : p.rej(new Error(txt)); };
function get(url, ms = 30000) {
  if (NATIVO) {
    return new Promise((res, rej) => {
      const id = 'p' + (++nPet); pend[id] = { res, rej };
      Nativo.get(url, id);
      setTimeout(() => { if (pend[id]) { delete pend[id]; rej(new Error('Tiempo agotado')); } }, ms);
    });
  }
  return fetch(url).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); });
}
function pedirTexto(titulo) {
  if (NATIVO) return new Promise(res => { const id = 't' + (++nPet); pend[id] = { res, rej: () => res('') }; Nativo.pedirTexto(titulo, id); });
  return Promise.resolve(prompt(titulo) || '');
}

/* ---------- Lectura de las listas de TDTChannels ---------- */
function parsear(md, tipo) {
  const cats = []; let cat = null, sub = null;
  const getCat = nombre => { let c = cats.find(x => x.nombre === nombre); if (!c) { c = { nombre, canales: [], subs: [] }; cats.push(c); } return c; };
  for (const linea of md.split('\n')) {
    const l = linea.trim();
    let m;
    if ((m = l.match(/^###\s+(.+)/))) { sub = m[1].trim(); continue; }
    if ((m = l.match(/^##\s+(.+)/))) {
      let n = m[1].trim(); sub = null;
      const mi = n.match(/^Int\.\s*(.+)/);
      if (mi) { n = 'Internacional'; sub = mi[1].trim(); }
      cat = getCat(n); continue;
    }
    if (!cat || !l.startsWith('|') || /^\|\s*-/.test(l) || /^\|\s*(Canal|Emisoras?)\s*\|/.test(l)) continue;
    const celdas = l.split('|').map(s => s.trim());
    const nombre = celdas[1]; if (!nombre) continue;
    const urls = []; let yt = null, logo = '';
    for (const mm of (celdas[2] || '').matchAll(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g)) {
      const t = mm[1].split('#')[0].trim().toLowerCase(), u = mm[2];
      if (u.includes('[')) continue;
      if (t === 'youtube') { yt = yt || u; continue; }
      if (/youtube\.com|youtu\.be|dailymotion|twitch\.tv|\.html?(\?|$)|\.php(\?|$)/i.test(u)) continue;
      if (['m3u8', 'mp3', 'aac', 'stream', 'mpd', 'ogg', 'opus'].includes(t)) urls.push(u);
    }
    const ml = (celdas[4] || '').match(/\((https?:[^)\s]+)\)/); if (ml) logo = ml[1];
    if (!urls.length && !yt) continue;
    const grupo = sub || cat.nombre;
    const canal = { id: tipo + '|' + cat.nombre + '|' + grupo + '|' + nombre, tipo, nombre, logo, urls, yt, cat: cat.nombre, grupo };
    if (sub) {
      let s = cat.subs.find(x => x.nombre === sub);
      if (!s) { s = { nombre: sub, canales: [] }; cat.subs.push(s); }
      s.canales.push(canal);
    } else cat.canales.push(canal);
  }
  for (const c of cats) {
    // Primero los que se ven dentro de la app; los de YouTube al final
    const ord = arr => arr.sort((a, b) => (a.urls.length ? 0 : 1) - (b.urls.length ? 0 : 1));
    ord(c.canales); c.subs.forEach(s => ord(s.canales));
    const i = c.subs.findIndex(s => s.nombre === REGION_PREFERIDA);
    if (i > 0) c.subs.unshift(c.subs.splice(i, 1)[0]);
    c.total = c.canales.length + c.subs.reduce((n, s) => n + s.canales.length, 0);
  }
  return cats.filter(c => c.total > 0);
}

async function cargarLista(tipo) {
  const fich = tipo === 'tv' ? 'TELEVISION.md' : 'RADIO.md';
  const clave = 'md_' + tipo;
  const cache = guardado.leer(clave, null);
  let md = cache && cache.txt;
  const fresco = cache && (Date.now() - cache.t < 6 * 3600e3);
  if (!md) {
    try { md = await get(RAW + fich, 12000); guardado.poner(clave, { t: Date.now(), txt: md }); }
    catch (e) { md = await fetch('datos/' + fich).then(r => r.text()); }
  } else if (!fresco) {
    // Actualizamos en segundo plano para la próxima vez
    get(RAW + fich).then(t => guardado.poner(clave, { t: Date.now(), txt: t })).catch(() => {});
  }
  datos[tipo] = parsear(md, tipo);
  return datos[tipo];
}

/* ---------- Programación (la misma guía que la app de programación de TV) ---------- */
const EPG_URL = 'https://raw.githubusercontent.com/tartamoto-pro/Tele/datos/epg.json';
let epg = guardado.leer('epg', null);
async function cargarEpg() {
  if (epg && Date.now() / 1000 - epg.t < 2 * 3600) return;
  try { const j = JSON.parse(await get(EPG_URL)); if (j && j.c) { epg = j; guardado.poner('epg', j); refrescarAhora(); } } catch (e) {}
}
function progsDe(c) {
  if (!epg || c.tipo !== 'tv') return [];
  const ahora = Date.now() / 1000;
  return (epg.c[c.nombre] || []).filter(p => p[1] > ahora);
}
function ahoraDe(c) { const p = progsDe(c); return p.length && p[0][0] <= Date.now() / 1000 ? p : null; }
const hhmm = seg => new Date(seg * 1000).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
function htmlAhora(c) {
  const p = ahoraDe(c); if (!p) return '';
  const pct = Math.max(2, Math.min(100, Math.round((Date.now() / 1000 - p[0][0]) / (p[0][1] - p[0][0]) * 100)));
  return `<div class="ahora">${esc(p[0][2])}</div><div class="barra"><i style="width:${pct}%"></i></div>`;
}
function refrescarAhora() {
  document.querySelectorAll('.card').forEach(d => {
    if (!d.canal || d.canal.tipo !== 'tv') return;
    d.querySelectorAll('.ahora,.barra').forEach(x => x.remove());
    const h = htmlAhora(d.canal); if (h) d.querySelector('.nom').insertAdjacentHTML('afterend', h);
  });
  pintarInfo();
}
// Barra inferior con lo que echan en el canal seleccionado
function pintarInfo() {
  const e = document.activeElement, info = $('#info');
  if (e && e.id === 'actualizar') { info.innerHTML = '<b>Actualizar</b> <span class="sep">·</span> Busca una versión nueva de la app y recarga los canales'; info.classList.add('ver'); return; }
  const c = e && e.canal;
  if (!c) { info.innerHTML = ''; info.classList.remove('ver'); return; }
  let h = `<b>${esc(c.nombre)}</b>`;
  const p = progsDe(c);
  if (p.length && p[0][0] <= Date.now() / 1000) {
    h += ` <span class="sep">·</span> <span class="lbl">Ahora</span> ${esc(p[0][2])} <span class="hora">hasta las ${hhmm(p[0][1])}</span>`;
    if (p[1]) h += ` <span class="sep">·</span> <span class="lbl">${hhmm(p[1][0])}</span> ${esc(p[1][2])}`;
  } else if (c.tipo === 'radio') h += ' <span class="sep">·</span> Radio en directo';
  else if (!c.urls.length) h += ' <span class="sep">·</span> Emite por YouTube';
  info.innerHTML = h; info.classList.add('ver');
}
document.addEventListener('focusin', pintarInfo);

/* ---------- Ya emitido: RTVE Play a la carta ---------- */
const RTVE_DEF = [
  ['telediario-1', 'Telediario 1'], ['telediario-2', 'Telediario 2'], ['la-revuelta', 'La Revuelta'],
  ['la-promesa', 'La Promesa'], ['valle-salvaje', 'Valle Salvaje'], ['saber-vivir', 'Saber vivir'],
  ['aqui-la-tierra', 'Aquí la Tierra'], ['informe-semanal', 'Informe Semanal'], ['comando-actualidad', 'Comando Actualidad'],
  ['la-hora-de-la-1', 'La hora de La 1'], ['malas-lenguas', 'Malas lenguas'], ['el-cazador', 'El Cazador'],
  ['masterchef', 'MasterChef'], ['estudio-estadio', 'Estudio Estadio'], ['cuentame-como-paso', 'Cuéntame cómo pasó'],
  ['la-aventura-del-saber', 'La aventura del saber'],
];
let rtveProgs = fijo.leer('rtveProgs', null) || RTVE_DEF.map(([slug, nombre]) => ({ slug, nombre }));
const rtveIds = guardado.leer('rtveIds', {});
const cacheEps = {};
const slugDe = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

async function rtveId(slug) {
  if (rtveIds[slug]) return rtveIds[slug];
  const html = await get(`https://www.rtve.es/play/videos/${slug}/`, 20000);
  const m = html.match(/<meta[^>]*name=["']DC\.identifier["'][^>]*content=["'](\d+)/i) || html.match(/content=["'](\d+)["'][^>]*name=["']DC\.identifier/i);
  if (!m) throw new Error('sin id');
  rtveIds[slug] = m[1]; guardado.poner('rtveIds', rtveIds);
  return m[1];
}
function fechaRtve(t) {
  const m = String(t || '').match(/(\d{2})-(\d{2})-(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
  return m ? new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0)) : null;
}
async function rtveEpisodios(prog) {
  const k = prog.slug;
  if (cacheEps[k] && Date.now() - cacheEps[k].t < 20 * 60e3) return cacheEps[k].eps;
  const id = await rtveId(prog.slug);
  const base = `https://www.rtve.es/api/programas/${id}/videos?page=1&size=40`;
  let items = [];
  try { items = JSON.parse(await get(base + '&type=39816')).page.items || []; } catch (e) {}
  if (!items.length) items = JSON.parse(await get(base)).page.items || [];
  const eps = items.map(v => ({
    id: String(v.id), titulo: (v.longTitle || v.title || '').trim(), prog: prog.nombre,
    img: v.thumbnail || v.image || v.imageSEO || '', dur: v.duration ? Math.round(v.duration / 60000) : 0,
    fecha: fechaRtve(v.dateOfEmission) || fechaRtve(v.publicationDate),
  })).filter(e => e.id && e.titulo);
  cacheEps[k] = { t: Date.now(), eps };
  return eps;
}
// Descifra la imagen PNG en la que RTVE esconde las direcciones del vídeo (igual que su reproductor web)
function rtveUrlsDePng(b64) {
  const bin = atob(b64); let pos = 8; const out = [];
  const u32 = () => { const v = ((bin.charCodeAt(pos) << 24) | (bin.charCodeAt(pos + 1) << 16) | (bin.charCodeAt(pos + 2) << 8) | bin.charCodeAt(pos + 3)) >>> 0; pos += 4; return v; };
  const alfabeto = d => { const a = []; let e = 0, n = 0; for (const ch of d) { if (n === 0) { a.push(ch); n = e = (e + 1) % 4; } else n--; } return a; };
  const url = (alf, d) => { let u = '', f = 0, e = 3, b = 1, l = 0; for (const ch of d) { if (f === 0) { l = parseInt(ch, 10) * 10; f = 1; } else if (e === 0) { l += parseInt(ch, 10); u += alf[l]; e = (b + 3) % 4; f = 0; b++; } else e--; } return u; };
  while (pos + 8 <= bin.length) {
    const len = u32(); const tipo = bin.substr(pos, 4); pos += 4;
    if (tipo === 'IEND') break;
    let d = bin.substr(pos, len); pos += len;
    if (tipo === 'tEXt') {
      d = d.replace(/\0/g, '');
      const i = d.indexOf('#'); if (i < 0) { pos += 4; continue; }
      const alf = d.slice(0, i), resto = d.slice(i + 1), j = resto.lastIndexOf('%%');
      out.push({ q: j >= 0 ? resto.slice(0, j) : '', url: url(alfabeto(alf), j >= 0 ? resto.slice(j + 2) : resto) });
    }
    pos += 4;
  }
  return out;
}
function getB64(url) {
  return new Promise((res, rej) => { const id = 'b' + (++nPet); pend[id] = { res, rej }; Nativo.getB64(url, id); setTimeout(() => { if (pend[id]) { delete pend[id]; rej(new Error('Tiempo agotado')); } }, 30000); });
}
async function verRtve(ep) {
  if (!NATIVO || typeof Nativo.getB64 !== 'function') { aviso('Pulsa «Actualizar» para instalar la versión nueva de la app'); return; }
  aviso('Cargando «' + ep.titulo.slice(0, 40) + '»…');
  const urls = [];
  for (const m of ['rtveplayw', 'default']) {
    try { rtveUrlsDePng(await getB64(`https://www.rtve.es/ztnr/movil/thumbnail/${m}/videos/${ep.id}.png?q=v2`)).forEach(x => urls.push(x)); } catch (e) {}
  }
  const orden = ['HD_FULL', 'HD_READY', 'HQ', 'Alta', 'Media', ''];
  const lista = [...new Map(urls.filter(x => /^https?:/.test(x.url)).map(x => [x.url, x])).values()]
    .sort((a, b) => { const r = x => { const i = orden.indexOf(x.q); return i < 0 ? 6 : i; }; return r(a) - r(b) || (/\.mpd/.test(a.url) ? 1 : 0) - (/\.mpd/.test(b.url) ? 1 : 0); })
    .map(x => x.url);
  if (!lista.length) { aviso('Este vídeo no se puede ver ahora mismo'); return; }
  const d = { tipo: 'podcast', indice: 0, lista: [{ nombre: ep.titulo, sub: ep.prog + (ep.fecha ? ' · ' + fmtDia(ep.fecha) : ''), logo: ep.img, urls: lista }] };
  Nativo.reproducir(JSON.stringify(d));
}
function fmtDia(f) {
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const d0 = new Date(f); d0.setHours(0, 0, 0, 0);
  const dif = Math.round((hoy - d0) / 864e5);
  const h = f.getHours() || f.getMinutes() ? ' ' + f.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : '';
  if (dif === 0) return 'Hoy' + h;
  if (dif === 1) return 'Ayer' + h;
  return f.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' }) + h;
}
function tarjetaEp(ep) {
  const d = el('div', 'card vid f');
  d.innerHTML = `<div class="logo">${ep.img ? `<img src="${esc(ep.img)}" alt="" onerror="this.remove()">` : ''}</div><div class="nom">${esc(ep.titulo)}</div>` +
    `<div class="sub">${esc([ep.prog, ep.fecha ? fmtDia(ep.fecha) : '', ep.dur ? ep.dur + ' min' : ''].filter(Boolean).join(' · '))}</div>`;
  d.onclick = () => verRtve(ep);
  return d;
}
async function pintarRtve() {
  const cats = $('#cats'), rej = $('#rejilla');
  $('#subs').innerHTML = ''; rej.className = 'vids';
  const g = est.cat.rtve || 'ultimos'; est.cat.rtve = g;
  cats.innerHTML = '';
  const elegir = id => () => { est.cat.rtve = id; const f = document.activeElement; pintarRtve().then(() => restaurarFoco(f, '#cats')); };
  cats.appendChild(chip('🕒 Últimos 7 días', null, g === 'ultimos', elegir('ultimos')));
  rtveProgs.forEach(p => { const c = chip(p.nombre, null, g === p.slug, elegir(p.slug)); c.largo = () => quitarPrograma(p); cats.appendChild(c); });
  const add = chip('➕ Añadir programa', null, false, añadirPrograma, false); cats.appendChild(add);
  rej.innerHTML = ''; rej.appendChild(vacio('Cargando lo último de RTVE Play', true));
  let eps = [];
  try {
    if (g === 'ultimos') {
      const r = await Promise.allSettled(rtveProgs.map(p => rtveEpisodios(p)));
      const limite = Date.now() - 7 * 864e5;
      eps = r.flatMap(x => x.status === 'fulfilled' ? x.value : []).filter(e => e.fecha && e.fecha.getTime() > limite);
      // Los programas que no existen en RTVE Play se quitan de la lista
      const malos = rtveProgs.filter((p, i) => r[i].status === 'rejected' && !rtveIds[p.slug]);
      if (malos.length && malos.length < rtveProgs.length) { rtveProgs = rtveProgs.filter(p => !malos.includes(p)); fijo.poner('rtveProgs', rtveProgs); }
    } else {
      const p = rtveProgs.find(x => x.slug === g); if (p) eps = await rtveEpisodios(p);
    }
  } catch (e) {
    if (est.tab !== 'rtve' || est.cat.rtve !== g) return;
    rej.innerHTML = ''; rej.appendChild(vacio('No se ha podido cargar. Revisa la conexión.')); return;
  }
  if (est.tab !== 'rtve' || est.cat.rtve !== g) return;
  eps.sort((a, b) => (b.fecha || 0) - (a.fecha || 0));
  rej.innerHTML = '';
  if (!eps.length) { rej.appendChild(vacio('No hay nada en los últimos días.')); return; }
  eps.slice(0, 120).forEach(e => rej.appendChild(tarjetaEp(e)));
  if (g === 'ultimos' && est.cat.rtve === 'ultimos') pintarCatsRtve();
}
function pintarCatsRtve() {
  // Repinta los chips por si se han quitado programas que no existen
  const act = document.activeElement && document.activeElement.closest('#cats') ? document.activeElement.textContent : null;
  const cats = $('#cats'); const g = est.cat.rtve;
  if (cats.querySelectorAll('.chip').length === rtveProgs.length + 2) return;
  cats.innerHTML = '';
  const elegir = id => () => { est.cat.rtve = id; const f = document.activeElement; pintarRtve().then(() => restaurarFoco(f, '#cats')); };
  cats.appendChild(chip('🕒 Últimos 7 días', null, g === 'ultimos', elegir('ultimos')));
  rtveProgs.forEach(p => { const c = chip(p.nombre, null, g === p.slug, elegir(p.slug)); c.largo = () => quitarPrograma(p); cats.appendChild(c); });
  cats.appendChild(chip('➕ Añadir programa', null, false, añadirPrograma, false));
  if (act) { const e = Array.from(cats.querySelectorAll('.f')).find(x => x.textContent === act); if (e) enfocar(e); }
}
async function añadirPrograma() {
  const t = (await pedirTexto('Nombre del programa (como sale en RTVE Play)')).trim();
  if (!t) return;
  const slug = slugDe(t);
  if (rtveProgs.some(p => p.slug === slug)) { aviso('Ya está en la lista'); return; }
  aviso('Buscando «' + t + '» en RTVE Play…');
  try { await rtveId(slug); } catch (e) { aviso('No lo encuentro en RTVE Play. Prueba con el nombre exacto.'); return; }
  rtveProgs.push({ slug, nombre: t }); fijo.poner('rtveProgs', rtveProgs);
  est.cat.rtve = slug; await pintarRtve();
  enfocar(Array.from($('#cats').querySelectorAll('.f')).find(x => x.textContent === t));
}
function quitarPrograma(p) {
  rtveProgs = rtveProgs.filter(x => x !== p); fijo.poner('rtveProgs', rtveProgs);
  aviso('Quitado: ' + p.nombre);
  if (est.cat.rtve === p.slug) est.cat.rtve = 'ultimos';
  pintarRtve().then(() => enfocar($('#cats .activo')));
}

/* ---------- Podcasts (directorio de Apple Podcasts) ---------- */
const normPod = r => ({ id: String(r.collectionId), nombre: r.collectionName || r.trackName, autor: r.artistName || '', img: r.artworkUrl600 || r.artworkUrl100 || '', feed: r.feedUrl });
const cachePods = {};
async function topPodcasts(genero) {
  if (cachePods[genero]) return cachePods[genero];
  const url = `https://itunes.apple.com/es/rss/toppodcasts/limit=60${genero && genero !== 26 ? '/genre=' + genero : ''}/json`;
  let ents = JSON.parse(await get(url)).feed.entry || [];
  if (!Array.isArray(ents)) ents = [ents];
  const ids = ents.map(e => e.id && e.id.attributes && e.id.attributes['im:id']).filter(Boolean);
  if (!ids.length) return [];
  const res = JSON.parse(await get('https://itunes.apple.com/lookup?country=ES&id=' + ids.join(','))).results || [];
  const porId = {}; res.forEach(r => { porId[String(r.collectionId)] = r; });
  return (cachePods[genero] = ids.map(i => porId[i]).filter(r => r && r.feedUrl).map(normPod));
}
async function topNuevo() {
  const j = JSON.parse(await get('https://rss.marketingtools.apple.com/api/v2/es/podcasts/top/50/podcasts.json'));
  const ids = ((j.feed && j.feed.results) || []).map(r => r.id);
  if (!ids.length) return [];
  const res = JSON.parse(await get('https://itunes.apple.com/lookup?country=ES&id=' + ids.join(','))).results || [];
  const porId = {}; res.forEach(r => { porId[String(r.collectionId)] = r; });
  return ids.map(i => porId[i]).filter(r => r && r.feedUrl).map(normPod);
}
async function buscarPodcasts(t) {
  const j = JSON.parse(await get('https://itunes.apple.com/search?media=podcast&entity=podcast&country=ES&limit=60&term=' + encodeURIComponent(t)));
  return (j.results || []).filter(r => r.feedUrl).map(normPod);
}
async function episodios(feed) {
  const xml = await get(feed, 45000);
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  const txt = (n, tag) => { const e = n.getElementsByTagName(tag)[0]; return e ? e.textContent.trim() : ''; };
  const out = [];
  for (const it of Array.from(doc.getElementsByTagName('item')).slice(0, 150)) {
    const enc = it.getElementsByTagName('enclosure')[0];
    const url = enc && enc.getAttribute('url'); if (!url) continue;
    out.push({ titulo: txt(it, 'title'), url, fecha: new Date(txt(it, 'pubDate')), dur: txt(it, 'itunes:duration') });
  }
  return out;
}

/* ---------- Utilidades de interfaz ---------- */
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const iniciales = n => n.replace(/[^\p{L}\p{N} ]/gu, '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
let tAviso;
function aviso(t) { const a = $('#aviso'); a.textContent = t; a.classList.add('ver'); clearTimeout(tAviso); tAviso = setTimeout(() => a.classList.remove('ver'), 2200); }
function el(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; e.tabIndex = -1; return e; }
function enfocar(e) { if (!e) return; e.focus({ preventScroll: true }); e.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
const esFav = c => favs.some(f => f.id === c.id);

function fmtDur(d) {
  if (!d) return '';
  let s = 0;
  if (/^\d+$/.test(d)) s = +d; else d.split(':').forEach(p => { s = s * 60 + (+p || 0); });
  const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
  return h ? `${h} h ${m} min` : `${m} min`;
}
const fmtFecha = f => isNaN(f) ? '' : f.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: (new Date().getFullYear() !== f.getFullYear()) ? 'numeric' : undefined });

/* ---------- Pintado ---------- */
function pintarTabs() {
  const nav = $('#tabs'); nav.innerHTML = '';
  for (const t of TABS) {
    const b = el('div', 'tab f' + (t.id === est.tab ? ' activo' : ''), t.txt);
    b.dataset.tab = t.id;
    b.onclick = () => cambiarTab(t.id);
    nav.appendChild(b);
  }
  const u = el('div', 'tab f extra', '⟳'); u.id = 'actualizar'; u.onclick = actualizar;
  nav.appendChild(u);
}

function chip(txt, n, activo, accion, alEnfocar = true) {
  const c = el('div', 'chip f' + (activo ? ' activo' : ''), esc(txt) + (n != null ? `<span class="n">${n}</span>` : ''));
  c.onclick = accion;
  c.addEventListener('focus', () => { clearTimeout(chip.t); if (alEnfocar && !c.classList.contains('activo')) chip.t = setTimeout(accion, 350); });
  return c;
}

function tarjetaCanal(c) {
  const d = el('div', 'card f');
  const logo = c.logo ? `<img src="${esc(c.logo)}" alt="" onerror="this.outerHTML='<span class=ini>${esc(iniciales(c.nombre))}</span>'">` : `<span class="ini">${esc(iniciales(c.nombre))}</span>`;
  d.innerHTML = `<div class="logo">${logo}</div><div class="nom">${esc(c.nombre)}</div>` +
    (est.tab === 'fav' ? `<div class="sub">${esc(c.tipo === 'radio' ? '📻 ' : '📺 ')}${esc(c.grupo)}</div>` : '') +
    htmlAhora(c) + (esFav(c) ? '<div class="fav">⭐</div>' : '') + (!c.urls.length ? '<div class="yt">YouTube</div>' : '');
  d.onclick = () => reproducirCanal(c);
  d.largo = () => alternarFav(c, d);
  d.canal = c;
  return d;
}

function tarjetaPod(p) {
  const d = el('div', 'card pod f');
  d.innerHTML = `<div class="logo">${p.img ? `<img src="${esc(p.img)}" alt="">` : ''}</div><div class="nom">${esc(p.nombre)}</div><div class="sub">${esc(p.autor)}</div>` +
    (misPods.some(x => x.id === p.id) ? '<div class="fav">⭐</div>' : '');
  d.onclick = () => abrirPodcast(p);
  d.largo = () => alternarPod(p, d);
  return d;
}

function vacio(html, cargando) { const v = el('div', 'vacio' + (cargando ? ' cargando' : ''), html); v.tabIndex = undefined; v.removeAttribute('tabindex'); return v; }

function cambiarTab(id) {
  if (est.tab === id && $('#rejilla').children.length) return;
  est.tab = id;
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('activo', t.dataset.tab === id));
  $('#ayuda').textContent = id === 'rtve'
    ? 'Programas de RTVE ya emitidos · OK: ver · Mantén OK pulsado sobre un programa: quitarlo · Atrás: volver'
    : id === 'pod'
    ? 'OK: ver episodios · Mantén OK pulsado (o botón ☰): seguir el podcast · Atrás: volver'
    : 'OK: ver · Mantén OK pulsado (o botón ☰): favoritos · En el canal: ▲ ▼ cambiar · ◀ ▶ retroceder · Atrás: volver';
  fijo.poner('tab', id);
  if (id === 'fav') pintarFavoritos();
  else if (id === 'pod') pintarPodcasts();
  else if (id === 'rtve') pintarRtve();
  else pintarCanales(id);
}

async function pintarCanales(tipo) {
  const cats = $('#cats'), subs = $('#subs'), rej = $('#rejilla');
  rej.className = '';
  if (!datos[tipo]) {
    cats.innerHTML = ''; subs.innerHTML = ''; rej.innerHTML = '';
    rej.appendChild(vacio('Cargando ' + (tipo === 'tv' ? 'canales' : 'emisoras'), true));
    try { await cargarLista(tipo); } catch (e) { rej.innerHTML = ''; rej.appendChild(vacio('No se ha podido cargar la lista. Revisa la conexión.')); return; }
    if (est.tab !== tipo) return;
  }
  const lista = datos[tipo];
  let cat = lista.find(c => c.nombre === est.cat[tipo]) || lista[0];
  est.cat[tipo] = cat.nombre;
  cats.innerHTML = '';
  for (const c of lista) cats.appendChild(chip((ICONOS[c.nombre] ? ICONOS[c.nombre] + ' ' : '') + c.nombre, c.total, c === cat, () => {
    est.cat[tipo] = c.nombre; const f = document.activeElement; pintarCanales(tipo).then(() => restaurarFoco(f, '#cats'));
  }));
  subs.innerHTML = '';
  let canales = cat.canales;
  if (cat.subs.length) {
    const opciones = cat.canales.length ? [{ nombre: 'Todos', canales: cat.canales }, ...cat.subs] : cat.subs;
    let s = opciones.find(x => x.nombre === est.sub[cat.nombre]) || opciones[0];
    est.sub[cat.nombre] = s.nombre;
    for (const o of opciones) subs.appendChild(chip(o.nombre, o.canales.length, o === s, () => {
      est.sub[cat.nombre] = o.nombre; const f = document.activeElement; pintarCanales(tipo).then(() => restaurarFoco(f, '#subs'));
    }));
    canales = s.canales;
  }
  rej.innerHTML = '';
  listaActual = canales;
  canales.forEach(c => rej.appendChild(tarjetaCanal(c)));
  rej.scrollTop = 0;
}

// Tras repintar, deja el foco en el mismo chip (por texto) para no perder la posición
function restaurarFoco(anterior, fila) {
  if (!anterior) return;
  const t = anterior.textContent;
  const igual = Array.from(document.querySelectorAll(fila + ' .f')).find(e => e.textContent === t);
  if (igual) enfocar(igual);
}

function pintarFavoritos() {
  $('#cats').innerHTML = ''; $('#subs').innerHTML = '';
  const rej = $('#rejilla'); rej.className = ''; rej.innerHTML = '';
  const tv = favs.filter(f => f.tipo === 'tv'), ra = favs.filter(f => f.tipo === 'radio');
  listaActual = [...tv, ...ra];
  if (!favs.length && !misPods.length) {
    rej.appendChild(vacio('Aún no tienes favoritos.<br>Ve a <b>Televisión</b> o <b>Radio</b>, ponte encima de un canal y <b>mantén pulsado OK</b> (o pulsa el botón ☰ del mando).'));
    return;
  }
  listaActual.forEach(c => rej.appendChild(tarjetaCanal(c)));
  misPods.forEach(p => rej.appendChild(tarjetaPod(p)));
}

async function pintarPodcasts() {
  const cats = $('#cats'), rej = $('#rejilla');
  $('#subs').innerHTML = '';
  rej.className = 'pods';
  const g = est.cat.pod || (misPods.length ? 'mis' : 'top');
  est.cat.pod = g;
  cats.innerHTML = '';
  const elegir = id => () => { est.cat.pod = id; const f = document.activeElement; pintarPodcasts().then(() => restaurarFoco(f, '#cats')); };
  cats.appendChild(chip('⭐ Mis podcasts', misPods.length, g === 'mis', elegir('mis')));
  const cb = chip('🔎 Buscar', null, g === 'buscar', async () => {
    const t = (await pedirTexto('¿Qué podcast buscas?')).trim();
    if (!t) return;
    est.cat.pod = 'buscar'; est.busqueda = t;
    await pintarPodcasts(); restaurarFoco(cb, '#cats');
  }, false);
  cats.appendChild(cb);
  GENEROS.forEach(([id, n]) => cats.appendChild(chip(n, null, g === id, elegir(id))));

  rej.innerHTML = '';
  if (g === 'mis') {
    if (!misPods.length) { rej.appendChild(vacio('Todavía no sigues ningún podcast.<br>Busca uno o mira <b>Lo más escuchado</b> y mantén pulsado OK para seguirlo.')); return; }
    podsActuales = misPods; misPods.forEach(p => rej.appendChild(tarjetaPod(p))); return;
  }
  rej.appendChild(vacio(g === 'buscar' ? 'Buscando «' + esc(est.busqueda || '') + '»' : 'Cargando podcasts', true));
  let res;
  try {
    if (g === 'buscar') res = await buscarPodcasts(est.busqueda || '');
    else {
      const gen = GENEROS.find(x => x[0] === g);
      try { res = await topPodcasts(gen[2]); } catch (e) { res = null; }
      if (!res || !res.length) res = gen[2] === 26 ? await topNuevo() : await buscarPodcasts(gen[1]);
    }
  } catch (e) {
    if (est.cat.pod !== g || est.tab !== 'pod') return;
    rej.innerHTML = ''; rej.appendChild(vacio('No se han podido cargar los podcasts. Revisa la conexión.')); return;
  }
  if (est.cat.pod !== g || est.tab !== 'pod') return;
  rej.innerHTML = '';
  podsActuales = res;
  if (!res.length) { rej.appendChild(vacio('No se ha encontrado nada.')); return; }
  res.forEach(p => rej.appendChild(tarjetaPod(p)));
}

/* ---------- Acciones ---------- */
function reproducirCanal(c) {
  if (!c.urls.length) {
    if (c.yt && NATIVO && typeof Nativo.youtube === 'function') Nativo.youtube(c.nombre, c.yt);
    else if (c.yt && NATIVO) { aviso('Abriendo en YouTube…'); Nativo.abrir(c.yt); }
    else if (c.yt) window.open(c.yt);
    return;
  }
  const lista = listaActual.filter(x => x.urls.length && x.tipo === c.tipo);
  const i = Math.max(0, lista.findIndex(x => x.id === c.id));
  const datosPlay = { tipo: c.tipo, indice: i, lista: lista.map(x => ({ nombre: x.nombre, sub: x.grupo, logo: x.logo, urls: x.urls, progs: progsDe(x).slice(0, 12) })) };
  if (NATIVO) Nativo.reproducir(JSON.stringify(datosPlay));
  else { console.log('reproducir', datosPlay); aviso('▶ ' + c.nombre + ' (solo funciona en la tele)'); }
}

function alternarFav(c, tarjeta) {
  if (esFav(c)) { favs = favs.filter(f => f.id !== c.id); aviso('Quitado de favoritos'); }
  else { favs.push(c); aviso('⭐ Añadido a favoritos'); }
  fijo.poner('favs', favs);
  if (est.tab === 'fav') { const i = Array.from(tarjeta.parentNode.children).indexOf(tarjeta); pintarFavoritos(); const r = $('#rejilla').children; enfocar(r[Math.min(i, r.length - 1)]); return; }
  const marca = tarjeta.querySelector('.fav');
  if (esFav(c)) { if (!marca) tarjeta.insertAdjacentHTML('beforeend', '<div class="fav">⭐</div>'); } else if (marca) marca.remove();
}

function alternarPod(p, tarjeta) {
  const ya = misPods.some(x => x.id === p.id);
  if (ya) { misPods = misPods.filter(x => x.id !== p.id); aviso('Has dejado de seguirlo'); }
  else { misPods.unshift(p); aviso('⭐ Ahora lo sigues'); }
  fijo.poner('pods', misPods);
  if (tarjeta) {
    const marca = tarjeta.querySelector('.fav');
    if (!ya) { if (!marca) tarjeta.insertAdjacentHTML('beforeend', '<div class="fav">⭐</div>'); } else if (marca) marca.remove();
  }
}

let focoAntesCapa = null;
async function abrirPodcast(p) {
  podAbierto = p; focoAntesCapa = document.activeElement;
  const capa = $('#capa'); capa.hidden = false;
  const im = $('#capa-img'); im.style.visibility = p.img ? 'visible' : 'hidden'; im.onerror = () => { im.style.visibility = 'hidden'; }; im.src = p.img || '';
  $('#capa-titulo').textContent = p.nombre;
  $('#capa-autor').textContent = p.autor;
  const bots = $('#capa-botones'); bots.innerHTML = '';
  const bSeg = el('div', 'chip f');
  const ponTxt = () => { bSeg.textContent = misPods.some(x => x.id === p.id) ? '✓ Siguiendo' : '⭐ Seguir'; };
  ponTxt(); bSeg.onclick = () => { alternarPod(p, focoAntesCapa && focoAntesCapa.classList.contains('pod') ? focoAntesCapa : null); ponTxt(); };
  bots.appendChild(bSeg);
  const lista = $('#capa-lista'); lista.innerHTML = '';
  const v = vacio('Cargando episodios', true); lista.appendChild(v);
  enfocar(bSeg);
  let eps;
  try { eps = await episodios(p.feed); } catch (e) { if (podAbierto === p) { lista.innerHTML = ''; lista.appendChild(vacio('No se han podido cargar los episodios.')); } return; }
  if (podAbierto !== p) return;
  lista.innerHTML = '';
  if (!eps.length) { lista.appendChild(vacio('Este podcast no tiene episodios de audio.')); return; }
  eps.forEach((e, i) => {
    const r = el('div', 'epi f', `<div class="t">${esc(e.titulo)}</div><div class="m">${esc(fmtFecha(e.fecha))}${e.dur ? ' · ' + esc(fmtDur(e.dur)) : ''}</div>`);
    r.onclick = () => {
      const d = { tipo: 'podcast', indice: 0, lista: [{ nombre: e.titulo, sub: p.nombre, logo: p.img, urls: [e.url] }] };
      if (NATIVO) Nativo.reproducir(JSON.stringify(d)); else aviso('▶ ' + e.titulo + ' (solo funciona en la tele)');
    };
    lista.appendChild(r);
  });
  if (document.activeElement === bSeg) enfocar(lista.firstElementChild);
}
function cerrarCapa() { $('#capa').hidden = true; podAbierto = null; if (est.tab === 'pod' && est.cat.pod === 'mis') pintarPodcasts(); enfocar(focoAntesCapa && document.contains(focoAntesCapa) ? focoAntesCapa : $('#rejilla .f')); }

/* ---------- Navegación con el mando ---------- */
const grupoDe = e => e && e.closest('[data-grupo]') && e.closest('[data-grupo]').dataset.grupo;
function candidatos() {
  const raiz = $('#capa').hidden ? document : $('#capa');
  return Array.from(raiz.querySelectorAll('.f')).filter(e => e.offsetParent !== null && !( $('#capa').hidden === true && e.closest('#capa')));
}
function mover(dir) {
  const act = document.activeElement;
  const todos = candidatos();
  if (!act || !act.classList.contains('f') || !todos.includes(act)) { enfocar(todos.find(e => grupoDe(e) === 'rejilla' || grupoDe(e) === 'capa-lista') || todos[0]); return; }
  const a = act.getBoundingClientRect();
  const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
  let mejor = null, md = Infinity;
  for (const e of todos) {
    if (e === act) continue;
    const r = e.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    let d;
    if (dir === 'der' || dir === 'izq') {
      const solapa = r.top < a.bottom - 2 && r.bottom > a.top + 2;
      if (!solapa) continue;
      const dx = dir === 'der' ? x - ax : ax - x;
      if (dx <= 2) continue;
      d = dx + Math.abs(y - ay) * 2;
    } else {
      const dy = dir === 'aba' ? y - ay : ay - y;
      if (dy <= Math.min(a.height, r.height) / 2) continue;
      d = dy * 3 + Math.abs(x - ax);
    }
    if (d < md) { md = d; mejor = e; }
  }
  if (!mejor) return;
  // Al entrar en otra fila (pestañas / categorías), ir al elemento activo de esa fila
  const g = grupoDe(mejor);
  if (g !== grupoDe(act) && (g === 'tabs' || g === 'cats' || g === 'subs')) {
    const activo = document.querySelector(`[data-grupo="${g}"] .activo`);
    if (activo) mejor = activo;
  }
  enfocar(mejor);
}

let ultimoAtras = 0;
window.atras = function () {
  if (!$('#capa').hidden) { cerrarCapa(); return true; }
  const g = grupoDe(document.activeElement);
  const activoDe = s => document.querySelector(`[data-grupo="${s}"] .activo`) || document.querySelector(`[data-grupo="${s}"] .f`);
  if (g === 'rejilla' || g === 'subs') { const c = activoDe('cats'); if (c) { enfocar(c); return true; } }
  if (g !== 'tabs') { enfocar(activoDe('tabs')); return true; }
  if (Date.now() - ultimoAtras < 2500) { if (NATIVO) Nativo.salir(); return true; }
  ultimoAtras = Date.now(); aviso('Pulsa Atrás otra vez para salir');
  return true;
};
window.teclaMenu = function () { const e = document.activeElement; if (e && e.largo) e.largo(); };

let okDesde = 0, okLargo = false, okPulsado = false;
document.addEventListener('keydown', ev => {
  const k = ev.key;
  const dirs = { ArrowUp: 'arr', ArrowDown: 'aba', ArrowLeft: 'izq', ArrowRight: 'der' };
  if (dirs[k]) { ev.preventDefault(); mover(dirs[k]); return; }
  if (k === 'Enter' || k === ' ' || ev.keyCode === 23) {
    ev.preventDefault();
    if (!okPulsado) { okPulsado = true; okDesde = Date.now(); okLargo = false; return; }
    if (!okLargo && Date.now() - okDesde > 650) { okLargo = true; window.teclaMenu(); }
    return;
  }
  if (k === 'Escape' || k === 'Backspace' || k === 'BrowserBack' || k === 'GoBack') { ev.preventDefault(); window.atras(); return; }
  if (k === 'ContextMenu' || k === 'm') { ev.preventDefault(); window.teclaMenu(); }
});
document.addEventListener('keyup', ev => {
  if (ev.key === 'Enter' || ev.key === ' ' || ev.keyCode === 23) {
    ev.preventDefault();
    const fueLargo = okLargo; okPulsado = false; okLargo = false;
    if (fueLargo) return;
    const e = document.activeElement;
    if (e && e.classList.contains('f')) { clearTimeout(chip.t); e.click(); }
  }
});
// Si se usa ratón o pantalla táctil
document.addEventListener('mouseover', ev => { const f = ev.target.closest && ev.target.closest('.f'); if (f && f !== document.activeElement) f.focus({ preventScroll: true }); });

/* ---------- Actualizar ---------- */
const REL = 'https://api.github.com/repos/tartamoto-pro/Tele/releases/tags/ultima';
let nuevaApk = null;
async function buscarActualizacion() {
  if (!NATIVO || !Nativo.version) return null;
  try {
    const r = JSON.parse(await get(REL, 15000));
    const m = ((r.body || '') + ' ' + (r.name || '')).match(/nº\s*(\d+)/);
    const a = (r.assets || []).find(x => /\.apk$/i.test(x.name));
    if (m && a && +m[1] > +Nativo.version()) return { num: +m[1], url: a.browser_download_url };
  } catch (e) {}
  return null;
}
function marcarActualizar() { const b = $('#actualizar'); if (b) b.classList.toggle('nueva', !!nuevaApk); if (b) b.innerHTML = nuevaApk ? '⬇️ Nueva versión' : '⟳'; }
window.progresoAct = p => {
  const b = $('#actualizar'); if (!b) return;
  if (p < 0) { marcarActualizar(); return; }
  b.textContent = p >= 100 ? 'Instalando…' : `Descargando ${p}%`;
};
async function actualizar() {
  const b = $('#actualizar');
  if (!NATIVO) { location.reload(); return; }
  b.textContent = 'Buscando…';
  nuevaApk = await buscarActualizacion();
  if (nuevaApk) {
    aviso('Descargando la versión nueva de la app…');
    b.textContent = 'Descargando…';
    Nativo.instalar(nuevaApk.url);
    return;
  }
  aviso('Ya tienes la última versión. Recargando…');
  guardado.poner('epg', null);
  ['md_tv', 'md_radio'].forEach(k => { try { localStorage.removeItem(k); } catch (e) {} });
  setTimeout(() => Nativo.recargar(), 900);
}

/* ---------- Arranque ---------- */
function reloj() { const d = new Date(); $('#reloj').textContent = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }); }
reloj(); setInterval(() => { reloj(); }, 10000);
setInterval(() => { refrescarAhora(); cargarEpg(); }, 60000);
cargarEpg();
setTimeout(async () => { nuevaApk = await buscarActualizacion(); marcarActualizar(); }, 5000);
pintarTabs();
(async () => {
  const inicio = favs.length ? 'fav' : (fijo.leer('tab', 'tv') === 'fav' ? 'tv' : fijo.leer('tab', 'tv'));
  est.tab = null; cambiarTab(inicio);
  // Dar tiempo a pintar y poner el foco en el primer canal
  const esperar = ms => new Promise(r => setTimeout(r, ms));
  for (let i = 0; i < 40 && !document.querySelector('#rejilla .f'); i++) await esperar(150);
  enfocar(document.querySelector('#rejilla .f') || document.querySelector('.tab.activo'));
  // Precargar la otra lista
  setTimeout(() => { if (!datos.tv) cargarLista('tv').catch(() => {}); if (!datos.radio) cargarLista('radio').catch(() => {}); }, 3000);
})();
