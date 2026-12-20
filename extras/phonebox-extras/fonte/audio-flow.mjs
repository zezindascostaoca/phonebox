// Audio connections: inputs, applications and outputs of Windows, for the "Fluxo de áudio" page.
// A command is a number from the panel: op*1e10 + from*1e5 + to (op 1 = connect, 2 = disconnect,
// 3 = volume, with the percentage as thousandths: .057 = 57%, 4 = show `from` above `to`, or last when that is 0,
// 5 = make `from` the default device, or for `to` 2 the default communications device,
// 6 = disable `from` in Windows, 7 = enable it), or an object with names from the API (see toValue).
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, win32 } from 'node:path';

const MIXER = 'phonebox-native.exe';
const LISTEN = '{24dbb0fc-9311-4b3d-9cf0-18ff155639d4}';
const CAPTURE = 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\MMDevices\\Audio\\Capture';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = (exe, args) => new Promise((ok, fail) =>
  execFile(exe, args, { encoding: 'buffer', windowsHide: true, timeout: 10000, maxBuffer: 1 << 24 }, (e, out) => (e ? fail(e) : ok(out))));

export const nothing = () => ({ off: [], outs: {}, mics: {}, bus: {}, copies: [], order: [] });
const isCable = (d) => /VB-Audio.*Cable/i.test(d.sub);
/** The output that feeds a virtual cable's input side, e.g. CABLE Input for CABLE Output. */
const feedOf = (outs, mic) => mic && isCable(mic) ? outs.filter((o) => o.sub === mic.sub).sort((a, b) => /16ch/.test(a.name) - /16ch/.test(b.name))[0] : undefined;

/**
 * rows: SoundVolumeView's list; listens: capture device id -> render device id ('' = default output).
 * saved: what Windows cannot hold itself. off: "app|device" pairs kept muted; outs and mics: app -> the device it was given, which is
 * what counts while it is silent (Windows still lists the one it used last); bus: app -> the virtual cable it records from
 * instead of a real input; copies: {from, to, via, vol} made by phonebox-native.exe (via: the output that feeds the app's cable).
 */
