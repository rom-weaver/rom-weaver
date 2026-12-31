# Jogar e testar ROMs no navegador

Jogue ROMs locais e jogos com patch no navegador com o emulador do rom-weaver, sem uploads nem conta. Os saves ficam no seu navegador.

<!-- START doctoc -->
## Table of contents

- [Plataformas compatíveis](#plataformas-compat%C3%ADveis)
- [Carregar uma ROM](#carregar-uma-rom)
- [Testar um resultado do Aplicar](#testar-um-resultado-do-aplicar)
- [Saves e gravação](#saves-e-grava%C3%A7%C3%A3o)
- [Exportar e restaurar saves](#exportar-e-restaurar-saves)
- [Tela cheia e outros recursos](#tela-cheia-e-outros-recursos)
- [MSU-1, servidores e armazenamento](#msu-1-servidores-e-armazenamento)

<!-- END doctoc -->

## Plataformas compatíveis

O emulador do navegador usa o EmulatorJS e joga games destes sistemas:

- Nintendo: NES, Famicom Disk System, SNES, Game Boy, Game Boy Color, GBA, Virtual Boy, Nintendo 64, DS, 3DS, GameCube e Wii.
- Sega: Master System, Game Gear, Mega Drive, 32X e Saturn.
- Atari: 2600, 7800 e Lynx.
- NEC: PC Engine, TurboGrafx-16 e SuperGrafx.
- SNK: Neo Geo Pocket e Neo Geo Pocket Color.
- Bandai: WonderSwan e WonderSwan Color.
- Sony: PlayStation, PlayStation 2 e PSP.

Para Dreamcast ou Sega CD, você precisa de um emulador dessa plataforma. Converter, aplicar patch ou identificar uma ROM no rom-weaver não significa que o player do navegador a suporte. A [compatibilidade do emulador do navegador](../../reference/formats.md#browser-emulator-support) (em inglês) lista os limites exatos das plataformas e dos núcleos.

## Carregar uma ROM

1. Abra o [ROM Emulator](https://rom-weaver.com/rom-emulator).
2. Solte uma ROM em **Load a game** ou selecione essa área para escolher um arquivo.
3. Se o player mostrar **START GAME**, selecione-o. Em dispositivos de toque, esse toque pode ser necessário antes da reprodução começar.
4. Use a barra de controle abaixo do jogo, ou acima dele em um dispositivo de toque. **Menu** pausa o jogo e abre ao lado dele. Selecione **Continuar**, ou **Menu** de novo, para voltar.

O menu tem as seções **Jogo**, **Estados salvos**, **Jogo salvo**, **Imagem**, **Captura**, **Controles**, **Trapaças** e **Opções do core**. Um player estreito escolhe a seção em uma lista. A busca encontra ajustes em todas elas.

O jogo pausa com o som quando você muda para outro app ou aba ou bloqueia a tela, e continua ao voltar. No iPhone e no iPad, mantém o som no modo silencioso.

Você também pode adicionar um arquivo ZIP ou 7z. Se o arquivo contiver várias ROMs, escolha uma para jogar. A folha de faixas e suas faixas formam uma única opção. Um CHD de PlayStation, Mega Drive ou Genesis abre sem extração, assim como um CHD de PlayStation 2. Um CHD identificado como Sega CD ou Mega-CD não tem núcleo incluído e não é jogado.

Se precisar de um arquivo de prática, abra o [ROM Emulator guiado](https://rom-weaver.com/rom-emulator?guide=play). Ele carrega uma ROM homebrew pequena de NES deste projeto.

## Testar um resultado do Aplicar

Para testar uma ROM com patch online, envie o resultado do Aplicar direto para o player do navegador:

1. Carregue sua ROM e os patches na [página Aplicar](https://rom-weaver.com/apply-rom-patches).
2. Em **Opções**, mantenha **Abrir o emulador depois de aplicar** em **Com um botão** (ou escolha **Automaticamente**) e aplique os patches.
3. Selecione **Jogar** quando o Aplicar terminar. Se o botão estiver desativado porque a plataforma não pode ser testada, use outro emulador ou o hardware de destino.
4. Jogue o suficiente para exercitar o conteúdo modificado.
5. Volte ao Aplicar e baixe o resultado se ainda não baixou.

**Abrir o emulador depois de aplicar** pode abrir o emulador automaticamente ou ocultar o botão dele. O Aplicar pula o teste automático em plataformas não compatíveis. O botão desativado nomeia a plataforma não suportada.

Um teste de emulador não prova que todas as partes de um patch funcionam. Mantenha o original limpo e teste os caminhos importantes no hardware de destino quando possível. Para confirmar o dump exato, use [Checksum de arquivo](../../how-to/checksum-roms-browser.md) ou [Identificar](../../how-to/identify-roms-browser.md) (ambos em inglês); um jogo que inicia não prova o checksum.

## Saves e gravação

**Salvar** na barra do player guarda um save state no próximo slot livre. Quando os nove slots estão ocupados, **Salvar** substitui o slot contornado. Selecione **Abrir** para ver os slots como imagens e escolha uma imagem para voltar a ela. **Desfazer** reverte uma gravação, abertura ou exclusão. Uma mensagem com **Desfazer** fica até você fechá-la, fazer outra coisa que possa ser desfeita ou salvar por cima do slot que ela restaura. **Desfazer** depois de abrir um save state ou reiniciar descarta o progresso feito desde então.

O rom-weaver 0.30.0 substituiu o emulador e os núcleos de todos os sistemas. Ao carregar um save state de uma versão anterior, o jogo pode não continuar corretamente. Isso não afeta os saves feitos dentro do jogo.

Em **Estados salvos**, você pode selecionar o nome de um slot para substituí-lo, baixá-lo ou excluí-lo. **Salvar aqui depois** define onde a próxima gravação escreve. **Onde você parou** guarda o ponto salvo pelo último **Parar**. **Carregar um arquivo de estado** carrega um estado baixado. Os atalhos do emulador usam os mesmos slots.

O save do jogo (SRAM) é armazenado enquanto você joga. **Jogo salvo** lista os saves recentes e marca o que está em uso. Selecione um anterior para reiniciar o jogo a partir dele. **Jogos salvos a manter** define quantos a lista guarda: 3, 5, 10 ou 20. Você também pode exportar ou importar um arquivo de save ali. PlayStation 2, PSP, GameCube, Wii e Nintendo 3DS não têm lista: eles gravam em um cartão compartilhado ou em pastas.

Save states e SRAM ficam neste navegador. Cada save usa o SHA-1 da ROM como identidade; por isso a mesma ROM encontra seu save mesmo depois de renomear o arquivo. Um disco de PlayStation, Saturn ou GameCube também encontra seu save depois de compactar ou extrair, por exemplo de BIN para CHD ou de ISO para RVZ. [IDs de save do navegador](../../reference/formats.md#browser-save-ids) (em inglês) lista os formatos que compartilham um save.

## Exportar e restaurar saves

Exporte um save antes de limpar os dados do navegador ou mudar para outro navegador. Os saves feitos dentro dos jogos de Nintendo 3DS ficam em pastas e não aparecem em **Saves do emulador**.

1. Carregue a ROM na [página do ROM Emulator](https://rom-weaver.com/rom-emulator).
2. Crie um save state pela barra do player ou salve dentro do jogo.
3. Abra **Configurações** e selecione **Saves e armazenamento**. Em um celular, abra **Menu** → **Armazenamento**.
4. Encontre a ROM em **Saves do emulador**.
5. Selecione **Exportar** e guarde o arquivo ZIP baixado.

Para restaurar o save em um navegador que tenha a mesma ROM, abra **Configurações** → **Saves e armazenamento**, selecione **Importar save**, escolha o ZIP exportado pelo rom-weaver e selecione **Importar**. Confirme que o nome da ROM e o SHA-1 aparecem em **Saves do emulador** e carregue a mesma ROM no emulador. O save do jogo carrega automaticamente; para um save state, selecione **Abrir** na barra do player e depois a imagem do slot.

O backup só substitui o save do jogo se contiver um. Os slots ausentes do backup permanecem neste dispositivo. Isso também vale para cópias em conflito. Além disso, ao importar uma cópia em conflito, cada slot ocupado mantém o estado mais recente. Se faltar um dos horários de salvamento, o dispositivo mantém o estado local.

**Saves e armazenamento** também aceita a exportação JSON sem compressão mais antiga. Com **Exportar todos os saves**, você guarda todos os saves. Mantenha o ZIP separado dos dados do navegador. Ele contém um backup JSON por jogo. Um jogo cujo save não pode ser exportado fica de fora, e o painel mostra o nome dele. Importe o ZIP para restaurar todos os saves dele; a página diz quantos foram importados. Você também pode soltar um ZIP ou JSON exportado em qualquer página: **Saves e armazenamento** abre com o arquivo pronto para importar.

## Tela cheia e outros recursos

Selecione **Ampliar** na barra do player para entrar em tela cheia, e **Sair** para sair. Com um mouse, a barra flutua sobre a imagem e se esconde após 3 segundos sem movimento. No iPhone e no iPad, o botão usa um player de toda a viewport; o Safari não oferece tela cheia para esse tipo de conteúdo. Um player estreito mostra menos botões; as outras ações ficam em **Menu**.

Selecione **Escolher outra ROM** para substituir o jogo atual. Selecione **Parar** na barra do player para parar o jogo. O rom-weaver guarda sua posição e o save do jogo e mantém a ROM: selecione **Continuar** para voltar ao mesmo ponto ou **Começar do início** para reiniciar o jogo. Depois de recarregar ou fechar a página, adicione a mesma ROM para ter **Continuar** de novo.

Um jogo pausado com mais de 128 MiB, como uma imagem de disco, fecha quando outra ação começa, por exemplo Aplicar ou Compactar. Ele também fecha se você adicionar mais de 1 GiB de arquivos de uma vez em outra página. Um aviso nas outras páginas alerta enquanto esse jogo está pausado. O save do jogo é mantido, mas o progresso desde o último salvamento se perde; carregue o jogo de novo para continuar.

## MSU-1, servidores e armazenamento

O emulador também aceita pacotes de áudio MSU-1 para jogos de Super Nintendo, ROMs de uma pasta local e do seu próprio servidor, e gravação em servidores WebDAV. Esses recursos, os outros ajustes e como resolver um jogo que não inicia estão no [guia completo](../../how-to/test-roms-in-browser.md) (em inglês).

Se faltar espaço ou memória, feche outras abas pesadas, libere espaço em disco ou desative **Guardar saves do emulador neste dispositivo** em **Configurações**. Novos save states e SRAM não serão armazenados; os existentes ficam em **Saves e armazenamento** até você excluí-los.
