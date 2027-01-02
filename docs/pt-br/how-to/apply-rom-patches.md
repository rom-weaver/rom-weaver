# Patch em ROM online: BPS, IPS, UPS e xdelta

Aplique uma tradução, um ROM hack ou outro patch na sua própria cópia de um jogo com este [aplicador de patches online](https://rom-weaver.com/apply-rom-patches) gratuito. Sem envios de arquivos.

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

1. Abra o [Aplicar](https://rom-weaver.com/apply-rom-patches) e solte os dois arquivos em **Entradas** ou escolha **Adicionar arquivos**. Uma pasta, ZIP, 7z ou RAR também funciona. Se perguntar, escolha o arquivo indicado pelo autor.
2. Aguarde **Propriedades** no cartão do patch (depois de **Calculando checksums**): uma marca de verificação significa que a ROM corresponde (se disser que a entrada corresponde ao que este patch produz, o patch já foi aplicado); **Pronto, não verificado** significa que o formato não verifica sozinho (confira o checksum no [Checksum de arquivo](https://rom-weaver.com/file-checksum)); e **Este patch precisa de outra ROM** exige [corrigir a divergência](fix-checksum-errors.md) primeiro.
3. Escolha **Aplicar e baixar**. Você recebe um arquivo novo, e o seu original continua igual.
4. Se **Jogar** estiver disponível, selecione-o para [testar o resultado](test-roms-in-browser.md#testar-um-resultado-do-aplicar).

Guarde sua cópia limpa. Você vai precisar dela para a próxima versão do patch. Um arquivo `.bps`, `.ips` ou `.ups` é um patch, não um jogo; o emulador só abre a ROM gerada depois da aplicação.

Ainda não tem arquivos? Abra a [prática guiada](https://rom-weaver.com/apply-rom-patches?guide=apply) e pressione **Usar arquivos de prática** para carregar uma ROM homebrew e dois patches.

## O que você precisa

- **O patch**, como um arquivo `.bps`, `.ips`, `.ups`, `.xdelta`, `.ppf` ou de outro [formato compatível](../../reference/formats.md#patch-formats) (em inglês). Ele guarda só as alterações, então um emulador não consegue executá-lo. Você pode deixá-lo compactado em ZIP.
- **Sua própria cópia da versão exata indicada pelo autor**, com a mesma região e revisão.

Se o jogo for de GameCube, Wii, PS2, 3DS, Game Boy Advance, Super Nintendo, NES, Nintendo DS ou PlayStation 1, veja o guia do seu console (em inglês): [GameCube e Wii](../../how-to/patch-gamecube-wii-games-browser.md), [PS2](../../how-to/patch-ps2-games-browser.md), [3DS](../../how-to/patch-3ds-roms-browser.md), [Game Boy Advance](../../how-to/patch-gba-roms-browser.md), [Super Nintendo](../../how-to/patch-snes-roms-browser.md), [NES](../../how-to/patch-nes-roms-browser.md), [Nintendo DS](../../how-to/patch-ds-roms-browser.md) ou [PlayStation 1](../../how-to/patch-ps1-games-browser.md). Um dump criptografado de 3DS e um descriptografado são arquivos diferentes. Um patch feito para um não funciona no outro.

Leia as notas do autor antes de começar. Procure um checksum (a impressão digital do arquivo), se a ROM precisa de um cabeçalho (512 bytes extras em alguns dumps de cartucho) e a ordem quando houver vários patches. Compare o checksum, não o nome do arquivo. [Como funciona a aplicação de patches](../../explanation/how-patching-works.md#what-a-checksum-proves-and-what-a-filename-does-not) (em inglês) explica por quê.

## O que cada formato verifica

| Formato | Verificação da ROM original |
| --- | --- |
| BPS e UPS | O patch guarda o CRC32 da ROM certa, e o Aplicar compara para você |
| xdelta e VCDIFF | Depende de como o patch foi criado; compare também o checksum publicado pelo autor |
| IPS e IPS32 | Nenhuma; compare o checksum publicado pelo autor no [Checksum de arquivo](https://rom-weaver.com/file-checksum) |
| PPF | Tamanho ou bloco de amostra conforme a versão; veja o [guia de PPF](../../how-to/apply-ppf-patch-browser.md) (em inglês) |

Com IPS, a aplicação pode terminar sem erro mesmo na ROM errada.

## Aplicar vários patches em ordem

Os patches são aplicados de cima para baixo. Defina **Se aplica a** em cada patch para escolher o que ele altera: mantenha **Automático** para o ROM Weaver descobrir qual arquivo cada patch espera, escolha **ROM original** para a origem limpa ou escolha **Resultado do patch anterior** para o resultado anterior. Depois que as verificações rodarem, **Automático** mostra o que foi detectado, como **ROM original (detectada)**.

Arraste a alça numerada para reordenar e siga a ordem indicada pelo autor. Ative ou desative patches opcionais apenas em combinações testadas.

Confira **Propriedades** de novo depois de mudar a ordem, as entradas ou os botões de ativação. As verificações de entrada mostram o que um patch espera antes de rodar; as verificações de saída embutidas mostram o que um patch produz sozinho, não necessariamente o resultado final depois que vários patches rodam juntos.

## Escolher a saída

1. Em **Aplicar**, digite o nome do arquivo sem a extensão; o formato adiciona a extensão.
2. Mantenha o formato da própria ROM, escolha um formato de disco compactado (como **.chd**), escolha os arquivos brutos do disco (**.bin/.cue**, **.gdi**, **.iso** ou **Nenhum** para um CHD de CD não identificado) ou escolha **.zip** ou **.7z**. Discos com vários arquivos são baixados juntos em um ZIP sem compactação.
3. Abra **Opções** se precisar ajustar a compactação, **Cabeçalho da saída**, **Abrir o emulador depois de aplicar** ou **Dividir BIN por faixa**.
4. Escolha **Aplicar e baixar** e salve o arquivo novo.

## Se a ROM não corresponder

O Aplicar mostra **Este patch precisa de outra ROM** e para. O cartão informa o que o patch **Precisa de** e o que **Você adicionou**. As causas mais comuns são região ou revisão erradas, ROM já modificada, cabeçalho de copiador sobrando ou faltando ou patches na ordem errada.

Selecione **Escolher outra ROM** para trocá-la. **Aplicar o patch mesmo assim** ignora a verificação após uma confirmação, mas não conserta a ROM: o jogo pode não iniciar ou falhar mais adiante. A opção **Só aplicar patches em ROMs com checksum correspondente**, em **Configurações**, vem ativada por padrão; ativar **Sempre aplicar o patch mesmo assim, em todos os patches. Você pode mudar isso em Configurações.** nessa caixa de diálogo a desativa.

Se o cartão mostrar **O arquivo de patch está danificado**, baixe o patch de novo e escolha **Substituir patch** no menu **Ações do patch**.

[Corrigir erros de checksum de uma ROM](fix-checksum-errors.md) trata de cada causa em ordem.

## Testar o resultado

Escolha **Jogar** para testar a ROM modificada no navegador ou abra-a no seu emulador. Teste as partes que o patch altera: chegar à tela de título não prova que tudo funciona.

O [guia completo (em inglês)](../../how-to/apply-rom-patches.md) cobre trapaças, patches de Dreamcast e áudio MSU-1. Ele também explica como criar um patch combinado.
