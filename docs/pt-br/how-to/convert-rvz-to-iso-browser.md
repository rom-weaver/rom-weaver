# Converter RVZ em ISO online

Descompacte uma imagem de disco RVZ de GameCube ou Wii para ISO localmente no navegador. Não é preciso instalar o Dolphin, e o seu jogo fica no seu dispositivo.

<!-- START doctoc -->
## Table of contents

- [Extrair a ISO](#extrair-a-iso)
- [Testar com um disco de prática](#testar-com-um-disco-de-pr%C3%A1tica)
- [Se a conversão falhar](#se-a-convers%C3%A3o-falhar)
- [Conferir a compatibilidade e o armazenamento](#conferir-a-compatibilidade-e-o-armazenamento)

<!-- END doctoc -->

## Extrair a ISO

Para começar aqui mesmo, selecione **Escolher um arquivo CHD ou RVZ** nesta página ou solte seu arquivo `.rvz` na página.

1. Ou abra o [Extrair](https://rom-weaver.com/extract-files) e adicione um arquivo `.rvz` em **Arquivo**.
2. Aguarde até que **Arquivos** mostre o arquivo `.iso`, mantendo o nome do seu RVZ (trocando `.rvz` por `.iso`).
3. Mantenha a ISO marcada.
4. Selecione **Baixar 1 arquivo** e salve o `.iso`.

O Extrair processa uma imagem de disco por vez. Aguarde o download terminar antes de adicionar outro arquivo.

## Testar com um disco de prática

Baixe [practice-disc.rvz](../../samples/practice-discs/practice-disc.rvz) e adicione-o ao Extrair. Esse arquivo de 2.728 bytes é um pequeno arquivo de teste de GameCube, não um jogo jogável, então um emulador não consegue iniciá-lo.

O Extrair gera `practice-disc.iso` (`1.048.576` bytes). O checksum SHA-1 dele (impressão digital) no [Checksum de arquivo](https://rom-weaver.com/file-checksum) é `cdb3b5b9a22d56bb13987dbb408ef961a19b9761`.

## Se a conversão falhar

| O que aparece | O que fazer |
| --- | --- |
| **não é um arquivo compactado nem uma imagem de disco que o Extrair consiga abrir** | O arquivo não é um RVZ por dentro, seja qual for o nome dele. Baixe ou copie o `.rvz` original de novo. |
| A extração para no meio com um erro | O RVZ está incompleto ou danificado. Compare o tamanho ou o checksum com a origem e copie ou baixe o arquivo de novo. |
| A página fica sem memória ou espaço de armazenamento | Feche outras abas pesadas e libere espaço em disco, ou use a [extração nativa](../../how-to/work-with-archives.md#extract-an-iso-from-rvz) (em inglês). |

## Conferir a compatibilidade e o armazenamento

O RVZ economiza espaço de armazenamento para discos de GameCube e Wii. A ISO comum ocupa mais espaço, cerca de 1,4 GB para um disco de GameCube ou 4,4 GB para um disco padrão de Wii, mas funciona em mais ferramentas.

Deixe bastante espaço livre para a ISO descompactada, para o espaço de trabalho do navegador e para o download salvo. A memória disponível e os limites de armazenamento do navegador variam por dispositivo, então mantenha esta aba aberta até o download terminar. Para erros repetidos de memória ou armazenamento, use a [extração nativa](../../how-to/work-with-archives.md#extract-an-iso-from-rvz) (em inglês).

Por exemplo, `meu-disco.rvz` gera `meu-disco.iso`. Se você guardou a ISO original, compare o checksum dela no [Checksum de arquivo](https://rom-weaver.com/file-checksum) com o `.iso` descompactado, não com o checksum do `.rvz`. Mantenha o RVZ até testar a ISO.

Para outros formatos, use [Extrair arquivos](../../how-to/extract-files-browser.md) (em inglês). [Escolher um formato de compactação](../../explanation/compression-formats.md) (em inglês) compara o RVZ com outros formatos.

Você não precisa extrair uma ISO só para aplicar um patch. [Aplique o patch no disco de GameCube ou Wii](../../how-to/patch-gamecube-wii-games-browser.md) (em inglês) diretamente em RVZ.

Para compactar a ISO de novo, siga o guia [Converter ISO em RVZ](convert-to-rvz-browser.md).