export function buildState(rows, listens = {}, saved = nothing()) {
  const used = new Set();
  const id = (key) => { // the same in every process, so the panel's numbers survive a restart
    let n = 1 + createHash('sha1').update(key).digest().readUInt32BE(0) % 99998;
    while (used.has(n)) n = 1 + n % 99998;
    used.add(n);
    return n;
  };
  const devices = rows.filter((r) => r.Type === 'Device' && /^Active/.test(r['Device State']))
    .sort((a, b) => (a['Item ID'] < b['Item ID'] ? -1 : 1))
    .map((r) => ({ id: id(r['Item ID']), key: r['Item ID'], name: r.Name, sub: r['Device Name'].trim(), def: !!r.Default, com: !!r['Default Communications'], dir: r.Direction }));
  const place = (d) => (saved.order.indexOf(d.key) + 1) || Infinity;
  devices.sort((a, b) => (place(a) === place(b) ? 0 : place(a) - place(b)));
  const byKey = new Map(devices.map((d) => [d.key, d]));
  const apps = new Map();
  for (const r of rows) {
    if (r.Type !== 'Application' || !r['Process Path']) continue;
    const exe = win32.basename(r['Process Path']);
    const key = exe.toLowerCase();
    if (key === 'svchost.exe' || key === MIXER) continue; // Windows' own "Listen to this device" stream, and our copies
    // the system sounds: they have no process, but any short-lived one may be named as theirs for a moment
    if (r['Item ID'].includes('|#%b')) continue;
    if (!apps.has(key)) apps.set(key, { key, exe, name: !r.Name || /Microsoft® Windows®/.test(r.Name) ? exe : r.Name, sessions: [] });
    apps.get(key).sessions.push(r);
  }
  const edges = new Map(), mute = [], hidden = [];
  const edge = (a, b, session, whole = false) => { // whole: its volume is the input's own, for every application
    if (!a || !b) return;
    const k = a.id + '-' + b.id;
    if (!edges.has(k)) edges.set(k, { a, b, vol: null, sessions: [], whole, copy: null });
    if (!session) return;
    const e = edges.get(k);
    e.vol ??= parseFloat(session['Volume Percent']);
    e.sessions.push(session['Item ID']);
  };
  const appList = [...apps.values()].sort((a, b) => (a.key < b.key ? -1 : 1));
  for (const app of appList) {
    app.id = id(app.key);
    for (const dir of ['Render', 'Capture']) {
      let all = app.sessions.filter((s) => s.Direction === dir);
      if (dir === 'Capture') {
        app.records = all.length > 0;
        const given = byKey.has(saved.mics[app.key]) && rows.find((r) => r.Type === 'Device' && r['Item ID'] === saved.mics[app.key]);
        if (given && !all.some((s) => s['Device State'] === 'Active')) all = [{ ...given, 'Device State': 'Active' }];
      }
      if (dir === 'Render') {
        app.playing = all.some((s) => s['Device State'] === 'Active');
        const given = saved.outs[app.key], there = all.filter((s) => s['Item ID'].split('|')[0] === given);
        // idle: no session on that device yet, so nothing whose volume or mute could be set
        if (!app.playing && byKey.has(given)) all = there.length ? there : [{ 'Item ID': given, idle: true }];
      }
      const active = all.filter((s) => s['Device State'] === 'Active');
      const isOff = (s) => saved.off.includes(app.key + '|' + s['Item ID'].split('|')[0]);
      const rest = !active.length && all.some(isOff); // idle and disconnected: where it was before is no connection
      for (const s of all) {
        const dev = byKey.get(s['Item ID'].split('|')[0]);
        if (!dev) continue;
        const off = isOff(s);
        if (off && !s.idle && s.Muted !== 'Yes') mute.push(s['Item ID']);
        if (off || rest || (active.length && !active.includes(s))) continue;
        if (dir === 'Render') edge(app, dev, s.idle ? undefined : s); else if (saved.bus[app.key] === dev.key) hidden.push([dev, app, s]); else edge(dev, app, s, true);
      }
    }
    const out = app.sessions.filter((s) => s.Direction === 'Render');
    app.plays = out.map((s) => s['Item ID']);
    // shortcut: an application whose parent and child processes both play would be copied twice, use only the root if one does
    app.pids = [...new Set(out.map((s) => s['Process ID']).filter(Boolean))];
    delete app.sessions;
  }
  const outs = devices.filter((d) => d.dir === 'Render'), ins = devices.filter((d) => d.dir === 'Capture');
  for (const [mic, target] of Object.entries(listens)) {
    const out = target ? byKey.get(target) : outs.find((d) => d.def);
    // Windows plays it in a svchost session that carries the microphone's GUID
    const guid = mic.split('.').pop().toLowerCase();
    edge(byKey.get(mic), out, out && rows.find((r) => r.Type === 'Application' && r.Direction === 'Render'
      && /\\svchost\.exe$/i.test(r['Process Path']) && r['Item ID'].startsWith(out.key + '|') && r['Item ID'].toLowerCase().includes('%b' + guid)));
  }
  const native = [...edges.values()], links = [];
  for (const c of saved.copies) {
    const a = byKey.get(c.from) || apps.get(c.from), b = byKey.get(c.to) || apps.get(c.to), to = c.via || c.to;
    if (!a || !b || !byKey.has(to) || edges.has(a.id + '-' + b.id)) continue;
    const fed = c.via && native.find((e) => e.a === a && e.b.key === to); // Windows already plays it into that cable
    edges.set(a.id + '-' + b.id, { a, b, vol: fed ? fed.vol : c.vol, sessions: fed ? fed.sessions : [], whole: false, copy: c });
    if (fed) continue;
    // an application is recorded after its own volume, so that is taken out again
    const own = a.pids ? Math.max(1, native.find((e) => e.a === a)?.vol ?? 100) : 100;
    for (const source of a.pids ? a.pids.map((p) => 'p:' + p) : ['c:' + a.key]) links.push(`${source}|${to}|${+(c.vol / own).toFixed(4)}`);
  }
  // something else plays into the cable an application records from: say so
  for (const [dev, app, s] of hidden) {
    if (!native.some((e) => e.b.dir === 'Render' && e.b.sub === dev.sub && !saved.copies.some((c) => c.to === app.key && c.from === e.a.key))) continue;
    edge(dev, app, s, true);
    native.push(edges.get(dev.id + '-' + app.id));
  }
  const more = rows.filter((r) => r.Type === 'Device' && r['Device State'] === 'Disabled')
    .map((r) => ({ id: id(r['Item ID']), key: r['Item ID'], name: r.Name, sub: r['Device Name'].trim(), dir: r.Direction }));
  return { more, in: ins, app: appList, out: outs, edges: [...edges.values()], native, listens, mute, links };
}

