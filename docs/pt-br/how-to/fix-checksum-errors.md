# Corrigir erros de checksum de uma ROM

Um erro de checksum significa que sua ROM não é o arquivo esperado pelo patch: geralmente é outra região ou revisão, um cabeçalho ou uma cópia já modificada.

<!-- START doctoc -->
## Table of contents

- [O que o aviso significa?](#o-que-o-aviso-significa)
- [Encontrar a ROM que o patch espera](#encontrar-a-rom-que-o-patch-espera)
- [Quais mensagens são rigorosas?](#quais-mensagens-s%C3%A3o-rigorosas)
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

Os bytes verificados diferem do arquivo esperado. Compare o mesmo algoritmo no [Checksum de arquivo](https://rom-weaver.com/file-checksum). BPS e UPS trazem verificações; para IPS, use as notas do autor. [Checksums versus nomes de arquivo](../../explanation/how-patching-works.md#what-a-checksum-proves-and-what-a-filename-does-not) (em inglês) explica as evidências.

## Encontrar a ROM que o patch espera

Um patch BPS ou UPS registra o CRC32 da ROM a partir da qual foi criado. Procure esse valor para descobrir qual versão você precisa.

1. Abra o [Aplicar](https://rom-weaver.com/apply-rom-patches) e adicione sua ROM e o patch.
2. Abra **Verificações** no cartão da ROM, ou **Entrada** em **Verificações** no cartão do patch. Compare o CRC32 **Esperado** com o CRC32 **Calculado** da sua ROM.
3. Abra uma página nova de [Identificar](https://rom-weaver.com/identify-rom).
4. Cole o CRC32 esperado em **Identificar por checksum ou nome do jogo** e selecione a versão.
5. Volte ao [Aplicar](https://rom-weaver.com/apply-rom-patches), toque em **Escolher outra ROM** no cartão do patch e escolha sua própria cópia dessa versão. Ela substitui a ROM errada.

Por exemplo, o Identificar nomeia o CRC32 `DD88761C` como `Pokemon - Fire Red Version (U) (V1.0) [!]` e `84EE4776` como `Pokemon - Fire Red Version (U) (V1.1) [!]`. Um patch feito de uma versão falha na outra.

Para IPS, xdelta e outros formatos, pegue o checksum esperado nas notas do autor. [Buscar checksums de ROM](../../how-to/search-rom-checksums-browser.md) (em inglês) cobre a busca por CRC32, MD5 ou SHA-1.

## Quais mensagens são rigorosas?

Abra **Verificações** nos cartões. Um nome de arquivo diferente é um aviso se o tamanho e os checksums coincidem. Uma diferença de tamanho ou de checksum precisa ser investigada.

O Aplicar para em uma divergência enquanto **Só aplicar patches em ROMs com checksum correspondente** estiver ativado em **Configurações**, o que é padrão. Para aplicar uma vez mesmo assim, selecione **Aplicar o patch mesmo assim** no cartão e confirme. **Sempre aplicar o patch mesmo assim, em todos os patches** nessa confirmação desativa a configuração.

## Verificar estas causas em ordem

1. Confirme a região, revisão, estado do cabeçalho, algoritmo de checksum, layout do disco e ordem dos patches do autor. Peça os detalhes que faltarem.
2. Selecione uma ROM original limpa. Use o [Identificar](https://rom-weaver.com/identify-rom) para uma origem desconhecida.
3. Compare os checksums da ROM ou trilha extraída, não os hashes do contêiner ZIP, RVZ ou CHD.
4. Confira a causa correspondente abaixo; altere uma coisa de cada vez.

## Região ou revisão erradas

Use a versão documentada. Nomes de arquivo ou telas de título parecidos não provam bytes idênticos entre regiões ou revisões.

## Arquivo errado dentro de um arquivo compactado

Mude para **Detalhada** e abra **Arquivos** no cartão da ROM. Escolha a ROM ou trilha esperada, não simplesmente o BIN maior. Mantenha as folhas CUE ou GDI e as trilhas companheiras juntas. Remova e adicione o arquivo compactado novamente para corrigir uma seleção.

## Diferenças de cabeçalho de cartucho

Um cabeçalho de copiador, geralmente de 512 bytes, desloca os offsets e os checksums. Mantenha o tratamento automático, a menos que seja instruído de outra forma. Confira o controle de cabeçalho no cartão do patch e **Cabeçalho da saída** em **Aplicar** → **Opções** para o download. O rom-weaver verifica formas com e sem cabeçalho quando as evidências do patch permitem. O tratamento da entrada e o cabeçalho da saída baixada são escolhas separadas.

## Ordem de bytes do Nintendo 64

`.z64`, `.v64` e `.n64` costumam usar ordens de bytes diferentes. O tratamento automático tenta a ordem comprovada pelo checksum e restaura a ordem de entrada na saída. As extensões sozinhas não são prova.

## Ordem de patches errada

Se o primeiro patch passar e o seguinte falhar, confira **Se aplica a** e **Verificações** em cada patch. Um patch dependente precisa seguir o resultado que espera; **ROM original** lê a origem limpa. Restaure a ordem e os interruptores obrigatórios do autor. Use apenas combinações opcionais testadas.

## Arquivos já modificados

Volte à cópia limpa, a menos que a versão peça expressamente uma entrada incremental. Arquivos modificados, treinados, cortados ou editados ainda podem iniciar com bytes errados. Se necessário, repita o seu processo legal de dump.

Quando as verificações coincidirem, volte ao [Aplicar](https://rom-weaver.com/apply-rom-patches). Veja [por que forçar uma divergência é arriscado](../../explanation/how-patching-works.md#why-forcing-past-a-mismatch-is-risky) ou [validação pela CLI](../../how-to/cli-apply.md#check-patches-without-writing-anything) (em inglês) para mais diagnósticos.
