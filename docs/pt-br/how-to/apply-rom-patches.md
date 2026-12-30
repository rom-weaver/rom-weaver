# Patch em ROM online: BPS, IPS, UPS e xdelta

Aplique uma tradução, um ROM hack ou outro patch no navegador com este [aplicador de patches online](https://rom-weaver.com/apply-rom-patches). É gratuito, não pede conta e não envia seus arquivos.

<!-- START doctoc -->
## Table of contents

- [Aplicar o patch em quatro etapas](#aplicar-o-patch-em-quatro-etapas)
- [O que você precisa](#o-que-voc%C3%AA-precisa)
- [O que cada formato verifica](#o-que-cada-formato-verifica)
- [Aplicar vários patches em ordem](#aplicar-v%C3%A1rios-patches-em-ordem)
- [Escolher a saída](#escolher-a-sa%C3%ADda)
- [Se a ROM não corresponder](#se-a-rom-n%C3%A3o-corresponder)
- [Testar o resultado](#testar-o-resultado)

<!-- END doctoc -->

## Aplicar o patch em quatro etapas

1. Abra o [Aplicar](https://rom-weaver.com/apply-rom-patches).
2. Solte a ROM original e o patch em **Entradas** ou escolha **Adicionar arquivos**.
3. Aguarde o fim de **Calculando checksums** e abra **Verificações** no cartão do patch.
4. Escolha **Aplicar e baixar** e salve a ROM modificada.

Sua ROM original não é alterada. Um arquivo `.bps`, `.ips` ou `.ups` é um patch, não um jogo. O emulador só abre a ROM criada depois da aplicação.

Ainda não tem arquivos? Abra a [prática guiada](https://rom-weaver.com/apply-rom-patches?guide=apply) e pressione **Usar arquivos de prática** para carregar uma ROM homebrew e dois patches.

## O que você precisa

- **ROM original:** sua própria cópia do jogo, na versão exata indicada pelo autor do patch.
- **Patch:** o arquivo `.bps`, `.ips`, `.ups`, `.xdelta`, `.ppf` ou de outro [formato compatível](../../reference/formats.md#patch-formats) (em inglês).

Um ZIP, 7z ou RAR com qualquer um dos dois funciona sem descompactar antes.

Se o jogo for de GameCube, Wii, PS2, 3DS, Game Boy Advance, Super Nintendo, Nintendo DS ou PlayStation 1, veja o guia do seu console (em inglês): [GameCube e Wii](../../how-to/patch-gamecube-wii-games-browser.md), [PS2](../../how-to/patch-ps2-games-browser.md), [3DS](../../how-to/patch-3ds-roms-browser.md), [Game Boy Advance](../../how-to/patch-gba-roms-browser.md), [Super Nintendo](../../how-to/patch-snes-roms-browser.md), [Nintendo DS](../../how-to/patch-ds-roms-browser.md) ou [PlayStation 1](../../how-to/patch-ps1-games-browser.md). Um dump criptografado de 3DS e um descriptografado são arquivos diferentes. Um patch feito para um não funciona no outro.

Confira nas notas do autor a região, a revisão e o checksum. Veja também se a ROM deve ter cabeçalho. Compare o checksum, não o nome do arquivo.

## O que cada formato verifica

| Formato | Verificação da ROM original |
| --- | --- |
| BPS e UPS | O patch guarda o CRC32 da ROM certa, e o Aplicar compara para você |
| xdelta e VCDIFF | Depende de como o patch foi criado; compare também o checksum publicado pelo autor |
| IPS e IPS32 | Nenhuma; compare o checksum publicado pelo autor em [Checksum](https://rom-weaver.com/file-checksum) |
| PPF | Tamanho ou bloco de amostra conforme a versão; veja o [guia de PPF](../../how-to/apply-ppf-patch-browser.md) (em inglês) do aplicador de PPF online |

Com IPS, a aplicação pode terminar sem erro mesmo na ROM errada.

## Aplicar vários patches em ordem

Os patches são aplicados de cima para baixo. Arraste a alça numerada para mudar a ordem e siga a ordem indicada pelos autores. Desative um patch para deixá-lo de fora.

Depois de mudar a ordem, abra **Verificações** de novo. Um patch pode ter sido feito para a ROM original ou para o resultado do patch anterior. Escolha isso em **Se aplica a**, em cada patch, ou mantenha **Automático** para o rom-weaver detectar.

## Escolher a saída

1. Em **Aplicar**, digite o nome do arquivo sem a extensão.
2. Mantenha o formato da própria ROM, a menos que precise de **.zip**, **.7z** ou de um formato de disco compactado.
3. Escolha **Aplicar e baixar**.

## Se a ROM não corresponder

O cartão mostra **Este patch precisa de outra ROM**, e a aplicação fica bloqueada. As causas mais comuns são:

- região ou revisão diferente da que o autor usou;
- ROM que já recebeu outro patch;
- cabeçalho de copiador sobrando ou faltando em uma ROM de Super Nintendo;
- patches na ordem errada.

O cartão informa o que o patch **Precisa de** e o que **Você adicionou**. Selecione **Escolher outra ROM** para trocá-la. **Aplicar o patch mesmo assim** ignora a verificação, mas não conserta a ROM. O jogo pode não iniciar ou falhar mais adiante. A opção **Só aplicar patches em ROMs com checksum correspondente**, em **Configurações**, vem ativada. Se você a desativar, o rom-weaver aplica o patch sem parar para avisar.

Se o cartão mostrar **O arquivo de patch está danificado**, baixe o patch de novo.

[Corrigir erros de checksum](fix-checksum-errors.md) trata de cada causa em ordem.

## Testar o resultado

Escolha **Jogar** para testar a ROM modificada no navegador ou abra-a no seu emulador. Teste as partes que o patch altera: chegar à tela de título não prova que tudo funciona.

O [guia completo (em inglês)](../../how-to/apply-rom-patches.md) cobre trapaças, patches de Dreamcast e áudio MSU-1. Ele também explica como criar um patch combinado.
