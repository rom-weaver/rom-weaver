# Converter 3DS em Z3DS e ZCCI online

Compacte arquivos `.3ds`, `.cci`, `.cxi`, `.cia`, `.3dsx` ou `.app` no navegador com este conversor de Z3DS. Os arquivos ficam no seu dispositivo.

<!-- START doctoc -->
## Table of contents

- [Adicionar o arquivo de Nintendo 3DS](#adicionar-o-arquivo-de-nintendo-3ds)
- [Criar o arquivo compactado](#criar-o-arquivo-compactado)
- [Testar com um cartucho de prática](#testar-com-um-cartucho-de-pr%C3%A1tica)
- [Se a conversão falhar](#se-a-convers%C3%A3o-falhar)
- [Conferir o resultado](#conferir-o-resultado)

<!-- END doctoc -->

## Adicionar o arquivo de Nintendo 3DS

1. Abra o [Compactar](https://rom-weaver.com/compress-files).
2. Adicione um arquivo `.3ds`, `.cci`, `.cxi`, `.cia`, `.3dsx` ou `.app` em **Entradas**, escolha-o com **Escolher um arquivo de Nintendo 3DS** nesta página ou solte-o aqui para abrir o Compactar com ele.
3. Remova outros arquivos antes de escolher o formato de saída.

Para uma ROM dentro de um ZIP, 7z ou outro arquivo 3DS já compactado, adicione esse arquivo ao Compactar. Selecione a ROM e escolha **Adicionar 1 arquivo**.

## Criar o arquivo compactado

1. Em **Saída**, escolha **Z3DS**.
2. Digite o nome do arquivo de saída sem a extensão.
3. Mantenha o nível de compactação padrão ou abra **Opções** para alterá-lo.
4. Selecione **Compactar e baixar** e aguarde o resultado.
5. O arquivo compactado é baixado quando fica pronto. Se não for salvo, selecione **Baixar**.

A opção Z3DS cobre todos os subtipos de 3DS compatíveis. Por exemplo, um arquivo `.cia` gera `.zcia`, enquanto `.3dsx` gera `.z3dsx`.

Mantenha a extensão atribuída pelo Compactar. A [referência de nomes do Z3DS](../../reference/formats.md#z3ds-filename-variants) (em inglês) lista cada correspondência.

Se Z3DS não aparecer, verifique a extensão de entrada e deixe apenas um arquivo em **Entradas**. Alterar a extensão não converte o conteúdo, e a compactação Z3DS falha para um arquivo que não tenha conteúdo de 3DS.

## Testar com um cartucho de prática

Extraia [practice-cartridge.zcci](../../samples/practice-discs/practice-cartridge.zcci) para obter `practice-cartridge.cci`, uma imagem sintética de cartucho com 1048576 bytes. Adicione-a ao Compactar e escolha **Z3DS**. A saída é `practice-cartridge.zcci`.

Extraia o novo arquivo e confira a CCI de novo. O SHA-1 é `71a452b2343241da261b0efb08603f1a9b1e3c1c` nas duas vezes, porque o Z3DS não perde dados.

## Se a conversão falhar

| O que aparece | O que fazer |
| --- | --- |
| **Z3DS** está ausente em **Saída** | Deixe um arquivo em **Entradas** e confira se a extensão está na [lista acima](#adicionar-o-arquivo-de-nintendo-3ds). |
| A compactação falha | O arquivo não tem conteúdo de 3DS, seja qual for o nome. Obtenha o arquivo original de novo. |
| Falta memória ou espaço de armazenamento | Feche outras abas pesadas e libere espaço em disco, ou use a [compactação nativa](../../how-to/work-with-archives.md#compress-a-rom-or-disc-image-instead) (em inglês). |

## Conferir o resultado

Teste o arquivo compactado em um emulador compatível com o subtipo Z3DS dele. Mantenha o original até conferir o resultado.

Para conferir os bytes descompactados, [extraia o arquivo compactado](extract-z3ds-browser.md). Compare o checksum dele com o do original em [Checksum de arquivo](https://rom-weaver.com/file-checksum).

Reserve espaço livre para o original e a saída compactada. A compactação não descriptografa a ROM nem converte um pacote CIA em imagem de cartucho. Para isso, siga [Converter CIA em CCI](convert-cia-to-cci-browser.md).

Para modificar antes o jogo, [aplique um patch na ROM de 3DS](../../how-to/patch-3ds-roms-browser.md) (em inglês); o Aplicar pode salvá-la compactada.

[Escolher um formato de compactação](../../explanation/compression-formats.md#3ds-rom-compression-z3ds) (em inglês) explica a compatibilidade do Z3DS. Para discos de GameCube e Wii, use [Converter ISO em RVZ](convert-to-rvz-browser.md).
