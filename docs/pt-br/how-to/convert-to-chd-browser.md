# Converter ISO ou BIN/CUE em CHD online

Compacte imagens de disco ISO, BIN/CUE ou GDI em CHD localmente no navegador. Seu disco fica no seu dispositivo, sem envios nem conta.

<!-- START doctoc -->
## Table of contents

- [Adicionar o disco](#adicionar-o-disco)
- [Criar o CHD](#criar-o-chd)
- [Converter um disco BIN/CUE em CHD](#converter-um-disco-bincue-em-chd)
- [Se a conversão falhar](#se-a-convers%C3%A3o-falhar)
- [Conferir a compatibilidade e o armazenamento](#conferir-a-compatibilidade-e-o-armazenamento)

<!-- END doctoc -->

## Adicionar o disco

Para começar aqui mesmo, selecione **Escolher um disco ISO ou CUE/BIN** nesta página ou solte os arquivos do seu disco na página. Esse seletor filtra arquivos `.iso`, `.cue` e `.bin`. Para um disco `.gdi`, solte o `.gdi` e todos os arquivos de trilha nesta página ou adicione-os direto no Compactar.

1. Abra o [Compactar](https://rom-weaver.com/compress-files?output=chd).
2. Adicione o `.iso`, ou adicione a folha `.cue` ou `.gdi` junto com todos os arquivos de trilha que ela lista.
3. Mantenha em **Entradas** apenas os arquivos desse único disco.

Você também pode adicionar um arquivo `.zip` ou `.7z` direto, sem descompactá-lo antes. Selecione a ISO ou o conjunto CUE/BIN completo lá dentro e selecione **Adicionar 1 arquivo** (ou **Adicionar 2 arquivos**, etc.).

Se você adicionar um único arquivo `.bin`, o Compactar pede a folha `.cue` dele e quaisquer outros arquivos de trilha. Quando todos os arquivos necessários estiverem em **Entradas**, o Compactar seleciona `.chd` automaticamente, a menos que você já tenha escolhido outro formato.

Para um CD com música ou falas, inclua todas as trilhas de áudio. Veja [Converter um disco BIN/CUE em CHD](#converter-um-disco-bincue-em-chd) abaixo.

## Criar o CHD

1. Em **Saída**, confira se `.chd` está selecionado no seletor de formatos.
2. Mantenha o nome ao lado de `.chd` ou digite um novo nome de arquivo sem a extensão.
3. Mantenha as configurações padrão ou abra **Opções** para ajustar a compactação.
4. Selecione **Compactar e baixar** e aguarde o navegador terminar.
5. Seu arquivo `.chd` é baixado quando fica pronto. Se ele não foi salvo, selecione **Baixar de novo** (ou o botão de download com o nome do arquivo).

O CHD funciona apenas com imagens completas de CD, GD-ROM de Dreamcast ou DVD, não com arquivos de cartucho ou arquivos `.bin` renomeados. **Saída** só oferece `.chd` quando **Entradas** contém um disco compatível. Outras entradas oferecem `.zip` ou `.7z` (e `.rvz` para discos de GameCube ou Wii, mesmo quando reduzidos).

Para imagens de disco rígido ou `.bin` brutos, escolha `.chd` como saída do **Aplicar** ou do **Weave**. Para outros tipos de entrada, veja a [compactação nativa](../../how-to/work-with-archives.md#compress-a-rom-or-disc-image-instead) e a [referência de formatos](../../reference/formats.md#container-and-compression-formats) (ambos em inglês).

## Converter um disco BIN/CUE em CHD

Uma folha cue (`.cue`) é um arquivo de texto simples que lista os nomes e a ordem das trilhas de um disco. Um dump de CD com duas trilhas costuma ficar assim.

- `game.cue`
- `game (Track 1).bin`
- `game (Track 2).bin`

Adicione os três arquivos em **Entradas** e escolha `.chd`. Digite `game` como nome de saída e selecione **Compactar e baixar**. As duas trilhas são empacotadas em `game.chd`.

Se a folha cue listar apenas um arquivo `.bin`, adicione só esse `.bin` e o `.cue`.

Se `.chd` não aparecer em **Saída**, confira os arquivos em **Entradas**.

- Adicione todos os arquivos de trilha que a folha cue lista.
- Se você renomeou alguma trilha, devolva a ela o nome exato que está dentro do arquivo `.cue` (maiúsculas, minúsculas e pastas não importam).
- Se duas trilhas tiverem o mesmo nome-base, renomeie-as e abra o arquivo `.cue` no Bloco de Notas ou Editor de Texto para atualizar os nomes `.bin` listados.
- Remova qualquer folha `.cue` extra ou qualquer arquivo que a folha não liste.
- Adicione a folha `.cue` se você só adicionou um arquivo `.bin`.

## Se a conversão falhar

| O que aparece | O que fazer |
| --- | --- |
| `.chd` não aparece em **Saída** | Para um CD, confira a [folha cue e suas trilhas](#converter-um-disco-bincue-em-chd). Para uma ISO ou um BIN único, o arquivo precisa ser uma imagem de disco completa (um número inteiro de setores de disco de 2048 ou 2352 bytes) e passar pela verificação de disco na [referência de formatos](../../reference/formats.md#container-and-compression-formats) (em inglês). Renomear um `.bin` para `.iso` não o converte. |
| Um `.bin` oferece apenas `.zip` e `.7z` | Adicione a folha `.cue` dele. Arquivos `.bin` de cartucho não podem virar CHD. |
| A página fica sem memória ou espaço de armazenamento | Feche outras abas pesadas e libere espaço em disco, ou use a [compactação nativa](../../how-to/work-with-archives.md#create-a-chd-from-a-cuebin-set) (em inglês). |

## Conferir a compatibilidade e o armazenamento

O CHD reduz os arquivos de disco mantendo o layout completo do disco. O suporte em emuladores varia conforme o console e a versão do emulador.

Deixe espaço livre no seu dispositivo para os arquivos de origem, o espaço de trabalho do navegador, o arquivo de saída e o download. Os limites de armazenamento do navegador e a memória variam por dispositivo, e a economia de espaço não é garantida. Para erros repetidos de memória ou armazenamento, use a [compactação nativa](../../how-to/work-with-archives.md#create-a-chd-from-a-cuebin-set) (em inglês).

Antes de apagar o disco original, teste o `.chd` no seu emulador. Você também pode extraí-lo e comparar checksums de ISO de DVD (impressões digitais) no [Checksum de arquivo](https://rom-weaver.com/file-checksum). Só compare checksums de trilhas de CD quando as duas cópias usarem a mesma divisão de trilhas (um `.bin` combinado versus arquivos `.bin` separados por trilha).

Para testar o fluxo com segurança antes, experimente o [tutorial do disco sintético](../../tutorials/patch-compressed-disc.md) (em inglês). Para aplicar um patch em um jogo de PS2 antes de compactar, [aplique o patch no disco](../../how-to/patch-ps2-games-browser.md) (em inglês) e escolha `.chd` como saída.

Para descompactar um CHD depois, siga [Converter CHD em ISO, BIN/CUE ou GDI](extract-chd-browser.md). [Escolher um formato de compactação](../../explanation/compression-formats.md) (em inglês) compara o CHD com RVZ e arquivos compactados.
