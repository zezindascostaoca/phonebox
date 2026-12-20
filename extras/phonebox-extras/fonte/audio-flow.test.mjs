import assert from 'node:assert/strict';
import { buildState, heldFor, nothing, parseListen, parseListens, parseVolume, plan, reorder, toValue } from './audio-flow.mjs';
const dev = (id, Direction, Default = '') => ({ Type: 'Device', Name: id, Direction, Default, 'Device Name': id, 'Device State': 'Active', 'Item ID': id });
const ses = (exe, Direction, d, state = 'Active') => ({ Type: 'Application', Name: exe, Direction, 'Device State': state, 'Item ID': d + '|x', 'Process Path': 'C:\\a\\' + exe, 'Volume Percent': '41.7%' });
const s = buildState([dev('mic', 'Capture', 'Capture'), dev('fone', 'Render', 'Render'), dev('tv', 'Render'),
  ses('Chat.exe', 'Capture', 'mic'), ses('Chat.exe', 'Render', 'fone', 'Inactive'), ses('Chat.exe', 'Render', 'tv'),
  { ...ses('svchost.exe', 'Render', 'fone'), 'Item ID': 'fone|x%bMIC|0' },   ses('idle.exe', 'Render', 'fone', 'Inactive'), { ...ses('x', 'Render', 'fone'), 'Process Path': '' }], { mic: '' });
const id = (k) => [...s.in, ...s.app, ...s.out].find((x) => x.key === k).id;
assert.equal(s.app.length, 2);
assert.deepEqual(new Set(s.edges.map((e) => `${e.a.id},${e.b.id}`)), new Set([['mic', 'chat.exe'], ['chat.exe', 'tv'], ['idle.exe', 'fone'], ['mic', 'fone']].map(([a, b]) => `${id(a)},${id(b)}`)));
const reg = (on) => `    {24dbb0fc-9311-4b3d-9cf0-18ff155639d4},0    REG_SZ    {0.0.0.0}.{abc}\r\n    {24dbb0fc-9311-4b3d-9cf0-18ff155639d4},1    REG_BINARY    0B00000001000000${on}0000\r\n`;
assert.equal(parseListen(reg('FFFF')), '{0.0.0.0}.{abc}');
assert.equal(parseListen(reg('0000')), null);
assert.equal(parseListen(''), null);
const key = (g) => `HKEY_LOCAL_MACHINE\\SOFTWARE\\x\\Capture\\${g}\\Properties\r\n`;
assert.deepEqual(parseListens('\r\n' + key('{A}') + reg('FFFF') + '\r\n' + key('{b}') + reg('0000') + '\r\nEnd of search'), { '{0.0.1.00000000}.{a}': '{0.0.0.0}.{abc}' });
assert.deepEqual(parseListens(''), {});
const vol = (a, b) => { const e = s.edges.find((x) => x.a.key === a && x.b.key === b); return [e.vol, e.sessions]; };
assert.deepEqual(vol('chat.exe', 'tv'), [41.7, ['tv|x']]);
assert.deepEqual(vol('mic', 'fone'), [41.7, ['fone|x%bMIC|0']]);
// every percentage survives the trip as text
for (let v = 0; v <= 100; v++) assert.deepEqual(parseVolume(Number(String(+(3e10 + 99998 * 1e5 + 99998 + v / 1000).toFixed(12)))), { from: 99998, to: 99998, volume: v });

// connections Windows cannot make itself
const cable = (n) => ['Capture', 'Render'].map((d) => ({ ...dev('cabo' + n + d, d), 'Device Name': 'VB-Audio Cable ' + n }));
const base = [dev('mic', 'Capture', 'Capture'), dev('mic2', 'Capture'), dev('fone', 'Render', 'Render'), dev('tv', 'Render'),
  { ...ses('Chat.exe', 'Render', 'fone'), 'Volume Percent': '50.0%', 'Process ID': '7', Muted: 'No' }, ses('Chat.exe', 'Capture', 'mic')];
