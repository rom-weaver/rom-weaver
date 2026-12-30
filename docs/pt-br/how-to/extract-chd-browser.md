# Converter CHD em ISO, BIN/CUE ou GDI online

Descompacte um CHD localmente no navegador com este conversor de CHD para ISO, sem enviar o disco para lugar nenhum.

DVDs geram ISO, CDs geram BIN/CUE. GD-ROMs do Dreamcast geram BIN/CUE por padrão, ou GDI com **Dividir BIN por faixa**.

<!-- START doctoc -->
## Table of contents

- [Extrair o disco](#extrair-o-disco)
- [Baixar os arquivos do disco](#baixar-os-arquivos-do-disco)
- [Se a conversão falhar](#se-a-convers%C3%A3o-falhar)
- [Conferir o resultado e o armazenamento](#conferir-o-resultado-e-o-armazenamento)

<!-- END doctoc -->

## Extrair o disco

1. Abra o [Extrair](https://rom-weaver.com/extract-files).
2. Adicione um arquivo `.chd` em **Arquivo**. Você também pode escolhê-lo com **Escolher um arquivo CHD ou RVZ** nesta página. Ou solte-o aqui para abrir o Extrair com ele.
3. Para um CD com várias trilhas, escolha **Um arquivo BIN** ou **Um arquivo BIN por trilha**.
4. Aguarde até que os arquivos extraídos apareçam em **Arquivos**.

O Extrair aceita um arquivo compactado ou uma imagem de disco por vez. Cancele pela barra de progresso e use **Extrair novamente** para recomeçar.

## Baixar os arquivos do disco

1. Para um DVD, selecione a ISO e escolha **Baixar 1 arquivo**.
2. Para um CD ou GD-ROM, selecione a folha (CUE ou GDI) e todas as trilhas.
3. Escolha **Baixar N arquivos como ZIP** quando houver vários arquivos.
4. Quando o ZIP estiver pronto, o navegador o salva. Se isso não acontecer, selecione **Baixar `<nome>.zip`**.
5. Descompacte o ZIP antes de abrir o disco no emulador.

Mantenha a folha CUE ou GDI e as trilhas juntas, com os nomes originais. Use o resultado exibido em **Arquivos**. Nem todo CHD vira ISO; renomear um BIN para ISO não converte os setores.

## Se a conversão falhar

| O que aparece | O que fazer |
| --- | --- |
| **não é um arquivo compactado nem uma imagem de disco que o Extrair consiga abrir** | O conteúdo não é CHD, seja qual for o nome. Obtenha de novo o `.chd` original. |
| O CHD não abre | O arquivo costuma estar incompleto. Compare o tamanho ou o checksum com a origem e copie ou baixe o arquivo de novo. |
| Você esperava uma ISO, mas recebeu BIN/CUE | O CHD contém um CD, não um DVD. Abra o `.cue` no emulador. |
| Falta memória ou espaço de armazenamento | Feche outras abas pesadas e libere espaço em disco, ou use a [extração nativa](../../how-to/work-with-archives.md#extract-a-chd) (em inglês). |

## Conferir o resultado e o armazenamento

Reserve espaço para o disco descompactado, para o armazenamento de trabalho do navegador e para o download. Cotas e memória variam de acordo com o dispositivo. Mantenha esta página aberta até o download terminar.

O [tutorial do disco sintético](../../tutorials/patch-compressed-disc.md) oferece um exemplo seguro (em inglês): depois dos dois patches, **Um arquivo BIN** gera 32.768 bytes com SHA-1 `ebce631d802abe7c450e3f6cb658f9679701fdd6`. Confira o BIN extraído com o [Checksum de arquivo](https://rom-weaver.com/file-checksum), e não o CHD ou o CUE. Esse exemplo pequeno não testa discos de vários gigabytes.

Para o seu disco, confirme que todas as trilhas estão presentes e teste no emulador antes de apagar o CHD. Um CD que gera BIN/CUE em vez de ISO é o comportamento esperado.

Para aplicar um patch em um disco de PS2, você não precisa extraí-lo antes. [Aplique-o no jogo de PS2](../../how-to/patch-ps2-games-browser.md) (em inglês) em CHD.

Para compactar o disco de novo, siga [Converter ISO ou BIN/CUE em CHD](convert-to-chd-browser.md). Ou vá direto para [Converter um disco BIN/CUE em CHD](convert-to-chd-browser.md#converter-um-disco-bincue-em-chd). Para outros arquivos, use o guia [Extrair arquivos](../../how-to/extract-files-browser.md) (em inglês). Todo o processamento acontece no seu dispositivo. Nenhum arquivo é enviado.
