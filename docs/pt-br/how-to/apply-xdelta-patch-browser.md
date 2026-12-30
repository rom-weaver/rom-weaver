# Aplicar patch xdelta em ROM ou disco online

Aplique um patch xdelta a uma ROM ou disco com a página [Aplicar](https://rom-weaver.com/apply-rom-patches) do rom-weaver. Você não precisa instalar o xdelta; os arquivos ficam no seu dispositivo.

<!-- START doctoc -->
## Table of contents

- [O que você precisa](#o-que-voc%C3%AA-precisa)
- [Aplicar o patch xdelta](#aplicar-o-patch-xdelta)
- [Conferir o arquivo de origem](#conferir-o-arquivo-de-origem)
- [Testar com arquivos de prática](#testar-com-arquivos-de-pr%C3%A1tica)
- [Aplicar patch em uma imagem de disco](#aplicar-patch-em-uma-imagem-de-disco)
- [Relacionado](#relacionado)

<!-- END doctoc -->

## O que você precisa

- O patch: um arquivo `.xdelta`, `.delta`, `.dat` ou `.vcdiff`. Ele contém apenas as alterações, não o jogo.
- Sua própria cópia da ROM, imagem de disco ou trilha exata indicada pelo autor do patch.
- As notas do autor: região, revisão, layout da imagem e um checksum quando fornecido.

## Aplicar o patch xdelta

1. Abra o [Aplicar](https://rom-weaver.com/apply-rom-patches).
2. Solte a ROM ou a imagem de disco e o patch em **Entradas** ou escolha **Adicionar arquivos**.
3. Aguarde o fim de **Calculando checksums**. Se perguntar, escolha a entrada indicada pelo autor.
4. [Confira o arquivo de origem](#conferir-o-arquivo-de-origem). A linha **Verificações** do cartão do patch mostra um círculo de verificação ou **Pronto, não verificado**. Na visualização **Simples**, também mostra **XDELTA** ou **VCDIFF**.
5. Escolha **Aplicar e baixar** e salve o resultado.

O download é nomeado pelo arquivo de origem e pelo patch, como `game [hack].bin`. Seu arquivo original não é alterado.

## Conferir o arquivo de origem

Um patch xdelta não tem um checksum fixo do arquivo que espera, a menos que o autor tenha usado a opção armor do xdelta3. O que ele detecta depende de como o autor o criou.

- Um patch criado com a opção armor guarda um digest BLAKE3 da origem. Uma origem errada falha com a mensagem `source file BLAKE3 mismatch` e bloqueia **Aplicar e baixar**.
- Um patch com checksums de janela detecta uma origem errada. O cartão mostra **Este patch precisa de outra ROM** com a mensagem `target window checksum mismatch` e bloqueia **Aplicar e baixar**.
- Um patch sem nenhum dos dois é aplicado a uma origem errada sem aviso.

Para patches sem armor, **Pronto, não verificado** significa que o patch apenas aplica, então compare o checksum do autor você mesmo. Adicione-o como verificação de entrada no cartão do patch, como em [Conferir a ROM você mesmo](apply-ips-patch-browser.md). Um arquivo errado passa a falhar na verificação.

Após uma verificação malsucedida, [Corrigir erros de checksum de uma ROM](fix-checksum-errors.md) lista as causas. Um arquivo novo solto em **Entradas** substitui o errado.

## Testar com arquivos de prática

1. Salve [hello-world.nes](https://rom-weaver.com/hello-world.nes), uma pequena ROM homebrew, e [hello-to-rom.xdelta](../../samples/practice-patches/hello-to-rom.xdelta), um patch de 88 bytes.
2. Adicione ambos ao [Aplicar](https://rom-weaver.com/apply-rom-patches).
3. Compare o CRC32 do cartão da ROM com `3e30b9b3`.
4. Escolha **Aplicar e baixar**.

A mensagem do jogo muda de `HELLO WORLD` para `ROM WORLD`. A ROM modificada continua com 24592 bytes. O SHA-1 dela no [Checksum de arquivo](https://rom-weaver.com/file-checksum) é `888a122bc19f2146fb459420f99166b3649a7029`.

## Aplicar patch em uma imagem de disco

Para arquivos e formatos de saída de um console, veja como aplicar patch em um jogo de [GameCube ou Wii](../../how-to/patch-gamecube-wii-games-browser.md) ou [PS2](../../how-to/patch-ps2-games-browser.md) (em inglês). Para uma imagem de cartucho 3DS, veja [Aplicar patch em uma ROM de 3DS](../../how-to/patch-3ds-roms-browser.md) (em inglês).

Um patch de disco cabe em um layout exato de imagem. Adicione os arquivos indicados pelo autor:

- um `.iso` sozinho;
- um disco BIN/CUE com o `.cue` e todas as trilhas `.bin`;
- um CHD, RVZ, ZIP ou 7z como está, porque o Aplicar o descompacta primeiro.

Uma extensão `.bin` ou `.iso` não prova o layout, então compare o checksum do autor com a imagem ou trilha, não com o arquivo compactado em volta.

A saída de uma imagem de disco começa em um formato compactado, como **.chd**. [Escolher a saída e aplicar](apply-rom-patches.md) explica como manter arquivos brutos. Discos grandes precisam de memória e armazenamento livres; [os limites do navegador](../../explanation/local-first.md#what-this-costs-you) (em inglês) dá os detalhes.

## Relacionado

- [Aplicar patch em um disco CHD compactado](../../tutorials/patch-compressed-disc.md) (em inglês): pratique com um disco fornecido.
- [Aplicar vários patches em ordem](apply-rom-patches.md): lançamentos que trazem vários patches.
- [Criar um patch de ROM](../../how-to/create-rom-patches.md) (em inglês): publique o seu próprio xdelta.
- [xdelta e outros formatos comparados](../../explanation/patch-formats.md#xdelta-and-vcdiff) (em inglês): o que o xdelta guarda.
- [Aplicar patches com a CLI](../../how-to/cli-apply.md) (em inglês): o mesmo trabalho em um terminal.
- Outros formatos: [BPS](apply-bps-patch-browser.md), [IPS](apply-ips-patch-browser.md) e [UPS](../../how-to/apply-ups-patch-browser.md) (em inglês). Para o restante, veja [aplicar um patch em uma ROM](apply-rom-patches.md).
