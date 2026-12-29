# Editar saves de Pokémon online

Edite saves de Pokémon das gerações I a VI no navegador. As gerações I a V alteram treinador, dinheiro e insígnias; a VI, dinheiro e pontos de batalha.

<!-- START doctoc -->
## Table of contents

- [Quais jogos funcionam?](#quais-jogos-funcionam)
- [O que você precisa](#o-que-voc%C3%AA-precisa)
- [Editar o save](#editar-o-save)
- [Testar o save editado](#testar-o-save-editado)
- [Posso editar o save de um ROM hack?](#posso-editar-o-save-de-um-rom-hack)
- [Relacionado](#relacionado)

<!-- END doctoc -->

## Quais jogos funcionam?

- Game Boy: Red, Blue e Yellow.
- Game Boy Color: Gold, Silver e Crystal.
- Game Boy Advance: Ruby, Sapphire, Emerald, FireRed e LeafGreen.
- Nintendo DS: Diamond, Pearl, Platinum, HeartGold, SoulSilver, Black, White, Black 2 e White 2.
- Nintendo 3DS: X, Y, Omega Ruby e Alpha Sapphire.

Para esses jogos, o editor lê os formatos de varejo em inglês. Ele não consegue alterar os Pokémon do time nem das caixas. [Campos editáveis](../../reference/save-editor.md#editable-fields) (em inglês) lista o que cada geração expõe. A geração IV não tem campos de Pokédex nem de inventário. A geração VI tem apenas dinheiro, pontos de batalha e Poké Miles.

Os jogos de Pokémon Mystery Dungeon, Pokémon Trading Card Game e Pokémon Snap têm perfis próprios. Também os jogos de GameCube Pokémon Colosseum, Pokémon XD e Pokémon Box. Veja [Jogos por plataforma](../../reference/save-editor.md#games-by-platform) (em inglês).

## O que você precisa

- O save de bateria do jogo, geralmente um arquivo `.sav` ou `.srm` do seu emulador. Um save state de emulador não funciona.
- Para jogos de Nintendo DS, o save bruto de 512 KiB ou um `.dsv` do DeSmuME.
- Para jogos de Game Boy Advance, também abre uma exportação GameShark SP (`.sps`, `.xps` ou `.gsv`). A cópia editada mantém esse invólucro.
- Para jogos de Nintendo 3DS, o arquivo `main` descriptografado. X e Y usam 415232 bytes. Omega Ruby e Alpha Sapphire usam 483328 bytes.

## Editar o save

Para abrir um save do Emulador integrado ou escolher o jogo antes de adicionar o arquivo, veja [Outras formas de abrir um save](../../how-to/edit-game-saves.md#other-ways-to-open-a-save) (em inglês).

1. Abra o [Editor de saves](https://rom-weaver.com/rom-save-editor).
2. Adicione o arquivo de save.
3. Escolha o jogo se o editor perguntar. Red e Blue compartilham um layout. Também compartilham Gold e Silver, Ruby e Sapphire, e FireRed e LeafGreen.
4. Confira o resultado de integridade. Se as verificações bloquearem a edição, restaure um backup bom conhecido.
5. Use **Buscar uma propriedade** para achar um campo, como dinheiro ou uma insígnia.
6. Altere os campos e selecione **Ver as alterações**.
7. Selecione **Gravar cópia editada**. Se o arquivo não for salvo, selecione **Baixar cópia editada**.

O editor repara os checksums do save. Seu arquivo original não é alterado.

## Testar o save editado

Carregue a cópia no seu emulador ou selecione **Escolher ROM e testar** para jogar no navegador. [Testar a cópia editada](../../how-to/edit-game-saves.md#test-the-edited-copy) (em inglês) cobre as duas opções.

## Posso editar o save de um ROM hack?

O editor lista apenas jogos de varejo. O save de um hack só abre se passar nas verificações do jogo de varejo. Passar nelas não prova que o hack usa os mesmos locais de dados. Teste a cópia editada antes de confiar nela.

## Relacionado

- [Como usar o editor de saves online](../../how-to/edit-game-saves.md) (em inglês): reconhecimento, verificações de segurança e backups para cada jogo compatível.
- [Suporte do editor de saves](../../reference/save-editor.md) (em inglês): campos, reconhecimento e regras de integridade para cada geração.
- [Editar um save pela CLI](../../how-to/cli-save.md) (em inglês): as mesmas edições em um terminal.
