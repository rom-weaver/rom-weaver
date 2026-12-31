# Corrigir erros de checksum de uma ROM

Corrija erros de checksum como **Este patch precisa de outra ROM**, `Source ROM checksum mismatch` ou `target window checksum mismatch`.

Sua ROM não é a versão exata que o patch espera — por exemplo, v1.0 em vez de v1.1 (como Pokémon FireRed), ou um arquivo com um cabeçalho de copiador extra (512 bytes adicionados por antigos leitores de cartucho). Este guia ajuda a corrigir esses avisos do rom-weaver, do RomPatcher.js e do xdelta.

Descubra a causa e escolha a ROM certa. **Aplicar o patch mesmo assim** ignora a verificação; ele não conserta a ROM.

<!-- START doctoc -->
## Table of contents

- [O que o aviso significa?](#o-que-o-aviso-significa)
- [Encontrar a ROM que o patch espera](#encontrar-a-rom-que-o-patch-espera)
- [Quais avisos você pode ignorar?](#quais-avisos-voc%C3%AA-pode-ignorar)
- [Verificar estas causas em ordem](#verificar-estas-causas-em-ordem)
- [Região ou revisão erradas](#regi%C3%A3o-ou-revis%C3%A3o-erradas)
- [Arquivo errado dentro de um arquivo compactado](#arquivo-errado-dentro-de-um-arquivo-compactado)
- [Diferenças de cabeçalho de cartucho](#diferen%C3%A7as-de-cabe%C3%A7alho-de-cartucho)
- [Ordem de bytes do Nintendo 64](#ordem-de-bytes-do-nintendo-64)
- [Ordem de patches errada](#ordem-de-patches-errada)
- [Arquivos já modificados](#arquivos-j%C3%A1-modificados)

<!-- END doctoc -->

## O que o aviso significa?

O Aplicar informa **Este patch precisa de outra ROM** e nomeia a ROM necessária quando o banco de dados a lista. Outros aplicadores usam palavras diferentes: o RomPatcher.js mostra `Source ROM checksum mismatch`, e o xdelta3 mostra `target window checksum mismatch`. Cada um costuma indicar o arquivo inicial errado.

O conteúdo da sua ROM não corresponde ao que o patch espera. Confira se você está comparando o mesmo tipo de checksum (como CRC32, MD5 ou SHA-1) no [Checksum de arquivo](https://rom-weaver.com/file-checksum). Patches BPS e UPS carregam verificações dentro deles; para IPS, use as notas do autor. [Checksums versus nomes de arquivo](../../explanation/how-patching-works.md#what-a-checksum-proves-and-what-a-filename-does-not) (em inglês) explica por quê.

## Encontrar a ROM que o patch espera

Um patch BPS ou UPS registra o CRC32 da ROM a partir da qual foi criado. Procure esse valor para descobrir qual versão você precisa.

1. Abra o [Aplicar](https://rom-weaver.com/apply-rom-patches) e adicione sua ROM e o patch.
2. Abra **Info do arquivo** no cartão da ROM, ou **Entrada** em **Info do arquivo** no cartão do patch. Compare o CRC32 **Esperado** com o CRC32 **Calculado** da sua ROM.
3. Abra uma página nova de [Identificar](https://rom-weaver.com/identify-rom).
4. Cole o CRC32 esperado em **Identificar por checksum ou nome do jogo** e selecione a versão.
5. Volte ao [Aplicar](https://rom-weaver.com/apply-rom-patches), toque em **Escolher outra ROM** no cartão do patch e escolha sua própria cópia dessa versão. Ela substitui a ROM errada.

Por exemplo, o Identificar nomeia o CRC32 `DD88761C` como `Pokemon - Fire Red Version (U) (V1.0) [!]` e `84EE4776` como `Pokemon - Fire Red Version (U) (V1.1) [!]`. Um patch feito de uma versão falha na outra.

Para IPS, xdelta e outros formatos, pegue o checksum esperado nas notas do autor. [Buscar checksums de ROM](../../how-to/search-rom-checksums-browser.md) (em inglês) cobre a busca por CRC32, MD5 ou SHA-1.

## Quais avisos você pode ignorar?

Abra **Info do arquivo** nos cartões da ROM e do patch. Você pode ignorar uma diferença no nome do arquivo se o tamanho e os checksums coincidirem. Uma diferença de tamanho ou de checksum significa que o arquivo em si é outro.

O Aplicar para em uma divergência enquanto **Só aplicar patches em ROMs com checksum correspondente** estiver ativado em **Configurações** (vem ativado por padrão). Para aplicar uma vez mesmo assim, selecione **Aplicar o patch mesmo assim** no cartão e confirme. Ative **Sempre aplicar o patch mesmo assim, em todos os patches. Você pode mudar isso em Configurações.** nessa caixa de diálogo para desativar essa opção.

## Verificar estas causas em ordem

1. Confirme as notas do autor: região, revisão, se um cabeçalho de copiador é necessário, tipo de checksum (CRC32, MD5 ou SHA-1), formato de disco e ordem dos patches.
2. Comece com uma cópia limpa e sem modificações do jogo. Use o [Identificar](https://rom-weaver.com/identify-rom) se não tiver certeza de qual versão você tem.
3. Compare o checksum da ROM ou da trilha de disco dentro de um `.zip`, `.rvz` ou `.chd`, não do arquivo compactado em si.
4. Verifique cada causa abaixo em ordem, mudando uma coisa de cada vez.

## Região ou revisão erradas

Use a versão documentada. Nomes de arquivo ou telas de título parecidos não provam bytes idênticos entre regiões ou revisões.

## Arquivo errado dentro de um arquivo compactado

Mude para **Detalhada** e abra **Arquivos** no cartão da ROM para ver qual arquivo dentro do pacote foi escolhido. Para escolher outra ROM ou trilha (não simplesmente o `.bin` maior), remova e adicione o arquivo compactado novamente e escolha a entrada certa quando solicitado. Mantenha as folhas `.cue` ou `.gdi` junto com todos os arquivos de trilha.

## Diferenças de cabeçalho de cartucho

Um cabeçalho de copiador (512 bytes extras adicionados no início por aparelhos antigos de backup de cartucho) desloca todas as posições de bytes e altera o checksum. Mantenha a escolha automática em **Cabeçalho da ROM** no cartão do patch, a menos que o autor diga o contrário. Use **Cabeçalho da saída** em **Aplicar** → **Opções** para controlar se a ROM baixada mantém ou remove esse cabeçalho. O tratamento da entrada e o cabeçalho da saída são escolhas separadas.

## Ordem de bytes do Nintendo 64

Arquivos `.z64`, `.v64` e `.n64` costumam usar ordens de bytes diferentes (formas com que leitores de N64 organizam os mesmos dados do jogo). O tratamento automático tenta a ordem de bytes que corresponde ao checksum e restaura a ordem da sua entrada ao salvar. A extensão do arquivo sozinha não prova a ordem dos bytes.

## Ordem de patches errada

Se o primeiro patch passar e o seguinte falhar, confira **Se aplica a** e **Info do arquivo** em cada patch. Um patch dependente precisa seguir o resultado que espera; **ROM original** lê a origem limpa. Restaure a ordem e os interruptores obrigatórios do autor. Use apenas combinações opcionais testadas.

## Arquivos já modificados

Volte para uma cópia sem modificações do jogo, a menos que o autor diga para aplicar o patch por cima de um patch anterior. Arquivos já modificados, dumps com trainers, arquivos cortados (sem o preenchimento vazio) ou cópias editadas ainda podem iniciar mesmo com bytes diferentes. Se necessário, faça um novo dump da sua cópia do jogo.

Quando as verificações coincidirem, volte ao [Aplicar](https://rom-weaver.com/apply-rom-patches). Veja [por que forçar uma divergência é arriscado](../../explanation/how-patching-works.md#why-forcing-past-a-mismatch-is-risky) ou [validação pela CLI](../../how-to/cli-apply.md#check-patches-without-writing-anything) (em inglês) para mais diagnósticos.
