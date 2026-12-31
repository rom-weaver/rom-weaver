# Aplicar um patch IPS em uma ROM online

Aplique um patch IPS a uma ROM com o [Aplicar](https://rom-weaver.com/apply-rom-patches) do rom-weaver. Confira a ROM antes. Os arquivos ficam no seu dispositivo.

Como um patch IPS não consegue identificar qual ROM espera, confira se você está usando o arquivo certo primeiro.

<!-- START doctoc -->
## Table of contents

- [O que você precisa](#o-que-voc%C3%AA-precisa)
- [Aplicar o patch IPS](#aplicar-o-patch-ips)
- [Conferir a ROM você mesmo](#conferir-a-rom-voc%C3%AA-mesmo)
- [Cabeçalhos e patches IPS](#cabe%C3%A7alhos-e-patches-ips)
- [IPS32 e ROMs grandes](#ips32-e-roms-grandes)
- [Testar com arquivos de prática](#testar-com-arquivos-de-pr%C3%A1tica)
- [Testar a ROM modificada](#testar-a-rom-modificada)
- [Relacionado](#relacionado)

<!-- END doctoc -->

## O que você precisa

- O patch `.ips` ou `.ips32`. Ele contém apenas as alterações, não o jogo.
- Sua própria cópia da ROM indicada pelo autor do patch.
- As notas do autor: região, revisão, se a ROM precisa de um cabeçalho de copiador extra de 512 bytes e um checksum (uma impressão digital do arquivo) quando fornecido.

Um ZIP ou 7z que contenha qualquer um dos arquivos funciona como está.

## Aplicar o patch IPS

1. Abra o [Aplicar](https://rom-weaver.com/apply-rom-patches).
2. Solte a ROM e o arquivo `.ips` em **Entradas** ou escolha **Adicionar arquivos**.
3. Aguarde o fim de **Calculando checksums**.
4. [Confira a ROM você mesmo](#conferir-a-rom-voc%C3%AA-mesmo). A linha **Info do arquivo** do cartão do patch mostra **Pronto, não verificado** para qualquer ROM, porque o patch não tem checksum para comparar. Na visualização **Simples**, também mostra **IPS**.
5. Escolha **Aplicar e baixar** e salve a ROM modificada.

O download é nomeado pela ROM e pelo patch, como `game [hack].sfc`. Sua ROM original não é alterada. [Escolher a saída e aplicar](apply-rom-patches.md) cobre o nome do arquivo, a saída ZIP ou 7z e outras opções.

## Conferir a ROM você mesmo

Um patch IPS não guarda checksum da ROM, do resultado nem dele mesmo. O Aplicar modifica uma ROM errada sem aviso. Um download concluído não prova que a ROM era a certa.

Quando o autor fornece um CRC32, MD5 ou SHA-1, deixe o Aplicar compará-lo:

1. Abra **Info do arquivo** no cartão do patch.
2. Ao lado de **Entrada: ROM original (detectada)** (ou **Entrada: Detecção automática**), abra **Adicionar** e escolha o tipo de checksum.
3. Cole o valor do autor e pressione Enter.

A ROM certa mostra **Corresponde à ROM**. Uma ROM errada mostra **Este patch precisa de outra ROM** e bloqueia **Aplicar e baixar**. [Corrigir erros de checksum de uma ROM](fix-checksum-errors.md) lista as causas; uma ROM nova solta em **Entradas** substitui a errada.

Quando o autor não fornece checksum, confira região e revisão pelas notas dele. Depois [teste o resultado](#testar-a-rom-modificada) antes de confiar nele.

## Cabeçalhos e patches IPS

Alguns dumps de cartucho começam com um cabeçalho de copiador (512 bytes extras adicionados por aparelhos antigos de backup). Ele desloca todas as posições em que um patch IPS escreve.

O rom-weaver lê o patch em busca de pistas sobre qual formato ele espera. Uma pista não é uma prova. Mantenha a escolha automática em **Cabeçalho da ROM**, a menos que o autor diga o contrário; [Diferenças de cabeçalho de cartucho](fix-checksum-errors.md#diferen%C3%A7as-de-cabe%C3%A7alho-de-cartucho) cobre os controles.

## IPS32 e ROMs grandes

Um patch IPS não consegue iniciar uma alteração em 16 MiB ou além disso. Patches para arquivos maiores usam IPS32, com a extensão `.ips32`. Os passos acima valem para ambos.

## Testar com arquivos de prática

1. Salve [hello-world.nes](https://rom-weaver.com/hello-world.nes), uma pequena ROM homebrew, e [hello-to-rom.ips](../../samples/practice-patches/hello-to-rom.ips), um patch de 18 bytes.
2. Adicione ambos ao [Aplicar](https://rom-weaver.com/apply-rom-patches).
3. Abra **Info do arquivo** no cartão do patch. Ao lado de **Entrada: ROM original (detectada)** (ou **Entrada: Detecção automática**), abra **Adicionar**, escolha **CRC32** e cole `3e30b9b3`. O patch IPS não consegue verificá-lo para você, então isso permite que o Aplicar faça a verificação.
4. Escolha **Aplicar e baixar**.

A mensagem do jogo muda de `HELLO WORLD` para `ROM WORLD`. A ROM modificada continua com 24.592 bytes. Para conferi-la no [Checksum de arquivo](https://rom-weaver.com/file-checksum), cole `888a122bc19f2146fb459420f99166b3649a7029` em **Comparar com um checksum esperado**.

## Testar a ROM modificada

Quando o Aplicar terminar, escolha **Jogar** para jogar o resultado no navegador. [Testar um resultado do Aplicar](test-roms-in-browser.md) explica o que esse teste prova e o que não prova.

## Relacionado

- [Aplicar vários patches em ordem](apply-rom-patches.md): hacks que trazem vários patches.
- [Converter IPS em BPS](../../how-to/convert-patch-format-browser.md) (em inglês): acrescente checksums a um patch que você publica.
- [Criar um patch de ROM](../../how-to/create-rom-patches.md) (em inglês): publique o seu próprio IPS.
- [IPS e outros formatos comparados](../../explanation/patch-formats.md#ips-and-ips32) (em inglês): por que o IPS não tem verificações.
- [Aplicar patches com a CLI](../../how-to/cli-apply.md) (em inglês): o mesmo trabalho em um terminal.
- Outros formatos: [BPS](apply-bps-patch-browser.md), [UPS](../../how-to/apply-ups-patch-browser.md) (em inglês) e [xdelta](apply-xdelta-patch-browser.md). Para o restante, veja [aplicar um patch em uma ROM](apply-rom-patches.md).
