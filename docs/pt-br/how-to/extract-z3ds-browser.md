# Converter Z3DS ou ZCCI em CCI online

Descompacte arquivos Z3DS de Nintendo 3DS no navegador ou [converta um `.cia` descriptografado em `.cci`](convert-cia-to-cci-browser.md). Os arquivos ficam no seu dispositivo.

Transforme `.z3ds`, `.zcci`, `.zcxi`, `.zcia` ou `.z3dsx` de volta em arquivos 3DS comuns sem compactação. Dica: para jogos de cartucho, `.3ds` e `.cci` são o mesmo formato, então você pode renomear um para o outro.

<!-- START doctoc -->
## Table of contents

- [Descompactar o arquivo de 3DS](#descompactar-o-arquivo-de-3ds)
- [Testar com um cartucho de prática](#testar-com-um-cartucho-de-pr%C3%A1tica)
- [Conferir o nome do arquivo](#conferir-o-nome-do-arquivo)
- [Se a conversão falhar](#se-a-convers%C3%A3o-falhar)
- [Conferir o resultado e o armazenamento](#conferir-o-resultado-e-o-armazenamento)

<!-- END doctoc -->

## Descompactar o arquivo de 3DS

1. Abra o [Extrair](https://rom-weaver.com/extract-files).
2. Adicione um arquivo `.z3ds`, `.zcci`, `.zcxi`, `.zcia` ou `.z3dsx` em **Arquivo**. Você também pode usar **Escolher um arquivo Z3DS** nesta página ou soltá-lo aqui para abrir o Extrair com ele.
3. Aguarde até o arquivo descompactado aparecer em **Arquivos**.
4. Mantenha esse arquivo marcado e selecione **Baixar 1 arquivo**.
5. Salve o download antes de adicionar outro arquivo compactado.

Mantenha a página aberta até a extração e o download terminarem. Para parar a extração, selecione o botão de cancelar (**×**) na barra de progresso.

Se o seu arquivo compactado estiver dentro de um arquivo `.zip` ou `.7z`, você pode adicionar esse arquivo compactado. O Extrair também abre arquivos compactados compatíveis encontrados lá dentro.

## Testar com um cartucho de prática

Salve [practice-cartridge.zcci](../../samples/practice-discs/practice-cartridge.zcci) e adicione-o ao Extrair. Esse arquivo de 484 bytes é uma pequena imagem de cartucho de teste, não um jogo real, então um emulador não consegue iniciá-lo.

O Extrair gera `practice-cartridge.cci` com 1.048.576 bytes. O checksum SHA-1 dele (impressão digital) no [Checksum de arquivo](https://rom-weaver.com/file-checksum) é `71a452b2343241da261b0efb08603f1a9b1e3c1c`.

## Conferir o nome do arquivo

Use o nome mostrado em **Arquivos**. Um `.zcia` gera `.cia`, `.zcci` gera `.cci`, `.zcxi` gera `.cxi` e `.z3dsx` gera `.3dsx`.

Um arquivo `.z3ds` gera `.cci` quando o conteúdo é uma imagem de cartucho, em vez de sempre terminar em `.3ds`. Um `.zcci` é uma imagem de cartucho `.cci` compactada, então descompactá-lo devolve `.cci`.

Confira a [referência de nomes do Z3DS](../../reference/formats.md#z3ds-filename-variants) (em inglês) para a lista completa. Renomear `.zcia` para `.z3ds` não transforma um pacote CIA em uma imagem de cartucho; para fazer isso, [converta a CIA em CCI](convert-cia-to-cci-browser.md).

## Se a conversão falhar

| O que aparece | O que fazer |
| --- | --- |
| **não é um arquivo compactado nem uma imagem de disco que o Extrair consiga abrir** | O arquivo não contém dados Z3DS por dentro, seja qual for o nome dele. Obtenha de novo o arquivo compactado original. |
| A extração para com um erro | O arquivo está incompleto ou danificado. Compare o tamanho ou o checksum com a origem e copie ou baixe o arquivo de novo. |
| O emulador rejeita o arquivo extraído | Descompactar apenas remove a compactação Z3DS. Se o jogo foi extraído criptografado de um 3DS sem ser descriptografado antes, a maioria dos emuladores ainda não vai rodá-lo. |

## Conferir o resultado e o armazenamento

Abra o arquivo extraído em um emulador ou ferramenta compatível. Descompactar apenas remove a compactação Z3DS; não descriptografa uma ROM criptografada nem muda o formato do jogo.

Se você tiver o checksum do arquivo original sem compactação, confira seu download no [Checksum de arquivo](https://rom-weaver.com/file-checksum) e cole o valor esperado em **Comparar com um checksum esperado**.

Confira se o navegador e a pasta de downloads têm espaço livre suficiente para o arquivo descompactado. Mantenha a cópia compactada até conferir o download.

Você não precisa descompactar um arquivo antes de aplicar um patch. [Aplique o patch na ROM de 3DS](../../how-to/patch-3ds-roms-browser.md) (em inglês) como ela está.

Para inverter esse fluxo, [compacte uma ROM de Nintendo 3DS em Z3DS](convert-to-z3ds-browser.md). Para outros contêineres, use [Extrair arquivos](../../how-to/extract-files-browser.md) (em inglês).
