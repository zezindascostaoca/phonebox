# Fluxo de áudio

Como usar a página e como ela funciona por dentro. Instalação e API: [LEIAME.md](LEIAME.md).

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
| "Carregando…" que não sai | Abra `instalar.cmd` de novo. Se não resolver, veja o `dados\log.txt` |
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

## Como cada ligação é feita

| Ligação | Como |
|---|---|
| App → primeira saída | O próprio Windows: saída escolhida para o app |
| App → outras saídas | `phonebox-native.exe` captura o som do app e o toca na outra saída |
| App sem saída | A sessão do app fica muda no Misturador de volume; se ele abrir o áudio de novo, é mudo outra vez |
| Entrada → app (uma) | O próprio Windows: entrada escolhida para o app |
| Entrada → app (várias) | O app grava de um cabo virtual só dele, e as entradas são copiadas para esse cabo |
| App sem entrada | O app vai para um cabo virtual mudo que ninguém mais usa |
| App que nunca gravou | A entrada fica escolhida e vale quando ele gravar. Ao remover, volta a ser a padrão do Windows |
| Entrada → primeira saída | "Escutar o dispositivo", do Windows |
| Entrada → outras saídas | `phonebox-native.exe` |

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

## O copiador (`phonebox-native.exe`)

Só é aberto quando existe uma cópia. Cada linha recebida é a lista completa do que deve tocar, separada por TAB:

```
origem|dispositivo de saída|ganho
```

A origem é `p:<número do processo>` (o app e os processos filhos) ou `c:<dispositivo de captura>`. Trabalha em 48 kHz,
estéreo, 32 bits. Mantém até 40 ms na saída. Se a fila de espera passa de 83 ms, descarta o mais antigo até sobrarem 20 ms. Se um dispositivo
some, tenta de novo a cada 2 segundos.

## `dados\audio-flow.json`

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

