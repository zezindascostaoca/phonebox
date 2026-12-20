# PhoneBox Extras

Um programa só, `phonebox-extras.exe`, que roda **módulos**: partes que leem ou controlam algo no PC, aparecem no painel do
PhoneBox e respondem numa API.

| Módulo | O que faz |
|---|---|
| `audio-flow` | Página **Fluxo de áudio**: liga entradas, aplicativos e saídas. Veja [AUDIO.md](AUDIO.md) |
| `temperatura` | Temperatura da CPU e hotspot da GPU nas caixinhas da tela de início e em todo o PhoneBox |
| os seus | Um arquivo `.mjs` na pasta `modulos` |

## Instalar

Abra `instalar-tudo.cmd`. Basta esse arquivo: ele baixa e instala o PhoneBox oficial, o SoundVolumeView e o PhoneBox Extras em
`%LOCALAPPDATA%\PhoneBox\extras`. Abrir de novo atualiza ou conserta. As configurações, as ligações e os seus módulos ficam, e o
PhoneBox continua recebendo as atualizações oficiais.

Para instalar só o PhoneBox Extras, extraia o `phonebox-extras.zip` da
[página de versões](https://github.com/zezindascostaoca/phonebox/releases) numa pasta definitiva e, com o PhoneBox aberto, abra
`instalar.cmd`.

Testado com o PhoneBox 0.11.8 no Windows 11. O programa não tem assinatura digital, então o Windows pode avisar ao abrir. Nada é
enviado para fora do computador.

## Pasta

| Item | Função |
|---|---|
| `phonebox-extras.exe` | O programa. Não precisa do Node.js instalado |
| `instalar-tudo.cmd` | Instala ou atualiza o PhoneBox e o PhoneBox Extras |
| `instalar.cmd` | Coloca tudo no PhoneBox e inicia. Abra de novo sempre que adicionar ou mudar um módulo |
| `desinstalar.cmd` | Tira tudo do PhoneBox |
| `modulos\` | Os seus módulos. Arquivos que começam com `_` ficam desligados |
| `dados\` | Escolhas salvas, `log.txt` e o `phonebox-native.exe`, que o programa tira de dentro de si |
| `fonte\` | Código-fonte. `node build.mjs` refaz o exe (precisa do Node.js 22 e de internet, com o programa parado) |

O módulo de áudio precisa do SoundVolumeView: `winget install NirSoft.SoundVolumeView`.

O painel abre o programa sozinho. Um minuto depois de o PhoneBox fechar, ele se encerra, a não ser que esteja copiando áudio.

## Adicionar um módulo

1. Na pasta `modulos`, copie `_exemplo.mjs` com outro nome, sem o `_` no começo.
2. Mude o que ele faz.
3. Abra `instalar.cmd`. Ele mostra `OK` ou o erro de cada módulo.

```js
export default function nome(ctx) {
  return {
    name: 'nome',                     // letras minúsculas, números e hífen
    every: 5000,                      // de quanto em quanto tempo ler, em milissegundos
    read: async () => ({ valor: 1 }), // vai para o painel e para a API
  };
}
```

| Campo | Função |
|---|---|
| `name` | Obrigatório. Nome na API e nos dados do painel |
| `title`, `icon`, `color` | Como aparece no painel |
| `every`, `read()` | Leitura periódica; o mínimo é 500 ms |
| `command(valor)` | Recebe um número do painel ou um objeto JSON da API. O texto devolvido é a resposta |
| `value: { min, max, step }` | Cria o atalho que o painel usa para mandar números |
| `page: { html }` | Cria uma página no painel |
| `settings(c)`, `unsettings(c)` | Mudam as configurações do PhoneBox ao instalar e desfazem ao remover |
| `busy()` | `true` impede o programa de se encerrar |
| `undo()` | Desfaz no Windows o que o módulo mudou, ao remover |

O `ctx` tem `push(dados)`, que manda na hora, `phonebox(caminho, método, dados)`, que chama a API do PhoneBox, `settings()`, com as
configurações dele, `log(texto)`, `data` (pasta para guardar arquivos) e `folder` (a pasta `modulos`).

Na página, os dados chegam por `phonebox.on('push', (p) => p['nome']?.data)`, e os comandos saem por `phonebox.run('nome', 1)`.

**Cuidado:** um módulo roda com as suas permissões do Windows. Só use módulos em que você confia. Um módulo que trava num laço
sem fim trava os outros, porque todos rodam no mesmo programa.

## API do PhoneBox

Tudo passa pela API do próprio PhoneBox, no endereço que ela já usa (neste PC, `http://127.0.0.1:8770`):

| Pedido | O que faz |
|---|---|
| `GET /api/push/extras` | Lista os módulos |
| `GET /api/push/<módulo>` | Dados de um módulo, em `data` |
| `POST /api/push/extras-comando` | Manda um comando: `{"modulo": "...", ...}` |
| `GET /api/push/extras-resposta` | Resultado do último comando, com o `id` que você mandou |
| `POST /api/run/<módulo>?value=<número>` | Manda um número, como o painel faz |
| `GET /api/state` | Temperatura da CPU em `pc.cpuTemp` e hotspot em `pc.gpu.hotSpot` |

```powershell
Invoke-RestMethod http://127.0.0.1:8770/api/push/extras-comando -Method Post -ContentType application/json -Body '{"id":1,"modulo":"audio-flow","acao":"volume","de":"Discord","para":"Headphones","volume":50}'
Invoke-RestMethod http://127.0.0.1:8770/api/push/extras-resposta
```

O comando é pego em até meio segundo. Espere a resposta antes de mandar outro: dois seguidos deixam só o último. Para um módulo
que recebe número, use `{"modulo": "contador", "valor": 5}`.

**Com o Wi-Fi do PhoneBox ligado**, quem tiver a **chave de webhook** também pode mandar esses comandos pela rede.

As temperaturas entram no PhoneBox pelo lugar do LibreHardwareMonitor (porta 8085). Por isso as configurações dele podem dizer
que o LibreHardwareMonitor está conectado. Se você abrir o verdadeiro antes deste programa, vale o verdadeiro.

## API direta

`http://127.0.0.1:8772`, com a resposta na mesma chamada. Só para programas deste computador; páginas da internet são recusadas.

| Pedido | Resposta |
|---|---|
| `GET /api` | Todos os módulos, com os dados e o último erro de cada um |
| `GET /api/<módulo>` | Um módulo |
| `POST /api/<módulo>` | Manda um comando, em JSON |

Uma falha volta como `{"erro": "..."}`, com código 400, 403, 404, 405 ou 413.

### Comandos do áudio

Valem nas duas APIs. Na do PhoneBox, junte `"modulo": "audio-flow"`.

`{"acao", "de", "para", "volume"}`. `de` e `para` são o nome ou o número do bloco, como em `GET /api/audio-flow`.

| `acao` | Precisa de |
|---|---|
| `ligar`, `remover` | `de`, `para` |
| `volume` | `de`, `para`, `volume` (0 a 100) |
| `padrao`, `comunicacao` | `de` |
| `desativar`, `ativar` | `de` |

No PowerShell:

```powershell
Invoke-RestMethod http://127.0.0.1:8772/api/temperatura
Invoke-RestMethod http://127.0.0.1:8772/api/audio-flow -Method Post -Body '{"acao":"volume","de":"Discord","para":"Headphones","volume":50}'
```
