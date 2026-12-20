// PhoneBox Extras: one program that runs modules, sends what they read to the panel and answers a local API.
// phonebox-extras.exe                    start (the panel does this by itself)
// phonebox-extras.exe <module> <number>  a command from a panel shortcut
// phonebox-extras.exe instalar | remover | parar
// A module is a function of ctx that returns { name, title, icon, color, every, read, command, value, page, ... }: see LEIAME.md.
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { getRawAsset } from 'node:sea';
import audioFlow from './audio-flow.mjs';
import audioHtml from './audio-flow.html';
import temperatura from './temperatura.mjs';
import temperaturaHtml from './temperatura.html';
import { change } from './settings.mjs';

const HERE = dirname(process.execPath), DATA = join(HERE, 'dados'), OWN = join(HERE, 'modulos'), LOG = join(DATA, 'log.txt');
const PIPE = '\\\\.\\pipe\\phonebox-extras-' + createHash('sha1').update(HERE.toLowerCase()).digest('hex').slice(0, 12);
const PORT = Number(process.env.PHONEBOX_EXTRAS_PORT) || 8772;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const log = (text) => {
  const line = `${new Date().toISOString()} ${text}\n`;
  if (existsSync(LOG) && statSync(LOG).size > 1e6) writeFileSync(LOG, line); else appendFileSync(LOG, line);
};

const settings = () => JSON.parse(readFileSync(join(process.env.APPDATA, 'PhoneBox', 'config.json'), 'utf8').replace(/^\uFEFF/, ''));
let lastAnswer = Date.now(); // of PhoneBox
/** Asks PhoneBox's own API; with data, sends it as JSON. */
async function phonebox(path, method = 'GET', data) {
  const r = await fetch(`http://127.0.0.1:${settings().port || 8765}${path}`, { method, signal: AbortSignal.timeout(5000),
    ...(data !== undefined && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }) });
  lastAnswer = Date.now();
  return r;
}
async function publish(m, data) {
  m.data = data;
  const body = JSON.stringify(data);
  if (body === m.sent && Date.now() - m.sentAt < 20000) return;
  try {
    const r = await phonebox(`/api/push/${m.name}?ttl=60`, 'POST', data);
    if (!r.ok) throw new Error('PhoneBox: HTTP ' + r.status);
    m.sent = body; m.sentAt = Date.now(); m.error = '';
  } catch (e) { m.sent = null; fault(m, e); }
}

/** Remembers a module's last error, and logs it once instead of at every look. */
function fault(m, e) {
  const text = String(e?.message || e);
  if (text !== m.error) log(`${m.name}: ${text}`);
  m.error = text;
}

function load() {
  mkdirSync(DATA, { recursive: true }); mkdirSync(OWN, { recursive: true });
  const modules = new Map(), require = createRequire(process.execPath);
  const add = (from, make, html) => {
    try {
      const ctx = { data: DATA, folder: OWN, helper: join(DATA, 'phonebox-native.exe'), html, settings, phonebox, log: (text) => log(`${from}: ${text}`), push: (data) => publish(m, data) };
      const m = make(ctx);
      if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(m?.name)) throw new Error('o nome do módulo só pode ter letras minúsculas, números e hífen');
      if (modules.has(m.name) || m.name.startsWith('extras')) throw new Error(`já existe um módulo "${m.name}"`);
      modules.set(m.name, m);
    } catch (e) { log(`${from}: não carregou: ${e.stack || e}`); modules.set(from, { name: from, error: 'não carregou: ' + (e.message || e) }); }
  };
  add('audio-flow', audioFlow, audioHtml);
  add('temperatura', temperatura, temperaturaHtml);
  for (const f of readdirSync(OWN)) {
    if (!/^[^_].*\.(mjs|cjs)$/.test(f)) continue; // _name.mjs is switched off
    add(f, (ctx) => { const x = require(join(OWN, f)); return (x.default || x)(ctx); });
  }
  return modules;
}

const about = (x) => ({ modulo: x.name, titulo: x.title, comandos: !!x.command, erro: x.error || undefined });

/**
 * Commands that come through PhoneBox's API: POST /api/push/extras-comando {"modulo": "audio-flow", ...}. The result goes to
 * extras-resposta, with the "id" of the command when it has one.
 * shortcut: one command waits at a time, so two within half a second leave only the second; use the program's own API for more.
 */
