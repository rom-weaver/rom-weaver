# Converter RVZ em ISO online

Converta uma imagem de disco RVZ de GameCube ou Wii para ISO localmente no navegador, sem instalar o Dolphin. Use este conversor sem enviar o seu disco.

<!-- START doctoc -->
## Table of contents

- [Extrair a ISO](#extrair-a-iso)
- [Testar com um disco de prática](#testar-com-um-disco-de-pr%C3%A1tica)
- [Se a conversão falhar](#se-a-convers%C3%A3o-falhar)
- [Conferir a compatibilidade e o armazenamento](#conferir-a-compatibilidade-e-o-armazenamento)

<!-- END doctoc -->

## Extrair a ISO

1. Abra o [Extrair](https://rom-weaver.com/extract-files).
2. Adicione um arquivo `.rvz` em **Arquivo**. Você também pode escolhê-lo com **Escolher um arquivo CHD ou RVZ** nesta página. Ou solte-o aqui para abrir o Extrair com ele.
3. Aguarde até que **Arquivos** mostre `game.iso`, usando o nome do seu RVZ como base.
4. Mantenha a ISO selecionada.
5. Selecione **Baixar 1 arquivo**.
6. Salve o arquivo `.iso`.

O Extrair aceita um arquivo compactado ou uma imagem de disco por vez. Adicione outro arquivo só depois que o download terminar.

## Testar com um disco de prática

Salve o arquivo [practice-disc.rvz](../../samples/practice-discs/practice-disc.rvz) e adicione-o ao Extrair. Esse arquivo de 2.728 bytes é uma imagem sintética de GameCube, não um jogo. Um emulador não consegue iniciá-lo.

O Extrair gera `practice-disc.iso`, com 1.048.576 bytes. O SHA-1 dela no [Checksum de arquivo](https://rom-weaver.com/file-checksum) é `cdb3b5b9a22d56bb13987dbb408ef961a19b9761`.

## Se a conversão falhar

| O que aparece | O que fazer |
| --- | --- |
| **não é um arquivo compactado nem uma imagem de disco que o Extrair consiga abrir** | O conteúdo não é RVZ, seja qual for o nome. Obtenha de novo o `.rvz` original. |
| A extração para no meio com um erro | O RVZ está incompleto ou danificado. Compare o tamanho ou o checksum com a origem e copie ou baixe o arquivo de novo. |
| Falta memória ou espaço de armazenamento | Feche outras abas pesadas e libere espaço em disco, ou use a [extração nativa](../../how-to/work-with-archives.md#extract-an-iso-from-rvz) (em inglês). |

## Conferir a compatibilidade e o armazenamento

O RVZ guarda os dados de discos de GameCube e Wii de forma eficiente. A ISO é compatível com mais ferramentas, mas costuma ocupar mais espaço.

Considere o espaço da ISO descompactada, do armazenamento de trabalho do navegador e do download salvo, e não só o tamanho do RVZ. Memória, cota do navegador e espaço livre em disco variam; não há tamanho máximo de arquivo garantido. Mantenha a aba aberta até o download terminar.

Por exemplo, `meu-disco.rvz` gera `meu-disco.iso`. Se você guardou a ISO original, compare o checksum dela com o da ISO extraída. Use o [Checksum de arquivo](https://rom-weaver.com/file-checksum). Não compare com o hash do RVZ. Mantenha o RVZ até testar a ISO.

Para outros arquivos, use o guia [Extrair arquivos](../../how-to/extract-files-browser.md) (em inglês). Todo o processamento acontece no seu dispositivo; nenhum arquivo é enviado.

Para aplicar um patch, você não precisa extrair a ISO antes. [Aplique-o no disco de GameCube ou Wii](../../how-to/patch-gamecube-wii-games-browser.md) (em inglês) em RVZ.

Para compactar a ISO de novo, siga o guia [Converter ISO em RVZ](convert-to-rvz-browser.md).
