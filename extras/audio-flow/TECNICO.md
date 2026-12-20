# Fluxo de áudio: documentação técnica

Para usar e instalar, veja o [README.md](README.md). Aqui está como ele funciona por dentro.

## Por que é um add-on e não um plugin oficial

Um plugin oficial do PhoneBox (API 1) só lê dados: não tem `phonebox.run()`, não chama atalhos e não executa programas.
Este widget precisa mudar o áudio do Windows, então usa o formato de add-on: um widget **Custom HTML**, um atalho e um
programa próprio no PC. Por isso ele não aparece em Configurações › Plugins.

## Caminho de um comando

```
toque no celular
  → widget.html        phonebox.run('audio-flow', número)
  → agente PhoneBox    POST /api/run/audio-flow?value=número
  → audio-flow.vbs     abre o Node.js sem janela
  → audio-flow.mjs     entrega o número pelo pipe \\.\pipe\phonebox-audio-flow e termina
  → audio-flow.mjs     o processo que já estava aberto executa
  → SoundVolumeView    muda o Windows   |   audio-flow-mix.exe copia o som
  → POST /api/push/audio-flow?ttl=60   o novo estado volta para a tela
```

Se ninguém atende no pipe, o processo que acabou de abrir assume esse papel e continua rodando.

## Arquivos