/** "Listen to this device" of one microphone, from `reg query` text: the target id, '' for the default output, null when off. */
export function parseListen(text) {
  const value = (n) => text.match(new RegExp(LISTEN.replace(/[{}]/g, '\\$&') + `,${n}\\s+REG_\\w+[ \\t]+(\\S+)`))?.[1];
  const on = value(1); // a serialized VT_BOOL: the value is at byte 8
  return on && on.slice(16, 20).toUpperCase() === 'FFFF' ? value(0) || '' : null;
}

/** The same for every microphone, from one search of the registry: capture device id -> target. */
export const parseListens = (text) => Object.fromEntries(text.split(/^HKEY_/m).flatMap((part) => {
  const guid = part.match(/\\Capture\\(\{[^}]+\})\\Properties/i)?.[1], target = guid ? parseListen(part) : null;
  return target === null ? [] : [['{0.0.1.00000000}.' + guid.toLowerCase(), target]];
}));

/**
 * What to do for a route: the SoundVolumeView calls, what to remember afterwards, and for an application that moves to
 * another output `open` (its sessions are unmuted there, at `vol` if given). `fail` says why it cannot be done.
 */
export function plan(s, saved, op, from, to) {
  const find = (list, id) => list.find((x) => x.id === id);
  const mic = find(s.in, from), app = find(s.app, from), toApp = find(s.app, to), out = find(s.out, to);
  if (!(app && out) && !(mic && (toApp || out))) return { fail: 'Essa ligação não existe mais' };
  const next = structuredClone(saved), calls = [], done = (more) => ({ calls, next, ...more });
  const edge = s.edges.find((e) => e.a.id === from && e.b.id === to);
  const source = mic || app, target = toApp || out;
  const copy = (a, via) => next.copies.push({ from: a.key, to: target.key, ...(via && { via: via.key }), vol: 100 });
  const drop = (c) => { next.copies = next.copies.filter((x) => !(x.from === c.from && x.to === c.to)); };
  const inputs = s.native.filter((e) => e.b === toApp);
  const unheard = (d) => isCable(d) && !d.def && !(d.key in s.listens) && !s.native.some((x) => x.a === d && x !== edge)
    && !next.copies.some((c) => c.from === d.key && c.to !== toApp.key) && !Object.values(next.bus).includes(d.key);
  // the application records from a virtual cable that nobody else does: silent, or fed by the copies
  const toCable = (keep) => {
    const wanted = s.in.filter((d) => d !== keep && (inputs.some((e) => e.a === d) || next.copies.some((c) => c.from === d.key && c.to === toApp.key)));
    const free = s.in.filter((d) => unheard(d) && feedOf(s.out, d) && !next.off.some((x) => x.endsWith('|' + d.key)));
    const outs = (d) => s.out.filter((o) => o.sub === d.sub);
    const fedBy = (d) => s.edges.filter((e) => outs(d).includes(e.b)).map((e) => e.a);
    if (op === 1) wanted.push(mic);
    const cable = free.find((d) => wanted.includes(d)) // it wants what is on this cable anyway
      || free.find((d) => !fedBy(d).length && !outs(d).some((o) => o.def))
      || free.find((d) => fedBy(d).every((x) => wanted.includes(x))); // nothing on it that was not asked for
    if (!cable) return null;
    const feed = feedOf(s.out, cable);
    calls.push(['/SetAppDefault', cable.key, 'all', toApp.exe]);
    next.bus[toApp.key] = next.mics[toApp.key] = cable.key;
    if (wanted.includes(cable)) { delete next.bus[toApp.key]; drop({ from: cable.key, to: toApp.key }); }
    for (const c of next.copies) if (c.to === toApp.key) c.via = feed.key;
    for (const e of inputs) if (e.a !== keep && e.a !== cable) copy(e.a, feed);
    return feed;
  };
  const ofInput = (x) => s.in.some((d) => x.endsWith('|' + d.key));
  const noCable = { fail: `${toApp?.name}: precisa de um cabo virtual livre` };
  const assign = (d) => {
    delete next.bus[toApp.key];
    next.mics[toApp.key] = d.key;
    calls.push(['/SetAppDefault', d.key, 'all', toApp.exe]);
    const muted = next.off.filter((x) => x.endsWith('|' + d.key) || (x.startsWith(toApp.key + '|') && ofInput(x)));
    next.off = next.off.filter((x) => !muted.includes(x));
    for (const x of muted) { // another application was silent on this cable: it goes to another one, if there is any
      const other = s.app.find((a) => a !== toApp && x === a.key + '|' + d.key), spot = other && s.in.find((i) => i !== d && unheard(i));
      if (!spot) continue;
      calls.push(['/Mute', spot.key], ['/SetAppDefault', spot.key, 'all', other.exe]);
      next.mics[other.key] = spot.key;
      next.off.push(other.key + '|' + spot.key);
    }
    for (const k of new Set(muted.map((x) => x.split('|')[1]))) if (!next.off.some((x) => x.endsWith('|' + k))) calls.push(['/Unmute', k]);
    return done();
  };
  // one input left: the application records from it directly and the cable is free again
  const last = () => {
    const left = next.copies.filter((c) => c.to === toApp.key), d = s.in.find((x) => x.key === left[0]?.from);
    if (left.length !== 1 || !d || inputs.some((e) => e !== edge)) return null;
    drop(left[0]);
    return assign(d);
  };
  // an application that never recorded goes back to how Windows had it, without taking a cable
  const release = () => {
    delete next.mics[toApp.key];
    delete next.bus[toApp.key];
    calls.push(['/SetAppDefault', 'DefaultCaptureDevice', 'all', toApp.exe]);
    return done();
  };
  if (op === 1) {
    if (edge) return done();
    drop({ from: source.key, to: target.key });
    if (app) {
      const own = s.native.find((e) => e.a === app);
      if (own) { // Windows gives an application one output: the others are copies
        if (own.vol < 1) for (const x of own.sessions) calls.push(['/SetVolume', x, '1']);
        copy(app);
        return done();
      }
      next.off = next.off.filter((x) => !x.startsWith(app.key + '|') || ofInput(x));
      calls.push(['/SetAppDefault', out.key, 'all', app.exe]);
      next.outs[app.key] = out.key;
      return done({ open: app.key });
    }
    const loop = { fail: 'Isso faria o som voltar para ele mesmo' };
    if (out) {
      if (isCable(mic) && mic.sub === out.sub) return loop;
      if (mic.key in s.listens) copy(mic);
      else calls.push(['/SetPlaybackThroughDevice', mic.key, out.key], ['/SetListenToThisDevice', mic.key, '1']);
      return done();
    }
    if (!inputs.length && !next.copies.some((c) => c.to === toApp.key)) {
      return assign(mic);
    }
    // what goes into a cable is heard by every application that records from it, so it must be this one's alone
    const own = inputs[0]?.a || s.in.find((d) => d.key === next.bus[toApp.key]);
    const shared = s.native.some((e) => e.a === own && e.b !== toApp) || Object.entries(next.bus).some(([k, d]) => k !== toApp.key && d === own?.key);
    const via = (!shared && feedOf(s.out, own)) || toCable();
    if (!via) return noCable;
    if (mic.sub === via.sub) delete next.bus[toApp.key]; // it records from this one itself
    else copy(mic, via);
    return done();
  }
  if (!edge) return done();
  if (edge.copy) {
    drop(edge.copy);
    if (mic && s.native.some((e) => e.a === mic && e.b.key === edge.copy.via)) calls.push(['/SetListenToThisDevice', mic.key, '0']); // it came in that way
    const direct = toApp && last();
    if (direct) return direct;
    if (toApp && !toApp.records && !inputs.length && !next.copies.some((c) => c.to === toApp.key)) return release();
    return done();
  }
  if (app) {
    const spare = s.native.some((e) => e.a === app && e !== edge) ? null : s.edges.find((e) => e.a === app && e.copy);
    if (spare) { // one of the copies becomes the application's own output
      drop(spare.copy);
      calls.push(['/SetAppDefault', spare.b.key, 'all', app.exe]);
      next.outs[app.key] = spare.b.key;
      return done({ open: app.key, at: spare.b.id, vol: spare.vol });
    }
    for (const x of edge.sessions) calls.push(['/Mute', x]);
    next.outs[app.key] = out.key;
    next.off.push(app.key + '|' + out.key);
    return done();
  }
  if (out) { calls.push(['/SetListenToThisDevice', mic.key, '0']); return done(); }
  // muting an input mutes it for everybody, so the application goes to a virtual cable that nobody else records from
  const direct = last();
  if (direct) return direct;
  if (!toApp.records && inputs.length === 1 && !next.copies.some((c) => c.to === toApp.key)) return release();
  const quiet = inputs.length === 1 && !next.copies.some((c) => c.to === toApp.key) && [mic, ...s.in].find(unheard);
  if (quiet) {
    calls.push(['/Mute', quiet.key]);
    if (quiet !== mic) calls.push(['/SetAppDefault', quiet.key, 'all', toApp.exe]);
    next.mics[toApp.key] = quiet.key;
    next.off.push(toApp.key + '|' + quiet.key);
    return done();
  }
  return toCable(mic) ? done() : noCable;
}

