# Converter CHD em ISO, BIN/CUE ou GDI online

Descompacte um arquivo de disco CHD em ISO, BIN/CUE ou GDI direto no navegador, sem envios nem conta. Os arquivos ficam no seu dispositivo.

DVDs geram ISO. CDs geram BIN/CUE. GD-ROMs de Dreamcast geram BIN/CUE por padrão, ou GDI quando **Dividir BIN por faixa** está ativado.

<!-- START doctoc -->
## Table of contents

- [Extrair o disco](#extrair-o-disco)
- [Baixar os arquivos do disco](#baixar-os-arquivos-do-disco)
- [Se a conversão falhar](#se-a-convers%C3%A3o-falhar)
- [Conferir o resultado e o armazenamento](#conferir-o-resultado-e-o-armazenamento)

<!-- END doctoc -->

## Extrair o disco

Para começar aqui mesmo, selecione **Escolher um arquivo CHD ou RVZ** nesta página ou solte seu arquivo `.chd` na página.

1. Ou abra o [Extrair](https://rom-weaver.com/extract-files) e adicione um arquivo `.chd` em **Arquivo**.
2. Aguarde até que os arquivos descompactados apareçam em **Arquivos**. Um CD ou GD-ROM sai como um arquivo `.bin` e um `.cue` por padrão.
3. Para CDs com várias trilhas ou GD-ROMs de Dreamcast, **Opções** aparece em **Arquivos** com **Dividir BIN por faixa**. Deixe desativado para a maioria dos emuladores de CD, ou ative se a sua ferramenta ou emulador de Dreamcast precisar de um `.bin` por trilha (ou trilhas `.gdi`).

O Extrair processa uma imagem de disco por vez. Você pode cancelar pela barra de progresso e selecionar **Extrair novamente** para rodar de novo com outro layout de trilhas.

## Baixar os arquivos do disco

Todos os arquivos descompactados vêm selecionados por padrão.

1. Para um DVD (um arquivo `.iso`), selecione **Baixar 1 arquivo**.
2. Para um CD ou GD-ROM, mantenha a folha `.cue` ou `.gdi` e todos os arquivos de trilha selecionados e selecione o botão de download em ZIP (como **Baixar 2 arquivos como ZIP**).
3. Quando o ZIP terminar, o navegador o salva. Se não for salvo, selecione **Baixar `<nome>.zip`**.
4. Descompacte o arquivo baixado antes de abrir o disco.
5. Abra o arquivo `.iso`, `.cue` ou `.gdi` no seu emulador (não um arquivo de trilha `.bin`).

Mantenha a folha `.cue` ou `.gdi` e os arquivos de trilha na mesma pasta com os nomes originais. Nem todo CHD pode virar ISO, e renomear um arquivo `.bin` para `.iso` não funciona.

## Se a conversão falhar

| O que aparece | O que fazer |
| --- | --- |
| **não é um arquivo compactado nem uma imagem de disco que o Extrair consiga abrir** | O arquivo não é um CHD válido por dentro, seja qual for o nome dele. Baixe ou copie o `.chd` original de novo. |
| O CHD não abre | O arquivo costuma estar incompleto. Compare o tamanho ou o checksum (impressão digital) com a origem e copie ou baixe o arquivo de novo. |
| Você esperava uma ISO, mas recebeu BIN/CUE | O CHD contém um jogo de CD, não um DVD. Abra o arquivo `.cue` no seu emulador. |
| A página fica sem memória ou espaço de armazenamento | Feche outras abas pesadas e libere espaço em disco, ou use a [extração nativa](../../how-to/work-with-archives.md#extract-a-chd) (em inglês). |

## Conferir o resultado e o armazenamento

Deixe espaço livre suficiente no seu dispositivo para o disco descompactado, o espaço de trabalho do navegador e o download salvo. Os limites de armazenamento do navegador e a memória variam por dispositivo, e você deve manter esta aba aberta até o download terminar. Para erros repetidos de memória ou armazenamento, use a [extração nativa](../../how-to/work-with-archives.md#extract-a-chd) (em inglês).

Antes de apagar o `.chd`, confira se todas as trilhas estão presentes e teste o disco descompactado no seu emulador. Para testar primeiro com um CHD pequeno de prática, siga o [tutorial do disco sintético](../../tutorials/patch-compressed-disc.md) (em inglês).

Você não precisa descompactar um CHD de PS2 só para aplicar um patch. [Aplique o patch no jogo de PS2](../../how-to/patch-ps2-games-browser.md) (em inglês) direto como CHD.

Para compactar o disco de novo, use o [conversor de CHD](convert-to-chd-browser.md) ou siga [Converter BIN/CUE em CHD](convert-to-chd-browser.md#converter-um-disco-bincue-em-chd). Para outros arquivos compactados, siga [Extrair arquivos](../../how-to/extract-files-browser.md) (em inglês).
