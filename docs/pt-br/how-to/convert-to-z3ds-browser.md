# Converter 3DS em Z3DS e ZCCI online

Reduza arquivos de Nintendo 3DS para formatos Z3DS compactados no navegador e economize espaço. Os arquivos ficam no seu dispositivo.

Os arquivos compactados continuam abrindo em emuladores como o Azahar. As entradas compatíveis são jogos de cartucho (`.3ds`, `.cci`), pacotes de instalação (`.cia`) e aplicativos ou homebrew avulsos (`.cxi`, `.app`, `.3dsx`). O Compactar transforma `.3ds` ou `.cci` em `.zcci`, `.cxi` ou `.app` em `.zcxi`, `.cia` em `.zcia` e `.3dsx` em `.z3dsx`.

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
2. Adicione um arquivo `.3ds`, `.cci`, `.cxi`, `.cia`, `.3dsx` ou `.app` em **Entradas**. Você também pode usar **Escolher um arquivo de Nintendo 3DS** nesta página ou soltá-lo aqui para abrir o Compactar com ele.
3. Remova quaisquer outros arquivos de **Entradas** antes de escolher o formato de saída.

Para uma ROM dentro de um `.zip`, `.7z` ou arquivo 3DS já compactado, adicione esse arquivo ao Compactar. Selecione a ROM dentro dele e selecione **Adicionar 1 arquivo**.

## Criar o arquivo compactado

1. Em **Saída**, escolha o formato compactado correspondente (**.zcci** para `.3ds`/`.cci`, **.zcxi** para `.cxi`/`.app`, **.zcia** para `.cia` ou **.z3dsx** para `.3dsx`).
2. Altere o nome do arquivo de saída se quiser (sem a extensão).
3. Mantenha o nível de compactação padrão ou abra **Opções** para alterá-lo.
4. Selecione **Compactar e baixar** (ou **Compactar** em alguns navegadores de celular) e aguarde terminar.
5. O arquivo compactado é baixado quando fica pronto. Se não for salvo automaticamente, selecione o botão **Baixar de novo** (ou **Baixar**) exibido com o nome do arquivo.

O Compactar mostra a extensão compactada exata que corresponde ao arquivo que você adicionou (por exemplo, `.3ds` gera **.zcci**, enquanto `.cia` gera **.zcia**). Mantenha a extensão atribuída pelo Compactar. A [referência de nomes do Z3DS](../../reference/formats.md#z3ds-filename-variants) (em inglês) lista cada correspondência.

Se o formato compactado não aparecer em **Saída**, confira a extensão do arquivo e deixe apenas um arquivo em **Entradas**. Renomear a extensão de um arquivo não converte o conteúdo dele, e a compactação falha se o arquivo não tiver dados reais de 3DS.

## Testar com um cartucho de prática

[Extraia](extract-z3ds-browser.md) [practice-cartridge.zcci](../../samples/practice-discs/practice-cartridge.zcci) para obter `practice-cartridge.cci`, um arquivo de teste com 1.048.576 bytes (não é um jogo real). Adicione-o ao Compactar e escolha **.zcci** para criar `practice-cartridge.zcci`.

Extraia o novo arquivo e confira `practice-cartridge.cci` no [Checksum de arquivo](https://rom-weaver.com/file-checksum). O checksum SHA-1 dele (impressão digital) é `71a452b2343241da261b0efb08603f1a9b1e3c1c` nas duas vezes, porque o Z3DS não perde dados (nenhum dado é perdido nem alterado).

## Se a conversão falhar

| O que aparece | O que fazer |
| --- | --- |
| **.zcci**, **.zcxi**, **.zcia** ou **.z3dsx** não aparece em **Saída** | Deixe um arquivo em **Entradas** e confira se a extensão dele está na [lista acima](#adicionar-o-arquivo-de-nintendo-3ds). |
| A compactação falha | O arquivo não tem dados válidos de 3DS, seja qual for o nome dele. Copie ou baixe o arquivo original de novo. |
| A página fica sem memória ou espaço de armazenamento | Feche outras abas pesadas e libere espaço em disco, ou use a [compactação nativa](../../how-to/work-with-archives.md#compress-a-rom-or-disc-image-instead) (em inglês). |

## Conferir o resultado

Teste o arquivo compactado em um emulador compatível com o formato Z3DS dele. Mantenha o arquivo original até conferir o resultado.

Para conferir os dados descompactados, [extraia o arquivo compactado](extract-z3ds-browser.md), adicione-o ao [Checksum de arquivo](https://rom-weaver.com/file-checksum) e cole o checksum original em **Comparar com um checksum esperado**.

Deixe espaço livre suficiente para o arquivo original e a saída compactada. A compactação não remove a criptografia de console da Nintendo (então um dump criptografado ainda não roda em emuladores). Ela também não converte um pacote de instalação `.cia` em uma imagem de cartucho; para fazer isso, siga [Converter CIA em CCI](convert-cia-to-cci-browser.md).

Para aplicar antes um mod ou tradução no jogo, [aplique o patch na ROM de 3DS](../../how-to/patch-3ds-roms-browser.md) (em inglês); a página **Aplicar** pode salvar o arquivo modificado já compactado.

[Escolher um formato de compactação](../../explanation/compression-formats.md#3ds-rom-compression-z3ds) (em inglês) explica a compatibilidade do Z3DS. Para discos de GameCube e Wii, use [Converter ISO em RVZ](convert-to-rvz-browser.md).
