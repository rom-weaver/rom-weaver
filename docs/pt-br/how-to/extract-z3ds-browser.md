# Converter Z3DS ou ZCCI em CCI online

Descompacte ROMs de Nintendo 3DS em formato `.z3ds` ou `.zcci` no navegador, sem enviar arquivos. Um dump de cartucho `.3ds` já é um `.cci`: basta trocar a extensão.

<!-- START doctoc -->
## Table of contents

- [Descompactar o arquivo de 3DS](#descompactar-o-arquivo-de-3ds)
- [Conferir o nome do arquivo](#conferir-o-nome-do-arquivo)
- [Se o emulador não abrir o arquivo](#se-o-emulador-n%C3%A3o-abrir-o-arquivo)
- [Conferir o resultado e o armazenamento](#conferir-o-resultado-e-o-armazenamento)

<!-- END doctoc -->

## Descompactar o arquivo de 3DS

1. Abra o [Extrair](https://rom-weaver.com/extract-files).
2. Adicione um arquivo `.z3ds`, `.zcci`, `.zcxi`, `.zcia` ou `.z3dsx` em **Arquivo**.
3. Aguarde até que **Arquivos** mostre o arquivo descompactado.
4. Mantenha esse arquivo selecionado e selecione **Baixar 1 arquivo**.
5. Salve o download antes de adicionar outro arquivo.

Mantenha a aba aberta até o download terminar. Se o arquivo estiver dentro de um ZIP ou 7z, você pode adicionar esse arquivo compactado.

## Conferir o nome do arquivo

| Arquivo compactado | Resultado |
| --- | --- |
| `.zcci` | `.cci` |
| `.zcxi` | `.cxi` |
| `.zcia` | `.cia` |
| `.z3dsx` | `.3dsx` |

Um `.z3ds` pode gerar um `.cci` quando contém uma imagem de cartucho. Renomear `.zcia` para `.z3ds` não converte um CIA em imagem de cartucho. Para isso, siga o guia [Converter CIA em CCI](../../how-to/convert-cia-to-cci-browser.md) (em inglês).

## Se o emulador não abrir o arquivo

A extração remove a compactação, mas não descriptografa a ROM. Verifique se o seu emulador precisa de uma cópia descriptografada.

Se a extração parar com um erro, o arquivo pode estar incompleto ou danificado. Compare o tamanho ou o checksum com a origem e copie o arquivo de novo.

## Conferir o resultado e o armazenamento

Se você guardou o arquivo original sem compactação, compare os dois com o [Checksum de arquivo](https://rom-weaver.com/file-checksum). Mantenha a cópia compactada até testar o resultado.

Reserve espaço para o arquivo descompactado e para o download. Para compactar de novo, siga o guia [Compactar 3DS em Z3DS](../../how-to/convert-to-z3ds-browser.md) (em inglês).