async function takeCommand(modules) {
  const r = await phonebox('/api/push/extras-comando');
  if (!r.ok) return; // 404: none
  const { data, at } = await r.json();
  await phonebox('/api/push/extras-comando', 'DELETE');
  if (Date.now() - at > 10000) return; // PhoneBox keeps values over a restart: an old one must not run again
  const { modulo, id, ...rest } = Object(data), m = modules.get(modulo);
  Promise.resolve().then(() => {
    if (!m?.command) throw new Error(m ? 'Esse módulo não aceita comandos' : 'Esse módulo não existe. Existem: ' + [...modules.keys()].join(', '));
    return m.command(typeof rest.valor === 'number' ? rest.valor : rest);
  }).then((text) => ({ ok: true, mensagem: text || undefined }), (e) => ({ ok: false, erro: String(e?.message || e) }))
    .then((result) => phonebox('/api/push/extras-resposta?ttl=60', 'POST', { id, modulo, ...result }))
    .catch((e) => log('extras-resposta: ' + e.message));
}

const answer = (s, code, x) => { s.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); s.end(JSON.stringify(x)); };

/** The API, on 127.0.0.1 and on the pipe by which a second start hands its command to the one that runs. */
const handler = (modules, pipe) => async (q, s) => {
  // a web page in the browser can reach this port too: those requests carry an Origin, or a Host that is not this computer
  if (!pipe && (q.headers.origin || !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(q.headers.host || ''))) return answer(s, 403, { erro: 'Só para programas deste computador' });
  const url = new URL(q.url, 'http://x'), name = /^\/api\/([^/]+)$/.exec(url.pathname)?.[1], m = modules.get(name);
  if (pipe && url.pathname === '/parar') { s.on('close', () => process.exit(0)); return answer(s, 200, {}); }
  if (q.method === 'GET' && url.pathname === '/api') return answer(s, 200, [...modules.values()].map((x) => ({ ...about(x), dados: x.data })));
  if (!m) return answer(s, 404, { erro: 'Esse módulo não existe', modulos: [...modules.keys()] });
  if (q.method === 'GET') return answer(s, 200, { ...about(m), dados: m.data });
  if (q.method !== 'POST' || !m.command) return answer(s, 405, { erro: 'Esse módulo não aceita comandos' });
  try {
    let body = '';
    for await (const part of q.setEncoding('utf8')) if ((body += part).length > 65536) return answer(s, 413, { erro: 'Comando grande demais' });
    const value = JSON.parse(body);
    if (typeof value !== 'number' && (typeof value !== 'object' || !value)) throw new Error('Mande um número ou um objeto JSON');
    const done = Promise.resolve(m.command(value));
    if (url.searchParams.has('rapido')) { done.catch((e) => fault(m, e)); return answer(s, 202, {}); } // the panel does not wait
    const message = await done;
    answer(s, 200, { mensagem: message || undefined, dados: m.data });
  } catch (e) { answer(s, 400, { erro: String(e?.message || e) }); }
};

/** Sends to the program that is already running; false when there is none. */
const tell = (path, body) => new Promise((ok) => {
  const q = http.request({ socketPath: PIPE, path, method: 'POST', headers: { Host: 'localhost' } }, (r) => { r.resume(); r.on('close', () => ok(true)); });
  q.on('error', () => ok(false));
  q.end(body);
});

async function stop() {
  if (!await tell('/parar')) return;
  for (let i = 0; i < 100 && await tell('/nada'); i++) await sleep(50);
}

