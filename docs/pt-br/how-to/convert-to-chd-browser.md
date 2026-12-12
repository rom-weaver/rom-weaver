# Converter ISO ou BIN/CUE em CHD online

Compacte imagens de disco ISO ou BIN/CUE em CHD localmente no navegador. Use este conversor de CHD sem envios de arquivos e sem criar conta.

<a id="converter-iso-ou-bincue-em-chd-online"></a>

<!-- START doctoc -->
## Table of contents

- [Adicionar o disco](#adicionar-o-disco)
- [Criar o CHD](#criar-o-chd)
- [Conferir a compatibilidade e o armazenamento](#conferir-a-compatibilidade-e-o-armazenamento)

<!-- END doctoc -->

## Adicionar o disco

1. Abra o [Compactar](https://rom-weaver.com/compress-files).
2. Adicione o arquivo `.iso` ou a folha `.cue` ou `.gdi` junto com todos os arquivos de trilha que ela cita.
3. Mantenha em **Entradas** apenas os arquivos desse disco.

Adicione uma ISO no estilo DVD sozinha. Para um CD, se `disco.cue` cita `faixa01.bin` e `faixa02.bin`, adicione os três arquivos, inclusive as trilhas de áudio. Não renomeie os arquivos: a folha CUE define os nomes e a ordem. Renomear um BIN para ISO não converte os setores. Com uma única `.iso`, **CHD** só aparece em **Saída** quando o tamanho do arquivo é um múltiplo exato de setores de 2048 ou 2352 bytes. Com um único `.bin`, também é preciso passar pela [verificação de conteúdo](../../reference/formats.md#container-and-compression-formats) (em inglês) que identifica uma imagem de CD. Um `.bin` de cartucho com tamanho alinhado recebe apenas **ZIP** e **7z**. Com uma folha CUE, **CHD** some se você adicionar uma segunda folha, um arquivo extra que a folha não cita, ou trilhas com o mesmo nome-base. Uma `.iso` de GameCube ou Wii sem alinhamento (como um disco reduzido) ainda oferece **RVZ**. Outras `.iso` sem alinhamento oferecem apenas **ZIP** e **7z**.

O Compactar cria somente CHDs de CD, GD-ROM e DVD. Ele não cria CHDs de disco rígido nem brutos; por isso, um `.bin` de disco rígido ou bruto não recebe a opção CHD. Para esses casos, use a [CLI nativa](../../how-to/work-with-archives.md#compress-a-rom-or-disc-image-instead) (em inglês).

## Criar o CHD

1. Em **Saída**, escolha **CHD**.
2. Digite o nome do arquivo de saída, sem a extensão.
3. Mantenha os codecs padrão ou abra **Opções** para alterar a compactação.
4. Selecione **Compactar** e aguarde o resultado.
5. Selecione **Baixar** e salve o arquivo `.chd`.

O seletor de saída oferece CHD apenas para entradas de disco compatíveis. Trocar a extensão não converte o disco.

Se o CHD não estiver disponível, remova os arquivos que não fazem parte do disco e confira se todas as trilhas do CUE estão presentes. O Compactar aceita um disco por vez.

Para uma imagem dentro de um ZIP ou 7z, adicione o arquivo compactado ao Compactar. Selecione a ISO ou o conjunto CUE/BIN completo e depois **Adicionar N arquivos**.

## Conferir a compatibilidade e o armazenamento

O CHD pode reduzir o espaço do disco preservando a estrutura dele. O suporte varia conforme o sistema e a versão do emulador.

Reserve espaço para a origem, as trilhas temporárias, a saída e o download. Cotas do navegador e memória variam por dispositivo, e a economia de espaço não é garantida. Se houver erros repetidos de memória ou armazenamento, use a [compactação nativa](../../how-to/work-with-archives.md#create-a-chd-from-a-cuebin-set) (em inglês).

Antes de apagar as origens, extraia o CHD e teste no emulador. Compare checksums de ISO de DVD com o [Checksum de arquivo](https://rom-weaver.com/file-checksum). O processamento acontece no seu dispositivo; nenhum arquivo é enviado.

Para fazer o caminho inverso, siga [Converter CHD em ISO, BIN/CUE ou GDI](extract-chd-browser.md).
