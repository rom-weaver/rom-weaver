# Aplicar um patch BPS em uma ROM online

Aplique um patch BPS a uma ROM com a página [Aplicar](https://rom-weaver.com/apply-rom-patches) do rom-weaver. Ela verifica se a sua ROM é a esperada. Os arquivos ficam no seu dispositivo.

<!-- START doctoc -->
## Table of contents

- [O que você precisa](#o-que-voc%C3%AA-precisa)
- [Aplicar o patch BPS](#aplicar-o-patch-bps)
- [O que um patch BPS verifica](#o-que-um-patch-bps-verifica)
- [Se as verificações falharem](#se-as-verifica%C3%A7%C3%B5es-falharem)
- [Testar com arquivos de prática](#testar-com-arquivos-de-pr%C3%A1tica)
- [Testar a ROM modificada](#testar-a-rom-modificada)
- [Relacionado](#relacionado)

<!-- END doctoc -->

## O que você precisa

- O patch `.bps`. Ele contém apenas as alterações, não o jogo.
- Sua própria cópia da ROM indicada pelo autor do patch, com a mesma região e revisão.

Um ZIP ou 7z que contenha qualquer um dos arquivos funciona como está.

## Aplicar o patch BPS

1. Abra o [Aplicar](https://rom-weaver.com/apply-rom-patches).
2. Solte a ROM e o arquivo `.bps` em **Entradas** ou escolha **Adicionar arquivos**.
3. Aguarde o fim de **Calculando checksums**.
4. Leia a linha **Info do arquivo** no cartão do patch. Ela deve mostrar uma marca de verificação. Na visualização **Simples**, também mostra **BPS**.
5. Escolha **Aplicar e baixar** e salve a ROM modificada.

O download é nomeado pela ROM e pelo patch, como `game [hack].sfc`. Sua ROM original não é alterada. [Escolher a saída e aplicar](apply-rom-patches.md) cobre o nome do arquivo, a saída ZIP ou 7z e outras opções.

## O que um patch BPS verifica

Um patch BPS guarda três checksums CRC32 (impressões digitais curtas dos arquivos), e o Aplicar compara cada um para você.

| Checksum guardado | O que uma correspondência prova |
| --- | --- |
| Arquivo do patch | O arquivo `.bps` está completo e não está danificado |
| ROM de origem, com o tamanho | Sua ROM é a que o autor modificou |
| ROM modificada, com o tamanho | O resultado é o que o autor criou |

Abra **Info do arquivo** no cartão do patch para ver os valores. **Entrada** lista os valores da ROM de origem e **Resultado do patch** os da ROM modificada. A marca de verificação significa que a sua ROM corresponde aos valores de entrada.

O Aplicar compara a ROM modificada por último e para com um erro se ela diferir.

## Se as verificações falharem

Com a ROM errada, o cartão do patch diz **Este patch precisa de outra ROM**. Ele nomeia a ROM que o patch precisa e a que você adicionou. **Aplicar e baixar** continua bloqueado. Para comparar os valores você mesmo, abra **Info do arquivo** no cartão da ROM: **Calculado** é a sua ROM e **Esperado** é o que o patch pede.

As causas habituais são a região ou revisão erradas, ou uma cópia que já recebeu outro patch. Toque em **Escolher outra ROM** e selecione a correta; ela substitui a errada. [Corrigir erros de checksum de uma ROM](fix-checksum-errors.md) trata cada causa em ordem.

**Aplicar o patch mesmo assim** ignora a verificação. Ele não conserta a ROM, então o resultado pode não funcionar. Ative **Sempre aplicar o patch mesmo assim, em todos os patches. Você pode mudar isso em Configurações.** antes de confirmar para ignorar a verificação em todos os patches. Para verificar de novo, ative **Só aplicar patches em ROMs com checksum correspondente** em **Configurações**.

Se o cartão mostrar **O arquivo de patch está danificado**, baixe o patch de novo. Depois abra o menu **Ações do patch** no cartão e escolha **Substituir patch**. O Aplicar não consegue verificar a ROM com um patch danificado.

## Testar com arquivos de prática

1. Salve [hello-world.nes](https://rom-weaver.com/hello-world.nes), uma pequena ROM homebrew, e [hello-to-rom.bps](../../samples/practice-patches/hello-to-rom.bps), um patch de 34 bytes.
2. Adicione ambos ao [Aplicar](https://rom-weaver.com/apply-rom-patches).
3. Leia a linha **Info do arquivo**. Ela mostra uma marca de verificação: o patch espera CRC32 `3e30b9b3`, e a ROM o tem.
4. Escolha **Aplicar e baixar**.

A mensagem do jogo muda de `HELLO WORLD` para `ROM WORLD`. A ROM modificada continua com 24.592 bytes. Para conferi-la no [Checksum de arquivo](https://rom-weaver.com/file-checksum), cole `888a122bc19f2146fb459420f99166b3649a7029` em **Comparar com um checksum esperado**.

## Testar a ROM modificada

Quando o Aplicar terminar, escolha **Jogar** para jogar o resultado no navegador. [Testar um resultado do Aplicar](test-roms-in-browser.md) explica o que esse teste prova e o que não prova.

## Relacionado

- [Aplicar vários patches em ordem](apply-rom-patches.md): hacks que trazem vários patches.
- [Converter BPS em IPS](../../how-to/convert-patch-format-browser.md) (em inglês): quando outra ferramenta precisa de outro formato.
- [Criar um patch de ROM](../../how-to/create-rom-patches.md) (em inglês): publique o seu próprio BPS.
- [BPS e outros formatos comparados](../../explanation/patch-formats.md#bps) (em inglês): por que o BPS traz checksums.
- [Aplicar patches com a CLI](../../how-to/cli-apply.md) (em inglês): o mesmo trabalho em um terminal.
- Outros formatos: [IPS](apply-ips-patch-browser.md), [UPS](../../how-to/apply-ups-patch-browser.md) (em inglês) e [xdelta](apply-xdelta-patch-browser.md). Para o restante, veja [aplicar um patch em uma ROM](apply-rom-patches.md).