const look = (rows, saved, listens) => buildState(rows, listens, saved);
const shown = (x) => x.edges.map((e) => e.a.key + '>' + e.b.key).sort().join(' ');
const go = (x, saved, op, a, b) => { const k = (q) => [...x.in, ...x.app, ...x.out].find((y) => y.key === q).id; return plan(x, saved, op, k(a), k(b)); };
let x = look(base), p = go(x, nothing(), 1, 'chat.exe', 'tv'); // a second output
assert.deepEqual(p.calls, []);
x = look(base, p.next);
assert.equal(shown(x), 'chat.exe>fone chat.exe>tv mic>chat.exe');
assert.deepEqual(x.links, ['p:7|tv|2']); // full volume although the application itself is at half
let q = go(x, p.next, 2, 'chat.exe', 'fone'); // the copy takes over
assert.deepEqual([q.calls, q.next.copies, q.vol], [[['/SetAppDefault', 'tv', 'all', 'Chat.exe']], [], 100]);
q = go(look(base), nothing(), 2, 'chat.exe', 'fone'); // no output at all
assert.deepEqual(q.calls, [['/Mute', 'fone|x']]);
x = look(base, q.next);
assert.equal(shown(x), 'mic>chat.exe');
assert.deepEqual(x.mute, ['fone|x']);
q = go(x, q.next, 1, 'chat.exe', 'fone');
assert.deepEqual([q.next.off, q.open], [[], 'chat.exe']);
assert.match(go(look(base), nothing(), 2, 'mic', 'chat.exe').fail, /cabo virtual/); // inputs need a free cable
assert.match(go(look(base), nothing(), 1, 'mic2', 'chat.exe').fail, /cabo virtual/);
const wired = [...base, ...cable('A')], moved = [...wired.filter((r) => !(r.Type === 'Application' && r.Direction === 'Capture')), ses('Chat.exe', 'Capture', 'caboACapture')];
q = go(look(wired), nothing(), 1, 'mic2', 'chat.exe');
assert.deepEqual(q.calls, [['/SetAppDefault', 'caboACapture', 'all', 'Chat.exe']]);
x = look(moved, q.next);
assert.equal(shown(x), 'chat.exe>fone mic2>chat.exe mic>chat.exe');
assert.deepEqual(x.links, ['c:mic|caboARender|1', 'c:mic2|caboARender|1']);
q = go(look(wired), nothing(), 2, 'mic', 'chat.exe'); // no input at all
assert.equal(shown(look(moved, q.next)), 'chat.exe>fone');
assert.deepEqual(go(look(moved, q.next), q.next, 1, 'mic', 'chat.exe').next.bus, {});
assert.deepEqual(go(look(moved), nothing(), 1, 'mic', 'chat.exe').next.copies, [{ from: 'mic', to: 'chat.exe', via: 'caboARender', vol: 100 }]); // already on a cable
assert.match(go(look(moved), nothing(), 1, 'caboACapture', 'caboARender').fail, /voltar/);
q = go(look(moved), nothing(), 2, 'caboACapture', 'chat.exe'); // its own cable is simply muted
assert.deepEqual([q.calls, shown(look(moved, q.next)), look(moved, q.next).mute], [[['/Mute', 'caboACapture']], 'chat.exe>fone', ['caboACapture|x']]);
p = go(look(moved, q.next), q.next, 1, 'caboACapture', 'chat.exe');
assert.deepEqual([p.calls.at(-1), p.next.off], [['/Unmute', 'caboACapture'], []]);
assert.deepEqual(go(look(moved, q.next), q.next, 1, 'mic', 'chat.exe').calls.at(-1), ['/Unmute', 'caboACapture']);
assert.match(go(look([...moved, ses('Other.exe', 'Capture', 'caboACapture')]), nothing(), 2, 'caboACapture', 'chat.exe').fail, /cabo virtual/); // others would go silent too
q = go(look(wired, nothing(), { mic: 'caboARender' }), nothing(), 2, 'mic', 'chat.exe'); // a fed cable that nobody records from will do
assert.deepEqual(q.calls, [['/Mute', 'caboACapture'], ['/SetAppDefault', 'caboACapture', 'all', 'Chat.exe']]);
const idle = [...wired.slice(0, 5), ses('Chat.exe', 'Capture', 'mic', 'Inactive'), ses('Chat.exe', 'Capture', 'caboACapture', 'Inactive'), ...cable('A')];
assert.equal(shown(look(idle, q.next)), 'chat.exe>fone');
assert.match(go(look(wired, nothing(), { caboACapture: 'fone' }), nothing(), 2, 'mic', 'chat.exe').fail, /cabo virtual/); // it is listened to
// two inputs: a cable some application used before, or that is the default output, will do
const used = [...wired, ses('Chat.exe', 'Render', 'caboARender', 'Inactive')].map((r) => (r['Item ID'] === 'caboARender' ? { ...r, Default: 'Render' } : r));
assert.equal(go(look(used), nothing(), 1, 'mic2', 'chat.exe').next.bus['chat.exe'], 'caboACapture');
assert.match(go(look([...used, ses('Song.exe', 'Render', 'caboARender')]), nothing(), 1, 'mic2', 'chat.exe').fail, /cabo virtual/); // it would hear the song
q = go(look(used), nothing(), 1, 'caboACapture', 'chat.exe'); // the second input is the cable itself
assert.deepEqual([q.next.bus, q.next.copies.map((c) => c.from)], [{}, ['mic']]);
assert.equal(shown(look(moved, q.next)), 'caboACapture>chat.exe chat.exe>fone mic>chat.exe');
x = look(moved, q.next, { mic: 'caboARender' }); // the microphone is on that cable already: not twice
assert.deepEqual(x.links, []);
assert.deepEqual(go(x, q.next, 2, 'mic', 'chat.exe').calls, [['/SetListenToThisDevice', 'mic', '0']]);
q = go(look(wired), nothing(), 1, 'mic2', 'chat.exe');
assert.match(shown(look([...moved, ses('Song.exe', 'Render', 'caboARender')], q.next)), /caboACapture>chat.exe/); // a song on its hidden cable is shown
// an application that records nothing keeps its inputs too
const deaf = [...wired.filter((r) => !(r.Type === 'Application' && r.Direction === 'Capture'))].map((r) => ({ 'Volume Percent': '80.0%', ...r }));
q = go(look(deaf), nothing(), 1, 'mic', 'chat.exe');
x = look(deaf, q.next);
assert.equal(shown(x), 'chat.exe>fone mic>chat.exe');
assert.deepEqual([x.edges.find((e) => e.whole).vol, x.edges.find((e) => e.whole).sessions], [80, ['mic']]);
p = go(x, q.next, 2, 'mic', 'chat.exe');
assert.deepEqual([p.calls, p.next], [[['/SetAppDefault', 'DefaultCaptureDevice', 'all', 'Chat.exe']], nothing()]);
q = go(x, q.next, 1, 'mic2', 'chat.exe');
x = look(deaf, q.next);
assert.equal(shown(x), 'chat.exe>fone mic2>chat.exe mic>chat.exe');
assert.equal(x.links.length, 2);
q = go(x, q.next, 2, 'mic', 'chat.exe');
q = go(look(deaf, q.next), q.next, 2, 'mic2', 'chat.exe');
assert.deepEqual(q.next, nothing()); // the cable is free again
// a cable that feeds one application is not used for the inputs of another
const two = [...moved, ses('Other.exe', 'Capture', 'caboACapture')];
assert.match(go(look(two, { ...nothing(), bus: { 'chat.exe': 'caboACapture' } }), { ...nothing(), bus: { 'chat.exe': 'caboACapture' } }, 1, 'mic2', 'other.exe').fail, /cabo virtual/);
// two silent applications on one cable: connecting one leaves the other silent
const both = { ...nothing(), off: ['chat.exe|caboACapture', 'other.exe|caboACapture'] };
q = go(look(two, both), both, 1, 'mic', 'chat.exe');
assert.deepEqual([q.next.off, q.calls.some((c) => c[0] === '/Unmute')], [['other.exe|caboACapture'], false]);
assert.deepEqual(look([...base, { ...dev('hdmi', 'Render'), 'Device State': 'Disabled' }]).more.map((d) => d.key), ['hdmi']);
// devices an application's input goes through are not disabled under it
const holds = (saved, k) => { const s = look(moved, saved); return heldFor(s, { ...nothing(), ...saved }, [...s.in, ...s.out].find((d) => d.key === k))?.key; };
const mixed = { ...nothing(), bus: { 'chat.exe': 'caboACapture' }, copies: [{ from: 'mic2', to: 'chat.exe', via: 'caboARender', vol: 100 }] };
assert.deepEqual(['caboACapture', 'caboARender', 'mic', 'mic2', 'fone'].map((k) => holds(mixed, k)), ['chat.exe', 'chat.exe', undefined, undefined, undefined]);
assert.equal(holds({ ...nothing(), off: ['chat.exe|caboACapture'] }, 'caboACapture'), 'chat.exe');
assert.equal(holds({ ...nothing(), off: ['chat.exe|fone'] }, 'fone'), undefined);
assert.equal(look([...base, { ...ses('node.exe', 'Render', 'fone'), 'Item ID': 'fone|#%b{A9EF}|1%b#' }]).app.length, 1); // system sounds are no application
// a paused application: the output it was given counts, not the one Windows saw last
const paused = base.map((r) => (r.Type === 'Application' && r.Direction === 'Render' ? { ...r, 'Device State': 'Inactive' } : r));
p = go(look(paused), nothing(), 1, 'chat.exe', 'tv');
q = go(look(paused, p.next), p.next, 2, 'chat.exe', 'fone');
x = look(paused, q.next);
assert.equal(shown(x), 'chat.exe>tv mic>chat.exe');
assert.deepEqual(x.edges.find((e) => e.b.key === 'tv').sessions, []);
q = go(x, q.next, 2, 'chat.exe', 'tv');
x = look(paused, q.next);
assert.deepEqual([shown(x), x.mute], ['mic>chat.exe', []]); // never the whole device
q = go(x, q.next, 1, 'chat.exe', 'fone');
assert.equal(shown(look(paused, q.next)), 'chat.exe>fone mic>chat.exe');
assert.equal(shown(look(base, { ...nothing(), outs: { 'chat.exe': 'tv' } })), 'chat.exe>fone mic>chat.exe'); // playing: what Windows says
assert.deepEqual(reorder([], ['a', 'b', 'c'], 'c', 'a'), ['c', 'a', 'b']);
assert.deepEqual(reorder(['c', 'gone', 'a'], ['c', 'a', 'b'], 'c'), ['gone', 'a', 'b', 'c']);
assert.deepEqual(look(base, { ...nothing(), order: ['tv', 'mic2'] }).out.map((d) => d.key), ['tv', 'fone']);
x = look(base, nothing(), { mic: 'fone' }); // an input to a second output
q = go(x, nothing(), 1, 'mic', 'tv');
assert.deepEqual([q.calls, look(base, q.next, { mic: 'fone' }).links], [[], ['c:mic|tv|1']]);
console.log('ok');