| Arquivo | Função |
|---|---|
| `widget.html` | A tela: blocos, setas, gestos, barra de volume e menus |
| `audio-flow.mjs` | O programa principal: lê o Windows, decide e executa as mudanças, envia o estado |
| `mix.cs` | Código do copiador de áudio (WASAPI, C# 5) |
| `audio-flow-mix.exe` | O copiador compilado na instalação; fica fora do git |
| `audio-flow.vbs` | Abre o programa principal sem janela de console |
| `settings.mjs` | Lê e grava as configurações do PhoneBox |
| `instalar-tudo.cmd` / `instalar-tudo.ps1` | Instala ou atualiza o PhoneBox oficial, os programas necessários e este add-on |
| `install.mjs` / `instalar.cmd` | Instala ou atualiza |
| `uninstall.mjs` / `desinstalar.cmd` | Remove |
| `audio-flow.test.mjs` | Testes da lógica |
| `state.json` | Ligações guardadas deste PC; fica fora do git |

## Formato dos comandos

O atalho do PhoneBox só aceita um número, então tudo vai dentro dele:

```
valor = op × 10.000.000.000 + de × 100.000 + para
```

`de` e `para` são os números dos blocos (1 a 99998), calculados do identificador do dispositivo ou do nome do programa.
São quase sempre os mesmos depois de reiniciar; só mudam se dois blocos caírem no mesmo número.

| op | Ação | `de` | `para` |
|---|---|---|---|
| 0 | Só acordar o programa | – | – |
| 1 | Ligar | entrada ou app | app ou saída |
| 2 | Remover a ligação | entrada ou app | app ou saída |
| 3 | Volume; a porcentagem vai nos milésimos (`,057` = 57%) | entrada ou app | app ou saída |
| 4 | Mudar a ordem: põe `de` acima de `para` | dispositivo | dispositivo, ou 0 = por último |
| 5 | Definir como padrão | dispositivo | 1 = reprodução/gravação, 2 = comunicação |
| 6 | Desativar no Windows | dispositivo | 0 |
| 7 | Ativar no Windows | dispositivo | 0 |

O atalho `audio-flow` aceita de 0 a 80000000000, em passos de 0,001.

Os comandos rodam um de cada vez, na ordem. Ao arrastar o volume chegam vários; os que já foram superados por um
valor mais novo da mesma ligação são pulados.

## Estado enviado para a tela

`POST http://127.0.0.1:<porta>/api/push/audio-flow?ttl=60`, com a porta lida de `%APPDATA%\PhoneBox\config.json`:

```json
{
  "in":   [{ "id": 1, "name": "Microfone", "sub": "Fuxi-H3", "def": true, "com": false }],
  "app":  [{ "id": 2, "name": "Discord" }],
  "out":  [{ "id": 3, "name": "Alto-falantes", "sub": "Fuxi-H3", "def": true, "com": true }],
  "more": [{ "id": 4, "name": "Digital", "sub": "S/PDIF", "k": "out" }],
  "edges": [[1, 2, 100, 1]],
  "msg": "Fuxi-H3 → Discord",
  "seq": 1700000000000
}
```

- `def` / `com`: padrão e padrão de comunicação.
- `more`: dispositivos desativados, mostrados no **+**.
- `edges`: `[de, para, volume, inteira]`. Volume `null` = indisponível agora. `inteira` 1 = o volume é o da entrada toda.
- `msg` e `seq`: a mensagem do rodapé. Um `seq` novo diz à tela que o comando terminou.

O programa confere o Windows a cada 3 segundos e só envia quando algo mudou, ou a cada 20 segundos para o estado não
vencer. Sem estado por 5 segundos, o widget chama o comando 0 (no máximo a cada 15 segundos) para abrir o programa de novo.

Para ver o estado atual:

```sh
curl http://127.0.0.1:<porta>/api/push
```

## Como cada ligação é feita

| Ligação | Como |
|---|---|
| App → primeira saída | O próprio Windows: saída escolhida para o app |
| App → outras saídas | `audio-flow-mix.exe` captura o som do app e o toca na outra saída |
| App sem saída | A sessão do app fica muda no Misturador de volume; se ele abrir o áudio de novo, é mudo outra vez |
| Entrada → app (uma) | O próprio Windows: entrada escolhida para o app |
| Entrada → app (várias) | O app grava de um cabo virtual só dele, e as entradas são copiadas para esse cabo |
| App sem entrada | O app vai para um cabo virtual mudo que ninguém mais usa |
| App que nunca gravou | A entrada fica escolhida e vale quando ele gravar. Ao remover, volta a ser a padrão do Windows |
| Entrada → primeira saída | "Escutar o dispositivo", do Windows |
| Entrada → outras saídas | `audio-flow-mix.exe` |

Regras que evitam som no lugar errado:

- O cabo de um app com várias entradas nunca é dividido com outro app, porque um ouviria o que é do outro.
- Um cabo só é usado se ninguém grava dele, ele não é a entrada padrão e não está em "Escutar o dispositivo".
- Um cabo não pode ser ligado na própria saída (o som voltaria para ele mesmo).
- Quando sobra uma só entrada, o app volta a gravar direto dela e o cabo fica livre.
- Um dispositivo que leva a entrada de um app não pode ser desativado.

### Volume

- **App → saída:** o volume da sessão do app no Windows. É só daquela ligação.
- **Entrada → app:** o volume da entrada inteira. O Windows não tem um por app, e o widget avisa isso na barra.
- **Cópias:** volume próprio. O som do app é capturado já com o volume dele, então a cópia compensa a diferença
  (`volume da cópia ÷ volume do app`).
- Enquanto um app tiver cópias, o volume principal dele não desce de 1%: em 0% não haveria som para copiar.

## O copiador (`audio-flow-mix.exe`)

Só é aberto quando existe uma cópia. Cada linha recebida é a lista completa do que deve tocar, separada por TAB:

```
origem|dispositivo de saída|ganho
```

A origem é `p:<número do processo>` (o app e os processos filhos) ou `c:<dispositivo de captura>`. Trabalha em 48 kHz,
estéreo, 32 bits. Mantém até 40 ms na saída. Se a fila de espera passa de 83 ms, descarta o mais antigo até sobrarem 20 ms. Se um dispositivo
some, tenta de novo a cada 2 segundos.

## `state.json`

Só o que o Windows não consegue guardar. Os textos longos são os identificadores dos dispositivos no Windows.

| Campo | Conteúdo |
|---|---|
| `off` | Pares `app\|dispositivo` que devem ficar mudos |
| `outs` | Saída escolhida para cada app |
| `mics` | Entrada escolhida para cada app |
| `bus` | Cabo virtual que cada app usa para receber várias entradas |
| `copies` | Cópias: `from`, `to`, `via` (a saída que alimenta o cabo) e `vol` |
| `order` | Ordem dos blocos na tela |

Apagar este arquivo com o programa fechado esquece essas escolhas, mas não tira o mudo que já está no Windows. Para
desfazer tudo, use `desinstalar.cmd`, que precisa dele.

## Comandos usados no Windows

Do SoundVolumeView: `/sjson` (com `/ShowDisabledDevices`), `/SetAppDefault`, `/SetDefault`, `/SetVolume`, `/Mute`, `/Unmute`, `/Enable`, `/Disable`,
`/SetPlaybackThroughDevice` e `/SetListenToThisDevice`. Do Windows: `reg query`, para ler "Escutar o dispositivo".

O add-on não injeta nada em outros programas nem instala drivers.

## O que a instalação muda no PhoneBox

1. Compila `mix.cs` se o `.exe` não existir ou estiver mais velho que o código.
2. Cria ou atualiza o atalho `audio-flow`, com o caminho completo desta pasta e do Node.js.
3. Atualiza o HTML do widget `audio-flow` onde ele estiver. Se não houver nenhum, cria a página **Fluxo de áudio**.
4. Reinicia o programa.

As mudanças passam por `GET` e `PUT /api/settings` com `X-Config-Version`. Se outra pessoa salvar ao mesmo tempo, o
PhoneBox recusa e nada é sobrescrito; basta instalar de novo.

## Alterar e testar

```sh
node audio-flow.test.mjs   # responde "ok"; não mexe no áudio
node install.mjs           # aplica mudanças em qualquer arquivo e reinicia o programa
```

O `audio-flow.mjs` não grava log. As falhas aparecem no rodapé do widget, em `msg`.

## Limites conhecidos

- O áudio é conferido a cada 3 segundos, então uma mudança feita fora do widget demora até isso para aparecer.
- Apps são identificados pelo nome do `.exe`: duas janelas ou dois programas com o mesmo nome são um bloco só.
- Se um app toca por um processo e também por um processo filho, a cópia pode sair dobrada.
- As cópias não corrigem a diferença entre os relógios dos dispositivos: descartam um pedacinho de som quando a fila enche.
- O SoundVolumeView só é procurado na pasta do WinGet.
- Só cabos da VB-Audio são reconhecidos como cabo virtual.

## Consumo medido

Windows 11, sem cópias tocando: Node.js 0,4% de um núcleo e 67 MB; SoundVolumeView cerca de 2% de um núcleo;
copiador parado 0% e 27 MB.
