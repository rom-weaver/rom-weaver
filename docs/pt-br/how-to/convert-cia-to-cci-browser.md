# Converter CIA em CCI online

Converta um pacote Nintendo 3DS `.cia` descriptografado em uma imagem de cartucho `.cci` no navegador. Nada é enviado e as partições são copiadas.

<!-- START doctoc -->
## Table of contents

- [Converter a CIA](#converter-a-cia)
- [Testar com um pacote de prática](#testar-com-um-pacote-de-pr%C3%A1tica)
- [Se a conversão falhar](#se-a-convers%C3%A3o-falhar)
- [Conferir o resultado](#conferir-o-resultado)

<!-- END doctoc -->

## Converter a CIA

1. Abra o [Converter](https://rom-weaver.com/convert-files).
2. Adicione um arquivo `.cia`. Você também pode soltá-lo aqui ou usar **Escolher um arquivo CIA** nesta página.
3. Em **Saída**, mantenha **CCI**. Altere o nome do arquivo se quiser.
4. Selecione **Converter**.
5. O arquivo `.cci` é baixado quando fica pronto. Se não for salvo, selecione **Baixar**.

Para guardar o próprio `.cia` em um arquivo menor, escolha **.zcia**. Isso não cria uma imagem de cartucho.

Mantenha a página aberta até a conversão e o download terminarem. Para parar a conversão, use o controle de cancelar na barra de progresso.

Renomear um `.cia` para `.cci` não o converte. Um `.cci` e um `.3ds` de cartucho são o mesmo formato. Você pode renomear o resultado para `.3ds`.

Se o seu arquivo for um `.zcia`, [descompacte-o primeiro](extract-z3ds-browser.md). Se estiver dentro de um ZIP ou 7z, extraia primeiro esse arquivo compactado. Depois adicione o `.cia` em si.

## Testar com um pacote de prática

Salve [practice-package.cia](../../samples/practice-discs/practice-package.cia) e adicione-o ao Converter. Esse arquivo de 17216 bytes é sintético, não é um jogo. Um emulador não consegue iniciá-lo.

O Converter gera `practice-package.cci` com 18944 bytes. O SHA-1 dele no [Checksum de arquivo](https://rom-weaver.com/file-checksum) é `f3f6f2fef702ee2d9835ee8ecc563095bd4b670d`.

## Se a conversão falhar

| O que aparece | O que fazer |
| --- | --- |
| O arquivo **está criptografado** | O rom-weaver não tem chaves de console. Descriptografe a CIA com uma ferramenta que use as chaves do seu próprio console. Depois converta a cópia descriptografada. |
| O arquivo **é uma atualização, conteúdo para download ou título do sistema** | Esses não têm forma de cartucho. Instale a CIA no seu emulador ou console. |
| O arquivo **está truncado** | O arquivo está incompleto. Compare o tamanho com a origem e copie ou baixe-o de novo. |

## Conferir o resultado

Abra o `.cci` no seu emulador. Mantenha o `.cia` até conferi-lo.

Se o Converter avisar que o conteúdo **não corresponde ao SHA-256**, a CIA pode estar danificada. Algumas ferramentas de descriptografia mantêm o hash antigo, então um arquivo bom também pode mostrar esse aviso.

O novo cabeçalho de cartucho não é assinado. Dois pacotes homebrew convertidos iniciam no Azahar 2127.1.1. A conversão não foi testada em um console ou flashcart. Jogos reais com dados de save também não foram testados.

Para reduzir o resultado, [compacte-o em ZCCI](convert-to-z3ds-browser.md). Para converter em um terminal, use o [guia de arquivos da CLI](../../how-to/work-with-archives.md#convert-a-3ds-cia-to-cci) (em inglês). A [referência de formatos](../../reference/formats.md#cia-to-cci) (em inglês) lista o que o novo cabeçalho contém.
