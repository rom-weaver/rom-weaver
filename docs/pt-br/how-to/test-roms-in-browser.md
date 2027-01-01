# Jogar e testar ROMs no navegador

Jogue ROMs locais e jogos com patch no navegador com o emulador integrado do ROM Weaver, sem envios nem conta. Os saves ficam no seu navegador.

<!-- START doctoc -->
## Table of contents

- [Plataformas compatíveis](#plataformas-compat%C3%ADveis)
- [Carregar uma ROM](#carregar-uma-rom)
- [Testar um resultado do Aplicar](#testar-um-resultado-do-aplicar)
- [Saves e gravação](#saves-e-grava%C3%A7%C3%A3o)
- [Exportar e restaurar saves](#exportar-e-restaurar-saves)
- [Tela cheia e outros recursos](#tela-cheia-e-outros-recursos)
- [Jogar com um amigo](#jogar-com-um-amigo)
- [MSU-1, servidores e armazenamento](#msu-1-servidores-e-armazenamento)

<!-- END doctoc -->

## Plataformas compatíveis

O emulador do navegador roda jogos destes sistemas:

- Nintendo: NES, Famicom Disk System, SNES, Game Boy, Game Boy Color, GBA, Virtual Boy, Nintendo 64, DS, 3DS, GameCube e Wii.
- Sega: Master System, Game Gear, Mega Drive, 32X e Saturn.
- Atari: 2600, 7800 e Lynx.
- NEC: PC Engine, TurboGrafx-16 e SuperGrafx.
- SNK: Neo Geo Pocket e Neo Geo Pocket Color.
- Bandai: WonderSwan e WonderSwan Color.
- Sony: PlayStation, PlayStation 2 e PSP.

Para Dreamcast ou Sega CD, você precisa de um emulador dessa plataforma. Converter, aplicar patch ou identificar uma ROM no ROM Weaver não significa que o player do navegador a suporte. A [compatibilidade do emulador](../../reference/emulator-support.md) (em inglês) lista os limites exatos das plataformas e dos núcleos. Há também guias por console para [PlayStation 2](../../how-to/play-ps2-games-browser.md), [GameCube e Wii](../../how-to/play-gamecube-wii-games-browser.md) e [Nintendo 3DS](../../how-to/play-3ds-roms-browser.md) (em inglês).

## Carregar uma ROM

1. Abra o [ROM Emulator](https://rom-weaver.com/rom-emulator).
2. Solte uma ROM em **Load a game** ou selecione essa área para escolher um arquivo. Um ZIP ou 7z também funciona — se contiver vários jogos, escolha um. Uma folha `.cue` e seus arquivos de trilha `.bin` contam como uma única opção.
3. Se o player mostrar **Jogar**, selecione-o.
4. Use a barra de controle ao lado do jogo para salvar, abrir ou entrar no **Menu**. O Menu pausa o jogo. Selecione **Continuar** para voltar.

O jogo pausa quando você sai da página ou bloqueia a tela, e continua ao voltar. Se o Safari ficar sem som depois disso, toque uma vez. No iPhone e no iPad, o jogo mantém o som no modo silencioso.

**Menu** tem as seções **Jogo**, **Estados salvos**, **Jogo salvo**, **Imagem**, **Captura**, **Controles**, **Trapaças** e **Opções do core**. **Buscar opção** pesquisa em todas elas.

CHDs de PlayStation, PlayStation 2 e Mega Drive (Genesis) abrem diretamente; CHDs de outros consoles, incluindo Saturn, são extraídos primeiro. Um CHD identificado como Sega CD ou Mega-CD não tem núcleo incluído e não roda aqui.

Se precisar de um arquivo de prática, abra o [ROM Emulator guiado](https://rom-weaver.com/rom-emulator?guide=play). Ele carrega uma ROM homebrew pequena de NES deste projeto.

## Testar um resultado do Aplicar

Para testar uma ROM com patch online, envie o resultado do Aplicar direto para o player do navegador:

1. Carregue sua ROM e os patches na [página Aplicar](https://rom-weaver.com/apply-rom-patches).
2. Em **Opções**, mantenha **Abrir o emulador depois de aplicar** em **Com um botão** (ou escolha **Automaticamente**) e aplique os patches.
3. Selecione **Jogar** quando o Aplicar terminar. Se o botão estiver desativado porque a plataforma não pode ser testada, use outro emulador ou o hardware de destino.
4. Jogue o suficiente para exercitar o conteúdo modificado.
5. Volte ao Aplicar e baixe o resultado se ainda não baixou.

**Abrir o emulador depois de aplicar** pode abrir o emulador automaticamente ou ocultar o botão dele. O Aplicar pula o teste automático em plataformas não compatíveis. O botão desativado nomeia a plataforma não suportada. Use **Baixar depois de aplicar** para escolher se o Aplicar baixa o resultado automaticamente.

Um teste de emulador não prova que todas as partes de um patch funcionam. Mantenha o original limpo e teste os caminhos importantes no hardware de destino quando possível. Para confirmar o dump exato, use [Checksum de arquivo](../../how-to/checksum-roms-browser.md) ou [Identificar](../../how-to/identify-roms-browser.md) (ambos em inglês); um jogo que inicia não prova o checksum.

## Saves e gravação

O ROM Weaver guarda dois tipos de progresso: **save states** (capturas instantâneas do emulador no seu momento exato) e **saves do jogo** (saves feitos dentro do próprio jogo, muitas vezes chamados de SRAM).

**Salvar** na barra do player guarda um save state no próximo slot livre. Quando os nove slots estão ocupados, **Salvar** substitui o slot contornado. Selecione **Abrir** para ver os slots como imagens e escolha uma imagem para voltar a ela. **Desfazer** reverte uma gravação, abertura ou exclusão.

Uma mensagem com **Desfazer** fica até você fechá-la, fazer outra coisa que possa ser desfeita ou salvar por cima do slot que ela restaura. **Desfazer** depois de abrir um save state ou reiniciar descarta o progresso feito desde então.

Observação: o ROM Weaver 0.30.0 atualizou seus motores de emulador (cores), então save states de uma versão anterior podem não carregar, mas os saves feitos dentro do jogo não são afetados.

Em **Estados salvos**, você pode selecionar o nome de um slot para substituí-lo, baixá-lo ou excluí-lo. **Salvar aqui depois** define onde a próxima gravação escreve. **Onde você parou** guarda o ponto salvo pelo último **Parar**. **Carregar um arquivo de estado** carrega um estado baixado. Os atalhos do emulador usam os mesmos slots.

O save do jogo (SRAM) é armazenado enquanto você joga. **Jogo salvo** lista os saves recentes e marca o que está em uso. Selecione um anterior para reiniciar o jogo a partir dele. **Jogos salvos a manter** define quantos a lista guarda: 3, 5, 10 ou 20. Você também pode exportar ou importar um arquivo de save ali. PlayStation 2, PSP, GameCube, Wii e Nintendo 3DS não têm lista: eles gravam em um cartão compartilhado ou em pastas.

Save states e SRAM ficam neste navegador. Cada save usa o SHA-1 da ROM como identidade; por isso a mesma ROM encontra seu save mesmo depois de renomear o arquivo. Um disco de PlayStation, Saturn ou GameCube também encontra seu save depois de compactar ou extrair, por exemplo de BIN para CHD ou de ISO para RVZ. [IDs de save do navegador](../../reference/emulator-support.md#browser-save-ids) (em inglês) lista os formatos que compartilham um save.

## Exportar e restaurar saves

Exporte um save antes de limpar os dados do navegador ou mudar para outro navegador. Os saves feitos dentro dos jogos de Nintendo 3DS ficam em pastas e não aparecem em **Saves do emulador**.

1. Carregue a ROM na [página do ROM Emulator](https://rom-weaver.com/rom-emulator).
2. Crie um save state pela barra do player ou salve dentro do jogo.
3. Abra **Configurações** e selecione **Saves e armazenamento**. Em um celular, abra **Menu** → **Armazenamento**.
4. Encontre a ROM em **Saves do emulador**.
5. Selecione **Exportar** e guarde o arquivo ZIP baixado.

Para restaurar o save em um navegador que tenha a mesma ROM, abra **Configurações** → **Saves e armazenamento**, selecione **Importar save**, escolha o ZIP exportado pelo ROM Weaver e selecione **Importar**. Confirme que o nome da ROM e o SHA-1 aparecem em **Saves do emulador** e carregue a mesma ROM no emulador. O save do jogo carrega automaticamente; para um save state, selecione **Abrir** na barra do player e depois a imagem do slot.

Um backup só substitui o save do jogo se contiver um. Se contiver apenas save states, o save do jogo é mantido. Os slots ausentes do backup também permanecem neste dispositivo. Isso vale para cópias em conflito: para cada slot já neste dispositivo, o estado mais recente vence (e se faltar o horário de salvamento em um dos dois, o dispositivo mantém o estado local).

**Saves e armazenamento** também aceita a exportação JSON sem compressão mais antiga. Para fazer backup de todos os jogos, selecione **Exportar saves e configurações** (sem ajustes personalizados do emulador, o botão mostra **Exportar todos os saves**). O ZIP guarda um backup JSON por jogo, além de configurações, controles, substituições e trapaças; jogos que não podem ser exportados ficam de fora e o painel mostra o nome deles. Você também pode soltar um ZIP ou JSON exportado em qualquer página: **Saves e armazenamento** abre com o arquivo pronto para importar.

## Tela cheia e outros recursos

Selecione **Ampliar** na barra do player para entrar em tela cheia, e **Sair** para sair. Com um mouse, a barra flutua sobre a imagem e se esconde após 3 segundos sem movimento. No iPhone e no iPad, o botão usa um player de toda a viewport; o Safari não oferece tela cheia para esse tipo de conteúdo. Um player estreito mostra menos botões; as outras ações ficam em **Menu**.

Selecione **Escolher outra ROM** para substituir o jogo atual. Selecione **Parar** na barra do player para parar o jogo. O ROM Weaver guarda sua posição e o save do jogo e mantém a ROM: selecione **Continuar** para voltar ao mesmo ponto ou **Começar do início** para reiniciar o jogo. Depois de recarregar ou fechar a página, adicione a mesma ROM para ter **Continuar** de novo.

Um jogo pausado com mais de 128 MiB, como uma imagem de disco, fecha quando outra ação começa, por exemplo Aplicar ou Compactar. Ele também fecha se você adicionar mais de 1 GiB de arquivos de uma vez em outra página. Um aviso nas outras páginas alerta enquanto esse jogo está pausado. O save do jogo é mantido, mas o progresso desde o último salvamento se perde; carregue o jogo de novo para continuar.

## Jogar com um amigo

Duas pessoas podem jogar o mesmo jogo pela internet. O jogo roda no seu dispositivo. A outra pessoa o vê como vídeo e joga como jogador 2, então não precisa de nenhuma ROM. Este é um recurso alfa e pode não funcionar em todos os dispositivos ou redes.

1. Abra **Configurações** e ative **Ativar ferramentas alfa**.
2. Inicie um jogo para dois jogadores.
3. Selecione **Menu**. Em **Jogo**, encontre **Jogar com um amigo (alfa)** e selecione **Convidar**.
4. Envie o link que aparece abaixo do player. Mantenha a página aberta e visível: em segundo plano, o jogo pausa.
5. A outra pessoa abre o link e seleciona **Entrar**. Ela não precisa ativar as ferramentas alfa.

Selecione **Parar de compartilhar** para encerrar. Reiniciar ou parar o jogo também encerra a conexão.

Se não conseguirem se conectar, tentem outra rede, como o Wi-Fi de casa. Algumas redes móveis, de empresas e de hotéis recusam uma conexão direta. [Playing with a friend](../../legal/privacy.md#playing-with-a-friend) (em inglês) explica quais dados ficam visíveis.

## MSU-1, servidores e armazenamento

O emulador também aceita pacotes de áudio MSU-1 para jogos de Super Nintendo, ROMs de uma pasta local e do seu próprio servidor, e gravação em servidores WebDAV. Esses recursos, os outros ajustes e como resolver um jogo que não inicia estão no [guia completo](../../how-to/test-roms-in-browser.md) (em inglês).

Se faltar espaço ou memória, feche outras abas pesadas, libere espaço em disco ou desative **Guardar saves do emulador neste dispositivo** em **Configurações**. Novos save states e SRAM não serão armazenados; os existentes ficam em **Saves e armazenamento** até você excluí-los.
