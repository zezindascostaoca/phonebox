// Módulo de exemplo: um contador. Para usar, copie este arquivo sem o "_" no começo (por exemplo contador.mjs)
// e abra instalar.cmd. Arquivos que começam com "_" ficam desligados.
export default function contador(ctx) {
  let total = 0;
  return {
    name: 'contador', // letras minúsculas, números e hífen; é o nome na API e nos dados do painel
    title: 'Contador', icon: '🔢', color: '#7c3aed',

    // lido de tempos em tempos (em milissegundos) e mandado para o painel
    every: 5000,
    read: () => ({ total }),

    // opcional: aceita comandos, um número do painel ou um objeto JSON da API
    value: { min: 0, max: 100, step: 1 }, // cria o atalho que o painel usa
    async command(value) {
      total += typeof value === 'number' ? value : Number(value.somar) || 0;
      await ctx.push({ total }); // manda já, sem esperar a próxima leitura
      return 'Total: ' + total;
    },

    // opcional: cria uma página no painel
    page: { html: `
      <body style="display:grid;place-content:center;text-align:center">
      <div id="n" style="font-size:30vh">0</div>
      <button style="font-size:8vh;padding:2vh 6vw" onclick="phonebox.run('contador', 1)">+1</button>
      <script>phonebox.on('push', (p) => { if (p.contador) n.textContent = p.contador.data.total })</script>` },
  };
}