async function serve(first) {
  const listen = (server, ...at) => new Promise((ok, fail) => { server.once('error', fail); server.listen(...at, ok); });
  const modules = new Map();
  await listen(http.createServer(handler(modules, true)), PIPE); // before anything else: only one may run
  // one module's mistake must not end the others
  process.on('uncaughtException', (e) => log('erro: ' + (e.stack || e)));
  process.on('unhandledRejection', (e) => log('erro: ' + (e?.stack || e)));
  const loaded = load(), helper = join(DATA, 'phonebox-native.exe'), bytes = Buffer.from(getRawAsset('phonebox-native.exe'));
  for (let i = 0; !existsSync(helper) || !readFileSync(helper).equals(bytes); i++) {
    try { writeFileSync(helper, bytes); } catch (e) { if (i > 40) throw e; await sleep(100); } // the one of an older version is still ending
  }
  for (const [k, m] of loaded) modules.set(k, m);
  modules.set('extras', { name: 'extras', title: 'Módulos', every: 5000, read: () => ({ modulos: [...loaded.values()].map(about) }) });
  await listen(http.createServer(handler(modules, false)), PORT, '127.0.0.1').catch((e) => log(`API desligada, porta ${PORT}: ${e.message}`));
  log('iniciado: ' + [...modules.keys()].join(', '));
  const m = first && modules.get(first.name);
  if (m?.command) Promise.resolve().then(() => m.command(first.value)).catch((e) => fault(m, e));
  for (const x of modules.values()) if (x.read) (async () => {
    for (;; await sleep(Math.max(500, x.every || 3000))) {
      try { const data = await x.read(); if (data !== undefined) await publish(x, data); } catch (e) { fault(x, e); }
    }
  })();
  (async () => { for (;; await sleep(500)) await takeCommand(modules).catch(() => {}); })(); // PhoneBox is away: seen below
  while (Date.now() - lastAnswer < 60000 || [...modules.values()].some((x) => x.busy?.())) await sleep(3000);
  log('o PhoneBox fechou');
  process.exit(0); // the widgets start this again when it is back
}

const isOurs = (m) => (w) => w.id === m.name && w.type === 'html';
async function install() {
  await stop();
  const modules = [...load().values()];
  await change((c) => {
    for (const m of modules) {
      if (m.value) {
        const shortcut = { id: m.name, label: m.title || m.name, icon: m.icon || '🧩', color: m.color || '#334155', cmd: process.execPath, args: m.name + ' {value}', value: m.value };
        const i = c.shortcuts.findIndex((x) => x.id === shortcut.id);
        if (i < 0) c.shortcuts.push(shortcut); else c.shortcuts[i] = shortcut;
      }
      if (m.page) { // a widget that was moved or resized stays as it is
        const placed = c.pages.flatMap((p) => p.widgets || []).filter(isOurs(m));
        for (const w of placed) w.options = { ...w.options, html: m.page.html };
        if (!placed.length) c.pages.push({ id: m.name, title: m.title || m.name, icon: m.icon || '🧩', enabled: true, widgets: [
          { id: m.name, type: 'html', x: 0, y: 0, w: 12, h: 6, options: { html: m.page.html, swipe: true } }] });
      }
      m.settings?.(c);
    }
  });
  for (const m of modules) console.log(m.error ? `ERRO  ${m.name}: ${m.error}` : `OK    ${m.name}`);
  console.log(`Instalado. API: http://127.0.0.1:${PORT}/api`);
}

async function uninstall() {
  const modules = [...load().values()];
  await change((c) => {
    for (const m of modules) {
      if (m.value) c.shortcuts = c.shortcuts.filter((x) => x.id !== m.name);
      if (m.page) c.pages = c.pages.filter((p) => {
        const others = (p.widgets || []).filter((w) => !isOurs(m)(w));
        if (others.length === (p.widgets || []).length) return true;
        p.widgets = others;
        return p.id !== m.name || others.length > 0;
      });
      m.unsettings?.(c);
    }
  });
  await stop();
  for (const m of load().values()) await m.undo?.(); // loaded again: what the running one saved last
  console.log('Removido do PhoneBox. Agora a pasta pode ser apagada.');
}

const [what, number] = process.argv.slice(2);
const jobs = { instalar: install, remover: uninstall, parar: stop };
(async () => {
  if (Object.hasOwn(jobs, what || '')) return jobs[what]();
  const first = what ? { name: what, value: Number(number) || 0 } : null; // {value} is left out when the shortcut is just tapped
  const hand = () => tell(first ? `/api/${encodeURIComponent(first.name)}?rapido` : '/nada', first ? JSON.stringify(first.value) : '');
  if (await hand()) return;
  try { await serve(first); } catch (e) {
    if (e.code !== 'EADDRINUSE') throw e;
    await hand(); // another one started at the same moment
  }
})().catch((e) => { console.log('Falhou: ' + (e.message || e)); try { log('falhou: ' + (e.stack || e)); } catch {} process.exit(1); });
