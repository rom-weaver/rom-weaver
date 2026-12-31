# Editar saves de Pokémon online

Edite um save de Pokémon no navegador e baixe uma cópia com os checksums reparados. Seu arquivo original não é alterado.

Checksums são os códigos de verificação que os jogos conferem para detectar corrupção.

Funciona com os jogos principais de Red e Blue até Omega Ruby e Alpha Sapphire. As gerações I a III e V editam treinadores, dinheiro e insígnias. A geração IV edita IDs de treinador, gênero, dinheiro e insígnias (não o nome do treinador). A geração VI edita apenas dinheiro, Pontos de Batalha e Poké Miles. [Veja quais jogos funcionam](#quais-jogos-funcionam).

Você precisa do arquivo de save normal dentro do jogo, geralmente `.sav` ou `.srm`. Um save state rápido de emulador não funciona.

<!-- START doctoc -->
## Table of contents

- [Editar o save](#editar-o-save)
- [Testar o save editado](#testar-o-save-editado)
- [Posso editar o save de um ROM hack?](#posso-editar-o-save-de-um-rom-hack)
- [O que você precisa](#o-que-voc%C3%AA-precisa)
- [Quais jogos funcionam?](#quais-jogos-funcionam)
- [Relacionado](#relacionado)

<!-- END doctoc -->

## Editar o save

1. Abra o [Editor de saves](https://rom-weaver.com/rom-save-editor) e adicione seu arquivo de save. Jogou no Emulador daqui? [Abra direto de lá](../../how-to/edit-game-saves.md#other-ways-to-open-a-save) (em inglês).
2. Escolha o jogo se o editor perguntar. Red e Blue compartilham um layout. O mesmo vale para Gold e Silver, Ruby e Sapphire, e FireRed e LeafGreen.
3. Confira o selo de status do save (como **Os dados do save estão corretos** ou **Válido com avisos**) e quaisquer avisos. Se ele bloquear a edição ou mostrar **Os dados do save estão danificados**, restaure um backup funcional.
4. Use **Buscar uma propriedade** para procurar um campo, como dinheiro ou uma insígnia, e altere-o.
5. Selecione **Ver as alterações** e depois **Gravar cópia editada**. Isso cria o arquivo e inicia o download onde o navegador permitir. Se ele não baixar automaticamente, selecione **Baixar cópia editada**.

O editor atualiza os checksums do save automaticamente para que o jogo continue aceitando o arquivo. Os arquivos ficam no seu dispositivo.

## Testar o save editado

Carregue a cópia editada no seu emulador. Ou selecione **Escolher ROM e testar** para jogar no navegador. [Testar a cópia editada](../../how-to/edit-game-saves.md#test-the-edited-copy) (em inglês) cobre as duas opções.

## Posso editar o save de um ROM hack?

O editor lista apenas jogos oficiais de varejo. O save de um ROM hack só abre se passar nas verificações do jogo oficial. Mesmo que abra, o hack pode guardar dados em locais diferentes. Sempre teste a cópia editada antes de confiar nela.

## O que você precisa

- O arquivo de save normal dentro do jogo (geralmente um `.sav` ou `.srm` do seu emulador). Um save state rápido de emulador não funciona.
- Para jogos de Nintendo DS, um arquivo `.sav` comum de 512 KiB ou um `.dsv` do DeSmuME.
- Para jogos de Game Boy Advance, também abre um save de dispositivo de trapaça GameShark SP (`.sps`, `.xps` ou `.gsv`). A cópia editada mantém esse formato.
- Para jogos de Nintendo 3DS, o arquivo `main` descriptografado exportado com um gerenciador de saves de 3DS como o Checkpoint (não copiado direto do cartão SD do 3DS). Arquivos de X e Y usam 415.232 bytes; arquivos de Omega Ruby e Alpha Sapphire usam 483.328 bytes.

## Quais jogos funcionam?

- Game Boy: Red, Blue e Yellow.
- Game Boy Color: Gold, Silver e Crystal.
- Game Boy Advance: Ruby, Sapphire, Emerald, FireRed e LeafGreen.
- Nintendo DS: Diamond, Pearl, Platinum, HeartGold, SoulSilver, Black, White, Black 2 e White 2.
- Nintendo 3DS: X, Y, Omega Ruby e Alpha Sapphire.

Esses perfis são feitos para as versões de varejo em inglês dos jogos. Você não pode alterar Pokémon do time nem das caixas do PC. Confira [Campos editáveis](../../reference/save-editor.md#editable-fields) (em inglês) para ver o que cada geração permite editar, como itens ou registros da Pokédex. A geração IV não tem campos de Pokédex nem de inventário, e a geração V não tem campos de Pokédex.

Os jogos de Pokémon Mystery Dungeon, Pokémon Trading Card Game e Pokémon Snap têm perfis próprios. Também os jogos de GameCube Pokémon Colosseum, Pokémon XD e Pokémon Box. Veja [Jogos por plataforma](../../reference/save-editor.md#games-by-platform) (em inglês).

## Relacionado

- [Como usar o editor de saves online](../../how-to/edit-game-saves.md) (em inglês): reconhecimento, verificações de segurança e backups para cada jogo compatível.
- [Suporte do editor de saves](../../reference/save-editor.md) (em inglês): campos, reconhecimento e regras de integridade para cada geração.
- [Editar um save pela CLI](../../how-to/cli-save.md) (em inglês): as mesmas edições em um terminal.
