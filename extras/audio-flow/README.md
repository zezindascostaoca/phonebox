# Fluxo de áudio para o PhoneBox

Add-on para Windows: liga entradas, aplicativos e saídas de áudio arrastando setas no celular.

Testado com o PhoneBox 0.11.8 no Windows 11. Como funciona por dentro: [TECNICO.md](TECNICO.md).

## Instalar tudo de uma vez

Abra `instalar-tudo.cmd`. Basta esse arquivo: ele baixa e instala o PhoneBox oficial, o Node.js, o SoundVolumeView e o
Fluxo de áudio, e pula o Node.js e o SoundVolumeView se já existirem. Abrir de novo atualiza ou conserta; as configurações
e as ligações são mantidas. O PhoneBox fecha e abre durante a instalação.

O PhoneBox continua sendo o oficial, baixado do projeto original, e recebe as atualizações dele normalmente.

## Instalar só o Fluxo de áudio

1. Instale o Node.js 22 ou mais novo: https://nodejs.org
2. Instale o SoundVolumeView: `winget install NirSoft.SoundVolumeView`
3. Copie esta pasta (`extras/audio-flow`) para um lugar definitivo, por exemplo `%LOCALAPPDATA%\PhoneBox\audio-flow`.
4. Com o PhoneBox aberto, abra `instalar.cmd`.

A página **Fluxo de áudio** aparece no painel. Você pode mover o widget para outra página ou mudar o tamanho; uma
atualização respeita isso.

Um **cabo virtual da VB-Audio** é opcional. Ele só é necessário para ligar várias entradas num app, ou deixar sem
entrada um app que está gravando. Cada app nessa situação usa um cabo só dele.

**Atualizar:** copie por cima e abra `instalar.cmd` de novo. Faça o mesmo se mudar a pasta de lugar ou trocar a versão do Node.js.

## A tela

| Coluna | Cor | O que mostra |
|---|---|---|
| Entradas | laranja | Microfones e cabos virtuais |
| Aplicativos | roxo | Programas com áudio aberto |
| Saídas | verde-água | Fones, caixas, monitores e cabos virtuais |

Cada seta é um caminho do som, da esquerda para a direita. Embaixo do nome aparecem **padrão** e **comunicação** quando o
dispositivo é o padrão do Windows. O rodapé mostra o resultado de cada ação.

## Usar

| Gesto | O que faz |
|---|---|
| Arrastar de um bloco até outro | Liga os dois |
| Tocar numa seta | Abre a barra de volume e o **✕**, que remove a ligação |
| Segurar uma entrada ou saída | Abre as opções do dispositivo |
| Segurar e arrastar | Muda a ordem na coluna |
| **+**, no canto de cima | Mostra os dispositivos desativados, para ativar de novo |

Dá para ligar:

- **entrada → app:** o app grava dessa entrada. Funciona mesmo se ele não estiver gravando: vale quando ele gravar.
- **app → saída:** o app toca nessa saída.
- **entrada → saída:** você ouve a entrada direto na saída.

Qualquer bloco pode ter várias ligações, ou nenhuma. Um app sem saída fica mudo; sem entrada, grava silêncio.

### Opções de uma entrada ou saída

- **Padrão:** a que os programas usam quando ninguém escolheu outra.
- **Padrão de comunicação:** a que os programas de chamada usam.
- **Remover:** desativa o dispositivo no Windows, para todos os programas. Use o **+** para trazer de volta.

Um dispositivo novo aparece sozinho quando você o conecta.

### Volume

- Na seta **app → saída**, muda só aquela ligação.
- Na seta **entrada → app**, muda a entrada inteira, para todos os programas. A barra avisa.
- Se um app toca em várias saídas, cada seta tem o seu volume.

## Exemplos

- **Ouvir o navegador no fone e na caixa:** arraste o navegador até o fone e depois até a caixa.
- **Mandar música para o Discord junto com o microfone:** arraste o app de música até a saída de um cabo virtual e ligue
  a entrada desse cabo no Discord. Deixe o microfone ligado no Discord também: ele é copiado para o mesmo cabo, então
  um cabo basta, desde que nenhum outro programa grave dele.
- **Silenciar o microfone só num app:** toque na seta do microfone para o app e remova.

## Problemas

| O que aparece | O que fazer |
|---|---|
| "Carregando…" que não sai | Abra `instalar.cmd` de novo. Se não resolver, rode `node audio-flow.mjs 0` na pasta e veja o erro |
| "O PC não respondeu" | Espere alguns segundos e tente de novo |
| "precisa de um cabo virtual livre" | Remova as ligações de um cabo, ou instale mais um da VB-Audio |
| "Isso faria o som voltar para ele mesmo" | Um cabo não pode ser ligado nele próprio; escolha outra saída |
| "salvo, vale quando o app abrir o áudio de novo" | Pause e toque de novo, ou reabra o app |
| "vale quando o app usar uma entrada" | Normal: o app não está gravando agora |
| "está levando a entrada de … mude as ligações dele antes" | Remova as ligações extras daquele app e tente de novo |
| "dispositivo em uso por outro programa" | Feche o programa que usa o dispositivo em modo exclusivo |
| "Volume indisponível agora" | O app está parado nessa ligação; a barra volta quando ele tocar |
| "o Windows não deixou" | Ative ou desative o dispositivo nas configurações de som do Windows |
| Um app não aparece | Faça o app tocar algum som |

## Remover

Abra `desinstalar.cmd`, com o PhoneBox aberto, e depois apague a pasta.

- **É desfeito:** a página, o atalho, os apps que o widget deixou mudos e as entradas trocadas por cabos virtuais.
- **Fica como está no Windows:** volumes, saídas escolhidas, "Escutar o dispositivo" e dispositivos desativados.

## O que faz no computador

- Um processo do Node.js confere o áudio do Windows a cada 3 segundos enquanto o PhoneBox está aberto.
- `audio-flow-mix.exe` copia o som das ligações extras. É compilado de `mix.cs` na instalação, pelo compilador do Windows.
- As ligações ficam em `state.json`, nesta pasta.
- Não envia nada para fora: só fala com o PhoneBox em `127.0.0.1`. Não grava áudio em arquivo.