// the API's names become the panel's numbers
{
  const s = { in: [{ id: 1, name: 'Microphone', sub: 'Fone' }], app: [{ id: 2, name: 'Discord', exe: 'Discord.exe' }],
    out: [{ id: 3, name: 'Headphones', sub: 'Fone' }, { id: 5, name: 'TV', sub: 'TV' }], more: [{ id: 4, name: 'SPDIF', sub: 'Placa' }] };
  assert.equal(toValue(s, { acao: 'ligar', de: 'discord', para: 'Fone' }), 1e10 + 2e5 + 3);
  assert.equal(toValue(s, { acao: 'remover', de: 'fone', para: 'DISCORD.EXE' }), 2e10 + 1e5 + 2);
  assert.deepEqual(parseVolume(toValue(s, { acao: 'volume', de: 2, para: 'tv', volume: 57 })), { from: 2, to: 5, volume: 57 });
  assert.equal(toValue(s, { acao: 'comunicacao', de: 'Headphones' }), 5e10 + 3e5 + 2);
  assert.equal(toValue(s, { acao: 'ativar', de: 'placa' }), 7e10 + 4e5);
  assert.throws(() => toValue(s, { acao: 'padrao', de: 'fone' }), /mais de um/);
  assert.throws(() => toValue(s, { acao: 'ligar', de: 'nada', para: 'tv' }), /não encontrado/);
  assert.throws(() => toValue(s, { acao: 'volume', de: 'discord', para: 'tv', volume: 101 }), /0 a 100/);
  assert.throws(() => toValue(s, { acao: 'constructor' }), /acao deve ser/);
}
