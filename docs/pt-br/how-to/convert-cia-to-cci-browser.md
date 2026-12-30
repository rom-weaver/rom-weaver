# Converter CIA em CCI online

Converta um arquivo `.cia` descriptografado de Nintendo 3DS em uma imagem de cartucho `.cci` para emuladores. Os arquivos ficam no seu dispositivo.

Um `.cia` é um pacote instalável de 3DS, e você pode abrir o `.cci` gerado direto em emuladores. O rom-weaver converte apenas `.cia` em `.cci`, não `.cci` em `.cia`.

<!-- START doctoc -->
## Table of contents

- [Converter a CIA](#converter-a-cia)
- [Testar com um pacote de prática](#testar-com-um-pacote-de-pr%C3%A1tica)
- [Se a conversão falhar](#se-a-convers%C3%A3o-falhar)
- [Conferir o resultado](#conferir-o-resultado)

<!-- END doctoc -->

## Converter a CIA

1. Abra o [Converter](https://rom-weaver.com/convert-files).
2. Adicione um arquivo `.cia` em **Entradas** (em **ROMs e arquivos**). Você também pode soltá-lo aqui ou usar **Escolher um arquivo CIA** nesta página.
3. Em **Saída**, mantenha **CCI**. Altere o nome do arquivo se quiser (sem a extensão).
4. Selecione **Converter e baixar** (ou **Converter** em alguns navegadores de celular).
5. O arquivo `.cci` é baixado quando fica pronto. Se não for salvo automaticamente, selecione o botão **Baixar de novo** (ou **Baixar**) mostrado com o nome do arquivo.

Os dados do jogo dentro do pacote são copiados sem alterações. Para reduzir o próprio `.cia` sem transformá-lo em uma imagem de cartucho, escolha **.zcia** em **Saída**.

Mantenha a página aberta até a conversão e o download terminarem. Para parar a conversão, selecione o botão de cancelar (**×**) na barra de progresso.

Renomear um `.cia` para `.cci` não o converte. Um `.cci` e um `.3ds` de cartucho são o mesmo formato, então você pode renomear o resultado `.cci` para `.3ds` se o seu emulador esperar `.3ds`.

Se o seu arquivo for um `.zcia`, [descompacte-o primeiro](extract-z3ds-browser.md). Se estiver dentro de um `.zip` ou `.7z`, extraia primeiro esse arquivo compactado e depois adicione o `.cia` em si.

## Testar com um pacote de prática

Salve [practice-package.cia](../../samples/practice-discs/practice-package.cia) e adicione-o ao Converter. Esse arquivo de 17.216 bytes é um pequeno arquivo de teste, não um jogo real, então um emulador não consegue iniciá-lo.

O Converter gera `practice-package.cci` com 18.944 bytes. O checksum SHA-1 dele (impressão digital) no [Checksum de arquivo](https://rom-weaver.com/file-checksum) é `f3f6f2fef702ee2d9835ee8ecc563095bd4b670d`.

## Se a conversão falhar

| O que aparece | O que fazer |
| --- | --- |
| O arquivo **está criptografado** | O rom-weaver não tem chaves de console. Descriptografe o `.cia` primeiro usando uma ferramenta com as chaves do seu próprio console 3DS e depois converta a cópia descriptografada. |
| O arquivo **é uma atualização, conteúdo para download ou título do sistema** | Apenas jogos, demos e homebrew podem virar imagens de cartucho. Em vez disso, instale atualizações, DLCs ou títulos do sistema no seu emulador ou console. |
| O arquivo **está truncado** | O arquivo está incompleto. Compare o tamanho com a origem e copie ou baixe-o de novo. |

## Conferir o resultado

Abra o `.cci` no seu emulador. Mantenha o `.cia` original até conferir o resultado.

Se o Converter avisar que o conteúdo **não corresponde ao SHA-256**, o `.cia` pode estar danificado. Algumas ferramentas de descriptografia mantêm o hash antigo, então um arquivo funcional também pode mostrar esse aviso.

O novo cabeçalho de cartucho não tem assinatura da Nintendo (não é assinado), então emuladores conseguem rodá-lo, enquanto consoles reais ou flashcarts podem rejeitá-lo. Dois pacotes homebrew convertidos iniciam no Azahar 2127.1.1. Consoles reais, flashcarts e jogos comerciais com dados de save não foram testados.

Para reduzir o resultado, [compacte-o em ZCCI](convert-to-z3ds-browser.md). Para converter em um terminal, use o [guia de arquivos da CLI](../../how-to/work-with-archives.md#convert-a-3ds-cia-to-cci) (em inglês). A [referência de formatos](../../reference/formats.md#cia-to-cci) (em inglês) lista o que o novo cabeçalho contém.
