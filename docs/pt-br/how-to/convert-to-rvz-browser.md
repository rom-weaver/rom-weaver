# Converter ISO em RVZ online

Compacte uma imagem de disco de GameCube ou Wii em RVZ localmente no navegador. Seu jogo fica no seu dispositivo, sem envios nem conta.

<!-- START doctoc -->
## Table of contents

- [Adicionar a ISO](#adicionar-a-iso)
- [Criar o RVZ](#criar-o-rvz)
- [Testar com um disco de prática](#testar-com-um-disco-de-pr%C3%A1tica)
- [Se a conversão falhar](#se-a-convers%C3%A3o-falhar)
- [Conferir o resultado](#conferir-o-resultado)

<!-- END doctoc -->

## Adicionar a ISO

Para começar aqui mesmo, selecione **Escolher um arquivo ISO** nesta página ou solte seu arquivo na página.

1. Ou abra o [Compactar](https://rom-weaver.com/compress-files) e adicione um arquivo `.iso`, `.gcm` ou `.wbfs` de GameCube ou Wii em **Entradas**.
2. Remova os arquivos extras para deixar apenas esse disco em **Entradas**.

Use uma imagem de disco real de GameCube ou Wii. Renomear o arquivo de outro console para `.iso` não permite transformá-lo em RVZ.

O Compactar aceita um único arquivo `.wbfs` inteiro. Se o seu jogo estiver dividido em `.wbfs`, `.wbf1` e outras partes para uma unidade FAT32, [extraia-o primeiro para ISO](../../how-to/convert-wbfs-to-iso-browser.md#extract-the-iso) (em inglês).

Se o seu disco estiver dentro de um arquivo `.zip`, `.7z` ou `.wbfs`, adicione esse arquivo ao Compactar, selecione a entrada do disco e selecione **Adicionar 1 arquivo**.

## Criar o RVZ

1. Em **Saída**, escolha `.rvz` no seletor de formatos.
2. Mantenha o nome de saída ou digite um novo nome sem a extensão.
3. Mantenha as configurações padrão de **Opções** (recomendado para a maioria das pessoas) ou abra **Opções** para ajustar o nível de compactação ou o tamanho do bloco.
4. Selecione **Compactar e baixar** e aguarde o navegador terminar.
5. Seu arquivo `.rvz` é baixado quando fica pronto. Se ele não foi salvo, selecione **Baixar de novo** (ou o botão de download com o nome do arquivo).

Se `.rvz` não aparecer em **Saída**, confira se **Entradas** contém apenas um disco de GameCube ou Wii. Vários arquivos oferecem formatos compactados (`.zip` ou `.7z`). Um `.iso` de outro console, como um DVD de PS2 ou disco de PC, não oferece `.rvz`.

Mantenha esta aba aberta até a compactação e o download terminarem. Para parar antes, selecione o botão de cancelar na barra de progresso.

## Testar com um disco de prática

[Extraia](convert-rvz-to-iso-browser.md) [practice-disc.rvz](../../samples/practice-discs/practice-disc.rvz) para obter `practice-disc.iso` (`1.048.576` bytes). Esse é um pequeno arquivo de teste, não um jogo jogável, então ele não inicia em um emulador.

Adicione `practice-disc.iso` ao Compactar e escolha `.rvz`. Extraia o novo `.rvz` de volta para ISO e confira o checksum SHA-1 dele (impressão digital). Ele é `cdb3b5b9a22d56bb13987dbb408ef961a19b9761` nas duas vezes, porque o RVZ não perde dados.

## Se a conversão falhar

| O que aparece | O que fazer |
| --- | --- |
| `.rvz` não aparece em **Saída** | Deixe um `.iso`, `.gcm` ou um único `.wbfs` em **Entradas**. Ele precisa ser um disco de GameCube ou Wii por dentro, seja qual for o nome do arquivo. |
| O disco é de outro console | Use [CHD](convert-to-chd-browser.md) para uma imagem de CD ou DVD. |
| A página fica sem memória ou espaço de armazenamento | Feche outras abas pesadas e libere espaço em disco, ou use a [compactação nativa](../../how-to/work-with-archives.md#compress-a-rom-or-disc-image-instead) (em inglês). |

## Conferir o resultado

Abra o arquivo `.rvz` no Dolphin ou em outro emulador compatível com RVZ. Mantenha a ISO original até testar o arquivo novo.

Para confirmar de novo que nenhum dado do jogo mudou, [descompacte o RVZ de volta para ISO](convert-rvz-to-iso-browser.md). Compare o checksum dessa ISO com a sua ISO original no [Checksum de arquivo](https://rom-weaver.com/file-checksum).

Deixe espaço livre suficiente no seu dispositivo para a ISO e para a saída compactada. O tamanho final do arquivo depende do jogo e das configurações. (Se você ajustar **Tamanho de bloco** em **Opções**, o padrão é `131072` bytes e ele aceita potências de dois de `32768` a `1073741824` bytes, como `65536` ou `1048576`.)

Para aplicar um mod ou uma tradução antes, [aplique o patch no disco de GameCube ou Wii](../../how-to/patch-gamecube-wii-games-browser.md) (em inglês) e salve-o como `.rvz`.

[Escolher um formato de compactação](../../explanation/compression-formats.md) (em inglês) compara o RVZ com CHD e Z3DS. Para outros discos, use o [conversor de CHD](convert-to-chd-browser.md), inclusive para [BIN/CUE em CHD](convert-to-chd-browser.md#converter-um-disco-bincue-em-chd).