/** The new order: `key` right above `before`, or last without one. */
export const reorder = (order, shown, key, before) => {
  const all = [...new Set([...order, ...shown])].filter((k) => k !== key);
  all.splice(before ? all.indexOf(before) : all.length, 0, key);
  return all;
};

/** The application whose input depends on this device without an arrow saying so: without it, Windows would hand it the default microphone. */
export const heldFor = (s, saved, d) => s.app.find((a) => (d.dir === 'Capture' && (saved.bus[a.key] === d.key || saved.off.includes(a.key + '|' + d.key)))
  || saved.copies.some((c) => c.to === a.key && s.out.some((o) => o.key === c.via && (d.dir === 'Capture' ? o.sub === d.sub : o.key === d.key))));

const isVolume = (value) => Math.floor(value / 1e10) === 3;
export const parseVolume = (value) => ({ from: Math.floor(value / 1e5) % 1e5, to: Math.floor(value % 1e5), volume: Math.round(value % 1 * 1000) });

const VERBS = { ligar: 1, remover: 2, volume: 3, padrao: 5, comunicacao: 5, desativar: 6, ativar: 7 };
/** {acao, de, para, volume} with names or numbers of blocks, as the API takes it, to the panel's number. */
export function toValue(s, c) {
  if (!Object.hasOwn(VERBS, c.acao)) throw new Error('acao deve ser: ' + Object.keys(VERBS).join(', '));
  const op = VERBS[c.acao];
  const find = (field, list) => {
    const want = String(c[field] ?? '').trim().toLowerCase();
    const found = list.filter((x) => want && [x.id, x.name, x.sub, x.exe].some((n) => n !== undefined && String(n).toLowerCase() === want));
    if (found.length === 1) return found[0];
    const show = (l) => l.map((x) => `${x.id} = ${x.sub ? x.sub + ' / ' : ''}${x.name}`).join('; ');
    throw new Error(found.length ? `"${field}" serve para mais de um, use o número: ${show(found)}` : `"${field}" não encontrado. Existem: ${show(list)}`);
  };
  if (op > 4) return op * 1e10 + find('de', op === 7 ? s.more : [...s.in, ...s.out]).id * 1e5 + (c.acao === 'padrao' ? 1 : c.acao === 'comunicacao' ? 2 : 0);
  const from = find('de', [...s.in, ...s.app]), to = find('para', s.app.includes(from) ? s.out : [...s.app, ...s.out]);
  if (op === 3 && !(Number.isInteger(c.volume) && c.volume >= 0 && c.volume <= 100)) throw new Error('volume deve ser um número inteiro de 0 a 100');
  return op * 1e10 + from.id * 1e5 + to.id + (op === 3 ? c.volume / 1000 : 0);
}

