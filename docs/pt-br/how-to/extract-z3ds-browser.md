# Converter Z3DS ou ZCCI em CCI online

Para cartuchos, troque `.3ds` por `.cci` ou vice-versa. [Converta um `.cia` descriptografado em `.cci`](../../how-to/convert-cia-to-cci-browser.md) (em inglês). Descompacte `.z3ds` ou `.zcci` aqui sem enviar arquivos.

<!-- START doctoc -->
## Table of contents

- [Descompactar o arquivo de 3DS](#descompactar-o-arquivo-de-3ds)
- [Testar com um cartucho de prática](#testar-com-um-cartucho-de-pr%C3%A1tica)
- [Conferir o nome do arquivo](#conferir-o-nome-do-arquivo)
- [Se a conversão falhar](#se-a-convers%C3%A3o-falhar)
- [Se o emulador não abrir o arquivo](#se-o-emulador-n%C3%A3o-abrir-o-arquivo)
- [Conferir o resultado e o armazenamento](#conferir-o-resultado-e-o-armazenamento)

<!-- END doctoc -->

## Descompactar o arquivo de 3DS

1. Abra o [Extrair](https://rom-weaver.com/extract-files).
2. Adicione um arquivo `.z3ds`, `.zcci`, `.zcxi`, `.zcia` ou `.z3dsx` em **Arquivo**, escolha-o com **Escolher um arquivo Z3DS** nesta página ou solte-o aqui para abrir o Extrair com ele.
3. Aguarde até que **Arquivos** mostre o arquivo descompactado.
4. Mantenha esse arquivo selecionado e selecione **Baixar 1 arquivo**.
5. Salve o download antes de adicionar outro arquivo.

Mantenha a aba aberta até o download terminar. Se o arquivo estiver dentro de um ZIP ou 7z, você pode adicionar esse arquivo compactado.

## Testar com um cartucho de prática

Salve o arquivo [practice-cartridge.zcci](../../samples/practice-discs/practice-cartridge.zcci) e adicione-o ao Extrair. Esse arquivo de 484 bytes é uma imagem sintética de cartucho, não um jogo. Um emulador não consegue iniciá-lo.

O Extrair gera `practice-cartridge.cci`, com 1.048.576 bytes. O SHA-1 dele no [Checksum de arquivo](https://rom-weaver.com/file-checksum) é `71a452b2343241da261b0efb08603f1a9b1e3c1c`.

## Conferir o nome do arquivo

| Arquivo compactado | Resultado |
| --- | --- |
| `.zcci` | `.cci` |
| `.zcxi` | `.cxi` |
| `.zcia` | `.cia` |
| `.z3dsx` | `.3dsx` |

Um `.z3ds` pode gerar um `.cci` quando contém uma imagem de cartucho. Renomear `.zcia` para `.z3ds` não converte um CIA em imagem de cartucho. Para isso, siga o guia [Converter CIA em CCI](../../how-to/convert-cia-to-cci-browser.md) (em inglês).

## Se a conversão falhar

| O que aparece | O que fazer |
| --- | --- |
| **não é um arquivo compactado nem uma imagem de disco que o Extrair consiga abrir** | O conteúdo não é Z3DS, seja qual for o nome. Obtenha de novo o arquivo compactado original. |
| A extração para com um erro | O arquivo está incompleto ou danificado. Compare o tamanho ou o checksum com a origem e copie ou baixe o arquivo de novo. |

## Se o emulador não abrir o arquivo

A extração remove a compactação, mas não descriptografa a ROM. Verifique se o seu emulador precisa de uma cópia descriptografada.

## Conferir o resultado e o armazenamento

Se você guardou o arquivo original sem compactação, compare os dois com o [Checksum de arquivo](https://rom-weaver.com/file-checksum). Mantenha a cópia compactada até testar o resultado.

Reserve espaço para o arquivo descompactado e para o download. Para aplicar um patch, você não precisa extrair antes: [aplique-o na ROM de 3DS](../../how-to/patch-3ds-roms-browser.md) (em inglês) como ela está.

Para compactar de novo, siga o guia [Compactar 3DS em Z3DS](../../how-to/convert-to-z3ds-browser.md) (em inglês).
