// CPU temperature and GPU hot spot, shown by the CPU and GPU tiles of the Home page.
// PhoneBox itself gets them too, in /api/state and so in all of its widgets and rules: it asks LibreHardwareMonitor's
// web server for sensors, and this answers in its place. With the real one running, that one is used.
import { spawn } from 'node:child_process';
import http from 'node:http';
import { createInterface } from 'node:readline';

const OURS = /^<!--temp-tile (cpu|gpu)-->/;

export default function temperatura(ctx) {
  let child = null, latest;
  const start = () => {
    const p = child = spawn(ctx.helper, ['temps'], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    const gone = () => { if (child === p) { child = null; latest = undefined; } }; // the next look starts it again
    p.on('error', gone); p.on('exit', gone); p.stdin.on('error', gone);
    createInterface({ input: p.stdout }).on('line', (line) => { latest = JSON.parse(line); });
  };
  let server = null, gpu = '';
  const sensor = (Text, value) => ({ Text, Type: 'Temperature', Value: value.toFixed(1) + ' °C' });
  const serve = () => {
    server = http.createServer((q, s) => {
      if (q.url !== '/data.json' || latest?.cpu == null) { s.writeHead(q.url === '/data.json' ? 503 : 404); return s.end(); }
      s.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      s.end(JSON.stringify({ Text: 'Sensor', Children: [
        { Text: 'CPU', HardwareId: '/amdcpu/0', Children: [sensor('CPU Package', latest.cpu)] },
        // by the name Windows gives the card, so PhoneBox adds the hot spot to it instead of listing a second one
        ...(gpu && latest.gpuHotSpot != null ? [{ Text: gpu, HardwareId: '/gpu-amd/0', Children: [sensor('GPU Hot Spot', latest.gpuHotSpot)] }] : []),
      ] }));
    });
    server.on('error', (e) => ctx.log('sensores do PhoneBox: ' + e.message));
    server.listen(ctx.settings().libreHardwareMonitorPort || 8085, '127.0.0.1');
  };
  const home = (c) => c.pages.find((p) => p.id === 'home')?.widgets || [];
  return {
    name: 'temperatura', title: 'Temperaturas', every: 2000,
    async read() {
      if (!child) start();
      if (!server) serve();
      if (!gpu) gpu = (await (await ctx.phonebox('/api/state')).json()).pc?.gpus?.find((g) => g.vendor === 'amd')?.name || '';
      return latest;
    },
    settings(c) {
      c.shortcuts = c.shortcuts.filter((x) => x.id !== 'cpu-temp'); // of the separate program this replaces
      for (const w of home(c)) {
        const metric = w.type === 'stat' ? w.options?.metric : w.type === 'html' ? OURS.exec(w.options?.html)?.[1] : null;
        if (metric !== 'cpu' && metric !== 'gpu') continue;
        w.type = 'html';
        w.options = { html: `<!--temp-tile ${metric}-->` + ctx.html.replace('/*gpu*/false', String(metric === 'gpu')), swipe: true };
      }
    },
    unsettings(c) {
      for (const w of home(c)) {
        const metric = w.type === 'html' && OURS.exec(w.options?.html)?.[1];
        if (metric) { w.type = 'stat'; w.options = { metric }; }
      }
    },
  };
}
