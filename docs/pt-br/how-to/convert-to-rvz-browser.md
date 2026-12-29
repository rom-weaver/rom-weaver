# Converter ISO em RVZ online

Compacte uma ISO de GameCube ou Wii em RVZ no navegador. Use este conversor de ISO para RVZ sem enviar o seu disco e sem criar conta.

<!-- START doctoc -->
## Table of contents

- [Adicionar a ISO](#adicionar-a-iso)
- [Criar o RVZ](#criar-o-rvz)
- [Testar com um disco de prática](#testar-com-um-disco-de-pr%C3%A1tica)
- [Se o RVZ não aparecer](#se-o-rvz-n%C3%A3o-aparecer)
- [Conferir o resultado](#conferir-o-resultado)

<!-- END doctoc -->

## Adicionar a ISO

1. Abra o [Compactar](https://rom-weaver.com/compress-files).
2. Adicione um arquivo `.iso`, `.gcm` ou `.wbfs` de GameCube ou Wii em **Entradas**. Você também pode escolhê-lo com **Escolher um arquivo ISO** nesta página. Ou solte-o aqui para abrir o Compactar com ele.
3. Remova os outros arquivos antes de escolher o formato.

A imagem precisa ser de GameCube ou Wii. Renomear outra imagem para `.iso` não a torna compatível com RVZ.

O Compactar aceita um `.wbfs` inteiro. Se o seu estiver dividido em `.wbf1` e outras partes, [extraia-o antes para ISO](../../how-to/extract-files-browser.md) (em inglês).

Se a imagem estiver dentro de um ZIP ou 7z, adicione esse arquivo compactado. Selecione a imagem de disco e depois **Adicionar 1 arquivo**.

## Criar o RVZ

1. Em **Saída**, escolha **RVZ**.
2. Digite o nome do arquivo de saída, sem a extensão.
3. Mantenha a compactação padrão ou abra **Opções** para alterá-la.
4. Selecione **Compactar** e aguarde o resultado.
5. O arquivo `.rvz` é baixado quando fica pronto. Se ele não for salvo, selecione **Baixar**.

O tamanho de bloco padrão é de 131072 bytes. Em **Opções**, você pode digitar outra potência de dois entre 32768 e 1073741824 bytes, como 65536 ou 1048576. Um valor inválido mostra um erro antes de a compactação começar.

Mantenha a aba aberta até o download terminar.

## Testar com um disco de prática

[Extraia](convert-rvz-to-iso-browser.md) o arquivo [practice-disc.rvz](../../samples/practice-discs/practice-disc.rvz) para obter `practice-disc.iso`, uma imagem sintética de GameCube com 1.048.576 bytes. Adicione a ISO ao Compactar e escolha **RVZ**.

Extraia o novo RVZ e confira a ISO de novo. O SHA-1 dela é `cdb3b5b9a22d56bb13987dbb408ef961a19b9761` nas duas vezes, porque o RVZ não perde dados.

## Se o RVZ não aparecer

Deixe apenas um `.iso`, `.gcm` ou `.wbfs` em **Entradas**. Com vários arquivos, a saída é um arquivo compactado. O RVZ só aparece quando o rom-weaver reconhece um disco de GameCube ou Wii. Para um CD ou DVD de outro console, siga o guia [Converter ISO ou BIN/CUE em CHD](convert-to-chd-browser.md).

Se faltar memória ou espaço, feche outras abas e libere espaço em disco. Você também pode usar a [compactação nativa](../../how-to/work-with-archives.md#compress-a-rom-or-disc-image-instead) (em inglês).

## Conferir o resultado

Abra o RVZ em um emulador compatível. Mantenha a ISO original até testá-lo.

O RVZ não perde dados. Para confirmar, [converta o RVZ em ISO](convert-rvz-to-iso-browser.md) e compare as duas ISOs com o [Checksum de arquivo](https://rom-weaver.com/file-checksum).

Para modificar antes o jogo, [aplique o patch no disco de GameCube ou Wii](../../how-to/patch-gamecube-wii-games-browser.md) (em inglês). O Aplicar pode salvá-lo como RVZ.