function findTool() {
  const root = join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Packages');
  const dir = readdirSync(root).find((d) => d.startsWith('NirSoft.SoundVolumeView'));
  if (!dir) throw new Error('SoundVolumeView não está instalado. Rode: winget install NirSoft.SoundVolumeView');
  return join(root, dir, 'SoundVolumeView.exe');
}

export default function audioFlow(ctx) {
  const file = join(ctx.data, 'audio-flow.json');
  let tool = '';
  let saved = existsSync(file) ? { ...nothing(), ...JSON.parse(readFileSync(file, 'utf8')) } : nothing();
  const save = (next) => { saved = next; writeFileSync(file, JSON.stringify(saved, null, 1)); };
  let current = null;
  const read = async () => {
    tool ||= findTool();
    // only these values: reading all of a device's properties takes seconds for some virtual cables
    const [list, found] = await Promise.all([run(tool, ['/sjson', '', '/ShowDisabledDevices', '1']),
      run('reg.exe', ['query', CAPTURE, '/s', '/v', '/f', LISTEN]).catch((e) => { if (e.code === 1) return ''; throw e; })]); // 1 = none found
    const state = current = buildState(JSON.parse(list.toString('utf16le').replace(/^\uFEFF/, '')), parseListens(found.toString('latin1')), saved);
    for (const x of state.mute) await run(tool, ['/Mute', x]); // a disconnected application opened its audio again
    mix(state.links);
    return state;
  };
  let mixer = null, mixing = '';
  const mix = (links) => {
    const line = links.join('\t');
    if (line === mixing || (!line && !mixer)) return;
    if (!mixer) {
      const p = mixer = spawn(ctx.helper, ['mix'], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
      const gone = () => { if (mixer === p) { mixer = null; mixing = ''; } }; // the next look starts it again
      p.on('error', (e) => { say('Falhou: ' + e.message); gone(); });
      p.on('exit', gone);
      p.stdin.on('error', gone);
      p.stdout.on('data', (d) => say('Falhou a cópia do áudio: ' + String(d).trim().split('|').pop().slice(0, 100)));
    }
    mixing = line;
    mixer.stdin.write(line + '\n');
  };
  const say = (text) => { msg = text; seq = Date.now(); };
  let msg = '', seq = Date.now();
  const view = (state) => {
    const item = (x) => ({ id: x.id, name: x.name, sub: x.sub, def: x.def, com: x.com });
    return { in: state.in.map(item), app: state.app.map(item), out: state.out.map(item),
      more: state.more.map((x) => ({ id: x.id, name: x.name, sub: x.sub, k: x.dir === 'Render' ? 'out' : 'in' })),
      edges: state.edges.map((e) => [e.a.id, e.b.id, e.vol === null ? null : Math.round(e.vol), e.whole ? 1 : 0]), msg, seq };
  };
  const push = (state) => ctx.push(view(state));
  const route = async (value) => {
    const op = Math.floor(value / 1e10), from = Math.floor(value / 1e5) % 1e5, to = value % 1e5;
    let state = await read();
    const devices = [...state.in, ...state.out], device = (op === 7 ? state.more : devices).find((d) => d.id === from);
    const p = op > 3 ? { fail: device ? '' : 'Esse dispositivo não existe mais' } : plan(state, saved, op, from, to);
    if (device && op === 4) {
      save({ ...saved, order: reorder(saved.order, devices.map((d) => d.key), device.key, devices.find((d) => d.id === to)?.key) });
      state = await read();
    } else if (device && op === 5) {
      for (const role of to === 2 ? ['2'] : ['0', '1']) await run(tool, ['/SetDefault', device.key, role]);
      state = await read();
      p.fail = `${device.sub}: agora é ${device.dir === 'Render' ? 'a saída' : 'a entrada'} padrão${to === 2 ? ' de comunicação' : ''}`;
    }
    const held = device && op === 6 && heldFor(state, saved, device);
    if (held) p.fail = `${device.sub}: está levando a entrada de ${held.name}, mude as ligações dele antes`;
    else if (device && op > 5) {
      await run(tool, [op === 6 ? '/Disable' : '/Enable', device.key]);
      const there = () => [...state.in, ...state.out].some((d) => d.key === device.key);
      for (let i = 0; i < 12; i++) { state = await read(); if (there() === (op === 7)) break; await sleep(250); }
      if (op === 7 && there()) { // Windows may make a device it enables the default one: keep those in use
        const was = devices.filter((d) => d.dir === device.dir), def = was.find((d) => d.def), com = was.find((d) => d.com);
        for (const [d, role] of [[def, '0'], [def, '1'], [com, '2']]) if (d) await run(tool, ['/SetDefault', d.key, role]);
        state = await read();
      }
      p.fail = `${device.sub}: ` + (there() !== (op === 7) ? 'o Windows não deixou' : op === 7 ? 'ativado' : 'desativado no Windows');
    }
    if (p.fail !== undefined) msg = p.fail;
    else {
      for (const args of p.calls) await run(tool, args);
      save(p.next);
      const at = (a, b) => state.edges.find((e) => e.a.id === a && e.b.id === b);
      const playing = p.open && state.app.find((a) => a.key === p.open)?.playing; // then its sound has to arrive there too
      const ok = () => !!at(from, to) === (op === 1) && (!p.at || !!at(from, p.at)) && (!playing || !!at(from, p.at ?? to)?.sessions.length);
      for (let i = 0; i < 8; i++) { state = await read(); if (ok()) break; await sleep(250); }
      if (p.open) {
        for (const x of state.app.find((a) => a.key === p.open)?.plays ?? []) await run(tool, ['/Unmute', x]);
        if (p.vol !== undefined) for (const x of at(from, p.at)?.sessions ?? []) await run(tool, ['/SetVolume', x, String(p.vol)]);
        state = await read();
      }
      const name = (id) => { const x = [...state.in, ...state.app, ...state.out].find((y) => y.id === id); return x ? x.sub || x.name : '?'; };
      msg = op === 1 ? `${name(from)} → ${name(to)}` : 'Ligação removida';
      if (op === 1 && state.app.find((a) => a.id === to)?.records === false) msg += ': vale quando o app usar uma entrada';
      else if (!ok()) msg += ': salvo, vale quando o app abrir o áudio de novo';
    }
    seq = Date.now();
    await push(state);
  };

  const setVolume = async (value) => {
    const { from, to, volume } = parseVolume(value);
    const at = (x) => x.a.id === from && x.b.id === to;
    const s = current?.edges.some(at) ? current : await read(), e = s.edges.find(at); // the last look is at most 3 s old
    if (e?.copy) save({ ...saved, copies: saved.copies.map((c) => (c.from === e.copy.from && c.to === e.copy.to ? { ...c, vol: volume } : c)) });
    // copies are taken from what the application plays, so it must not go silent while there are any
    const least = s.edges.some((x) => x.copy && x.a === e?.a && x.a.pids) ? 1 : 0;
    for (const session of e?.sessions ?? []) await run(tool, ['/SetVolume', session, String(Math.max(least, volume))]);
    await push(await read());
  };

  // one thing at a time: routes in the order they came, and the regular look in between
  let chain = Promise.resolve(), newest = 0;
  const queue = (job) => { const done = chain.then(job); chain = done.catch(() => {}); return done; };
  return {
    name: 'audio-flow', title: 'Fluxo de áudio', icon: '🔀', color: '#0d9488',
    value: { min: 0, max: 80000000000, step: 0.001 }, page: { html: ctx.html },
    // shortcut: SoundVolumeView is polled every 3 s, use Core Audio notifications if that ever shows up in CPU use
    every: 3000,
    read: () => queue(async () => view(await read())),
    async command(asked) {
      const value = typeof asked === 'number' ? asked : toValue(await queue(read), asked);
      if (!(value >= 0 && value < 8e10)) throw new Error('Comando inválido');
      if (value === 0) return '';
      if (isVolume(value)) newest = value;
      const before = seq;
      try {
        await queue(() => {
          if (!isVolume(value)) return route(value);
          // a dragged bar sends many: skip one that a newer value for the same connection has overtaken
          if (value === newest || Math.floor(value) !== Math.floor(newest)) return setVolume(value);
        });
      } catch (e) { say('Falhou: ' + e.message.split('\n')[0].slice(0, 120)); throw e; }
      return seq === before ? '' : msg;
    },
    busy: () => !!mixer, // copies go on without PhoneBox
    /** Undoes what would otherwise stay: muted applications and cables, and applications that record from a cable only because of it. */
    async undo() {
      tool = findTool();
      const onCable = new Set(Object.keys(saved.bus));
      for (const x of saved.off) {
        const [app, device] = x.split('|');
        if (device.startsWith('{0.0.1.')) { onCable.add(app); await run(tool, ['/Unmute', device]); } else await run(tool, ['/Unmute', app]);
      }
      for (const app of onCable) await run(tool, ['/SetAppDefault', 'DefaultCaptureDevice', 'all', app]);
      rmSync(file, { force: true });
    },
  };
}
