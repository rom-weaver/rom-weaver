# Converter ISO ou BIN/CUE em CHD online

Compacte imagens de disco ISO ou BIN/CUE em CHD localmente no navegador. Use este conversor de CHD sem envios de arquivos e sem criar conta.

<!-- START doctoc -->
## Table of contents

- [Adicionar o disco](#adicionar-o-disco)
- [Criar o CHD](#criar-o-chd)
- [Converter um disco BIN/CUE em CHD](#converter-um-disco-bincue-em-chd)
- [Se o CHD não aparecer](#se-o-chd-n%C3%A3o-aparecer)
- [Conferir a compatibilidade e o armazenamento](#conferir-a-compatibilidade-e-o-armazenamento)

<!-- END doctoc -->

## Adicionar o disco

1. Abra o [Compactar](https://rom-weaver.com/compress-files?output=chd).
2. Adicione o arquivo `.iso` ou a folha `.cue` ou `.gdi`. Inclua também todos os arquivos de trilha que a folha cita. Você também pode escolher os arquivos com **Escolher um disco ISO ou CUE/BIN** nesta página. Ou solte-os aqui para abrir o Compactar com eles.
3. Mantenha em **Entradas** apenas os arquivos desse disco.

O Compactar seleciona **CHD** quando os arquivos permitem criar um. Se você escolher outra **Saída**, a sua escolha é mantida. Um único `.bin` também abre o Compactar, que pede a folha `.cue` e todas as outras trilhas.

Para um CD, inclua as trilhas de áudio. Veja [Converter um disco BIN/CUE em CHD](#converter-um-disco-bincue-em-chd).

O Compactar cria CHDs somente a partir de imagens de CD, GD-ROM e DVD. Para uma imagem de disco rígido ou um BIN bruto, escolha **CHD** como saída do **Aplicar** ou do **Weave**. Você também pode usar a [CLI nativa](../../how-to/work-with-archives.md#compress-a-rom-or-disc-image-instead) (em inglês).

## Criar o CHD

1. Em **Saída**, escolha **CHD**.
2. Digite o nome do arquivo de saída, sem a extensão.
3. Mantenha os codecs padrão ou abra **Opções** para alterar a compactação.
4. Selecione **Compactar e baixar** e aguarde o resultado.
5. O arquivo `.chd` é baixado quando fica pronto. Se ele não for salvo, selecione **Baixar**.

O seletor de saída oferece CHD apenas para entradas de disco compatíveis. Trocar a extensão não converte o disco. O Compactar aceita um disco por vez.

Para uma imagem dentro de um ZIP ou 7z, adicione o arquivo compactado ao Compactar. Selecione a ISO ou o conjunto CUE/BIN completo e depois **Adicionar N arquivos**.

## Converter um disco BIN/CUE em CHD

Um dump de CD costuma ter uma folha `.cue` e um arquivo `.bin` por trilha. Um disco com duas trilhas fica assim:

- `game.cue`
- `game (Track 1).bin`
- `game (Track 2).bin`

Adicione os três arquivos em **Entradas** e escolha **CHD**. Digite `game` como nome de saída e selecione **Compactar e baixar**. As duas trilhas são baixadas em `game.chd`.

Se a folha citar um único `.bin`, adicione só esse arquivo e o `.cue`.

## Se o CHD não aparecer

A folha CUE define os nomes e a ordem das trilhas. Para um CD, confira os arquivos em **Entradas**:

- Adicione todas as trilhas que a folha CUE cita.
- Se você renomeou uma trilha, devolva a ela o nome que está na folha. Maiúsculas, minúsculas e pastas não importam.
- Renomeie trilhas que tenham o mesmo nome-base e atualize a folha.
- Remova uma segunda folha e qualquer arquivo que a folha não cite.
- Adicione o `.cue` se você só adicionou um `.bin`.

Para outras imagens, confira o arquivo:

- O tamanho de uma ISO precisa ser um múltiplo exato de setores de 2048 ou 2352 bytes. Uma cópia incompleta pode falhar aqui.
- Um único `.bin` também precisa passar pela [verificação de conteúdo de CD](../../reference/formats.md#container-and-compression-formats) (em inglês).
- Um BIN de cartucho não vira CHD e recebe apenas **ZIP** e **7z**.
- Uma imagem de GameCube ou Wii também oferece **RVZ**, mesmo reduzida.
- Renomear um BIN para ISO não converte os setores.

## Conferir a compatibilidade e o armazenamento

O CHD pode reduzir o espaço do disco preservando a estrutura dele. O suporte varia conforme o sistema e a versão do emulador.

Reserve espaço para a origem, as trilhas temporárias, a saída e o download. Cotas do navegador e memória variam por dispositivo, e a economia de espaço não é garantida. Se houver erros repetidos de memória ou armazenamento, use a [compactação nativa](../../how-to/work-with-archives.md#create-a-chd-from-a-cuebin-set) (em inglês).

Antes de apagar as origens, extraia o CHD e teste no emulador. Compare checksums de ISO de DVD com o [Checksum de arquivo](https://rom-weaver.com/file-checksum). Compare trilhas de CD somente quando os dois dumps dividem as trilhas do mesmo jeito. O processamento acontece no seu dispositivo; nenhum arquivo é enviado.

Para modificar antes um jogo de PS2, [aplique o patch no disco](../../how-to/patch-ps2-games-browser.md) (em inglês). O Aplicar pode salvá-lo como CHD.

Para fazer o caminho inverso, siga [Converter CHD em ISO, BIN/CUE ou GDI](extract-chd-browser.md).
