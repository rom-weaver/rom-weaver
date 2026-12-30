# Editar partidas de Pokémon online

Edita partidas de Pokémon (generaciones I a VI). Las generaciones I a V cambian entrenadores, dinero y medallas; la VI, dinero, puntos de batalla y Poké Millas.

<!-- START doctoc -->
## Table of contents

- [Qué necesitas](#qu%C3%A9-necesitas)
- [Editar la partida](#editar-la-partida)
- [Probar la partida editada](#probar-la-partida-editada)
- [¿Puedo editar la partida de un ROM hack?](#puedo-editar-la-partida-de-un-rom-hack)
- [¿Qué juegos funcionan?](#qu%C3%A9-juegos-funcionan)
- [Relacionado](#relacionado)

<!-- END doctoc -->

## Qué necesitas

- La partida de batería del juego, normalmente un archivo `.sav` o `.srm` de tu emulador. Un estado guardado de emulador no funciona.
- Para juegos de Nintendo DS, la partida sin procesar de 512 KiB o un `.dsv` de DeSmuME.
- Para juegos de Game Boy Advance, también se abre una exportación de GameShark SP (`.sps`, `.xps` o `.gsv`). La copia editada conserva ese contenedor.
- Para juegos de Nintendo 3DS, el archivo de partida `main` descifrado. X e Y usan 415232 bytes. Rubí Omega y Zafiro Alfa usan 483328 bytes.

## Editar la partida

Para abrir una partida desde el emulador integrado o elegir el juego antes de añadir el archivo, consulta [Otras formas de abrir una partida](../../how-to/edit-game-saves.md#other-ways-to-open-a-save) (en inglés).

1. Abre el [Editor de partidas](https://rom-weaver.com/rom-save-editor).
2. Añade el archivo de partida.
3. Elige el juego si el editor lo pregunta. Rojo y Azul comparten formato. También lo comparten Oro y Plata, Rubí y Zafiro, y Rojo Fuego y Verde Hoja.
4. Revisa el resultado de integridad. Si las comprobaciones bloquean la edición, restaura una copia de seguridad buena conocida.
5. Usa **Buscar una propiedad** para encontrar un campo, como el dinero o una medalla.
6. Cambia los campos y selecciona **Vista previa de los cambios**.
7. Selecciona **Escribir copia editada**. Si el archivo no se guardó, selecciona **Descargar copia editada**.

El editor repara las sumas de verificación de la partida. Tu archivo original no cambia.

## Probar la partida editada

Carga la copia en tu emulador o selecciona **Elegir ROM y probar** para jugarla en el navegador. [Probar la copia editada](../../how-to/edit-game-saves.md#test-the-edited-copy) (en inglés) cubre ambas opciones.

## ¿Puedo editar la partida de un ROM hack?

El editor solo lista juegos minoristas. La partida de un hack se abre solo si pasa las comprobaciones del juego minorista. Pasarlas no demuestra que el hack use las mismas ubicaciones de datos. Prueba la copia editada antes de confiar en ella.

## ¿Qué juegos funcionan?

- Game Boy: Rojo, Azul y Amarillo.
- Game Boy Color: Oro, Plata y Cristal.
- Game Boy Advance: Rubí, Zafiro, Esmeralda, Rojo Fuego y Verde Hoja.
- Nintendo DS: Diamante, Perla, Platino, HeartGold, SoulSilver, Negro, Blanco, Negro 2 y Blanco 2.
- Nintendo 3DS: X, Y, Rubí Omega y Zafiro Alfa.

Para estos juegos, el editor lee los formatos minoristas en inglés. No puede cambiar los Pokémon del equipo ni de las cajas. [Campos editables](../../reference/save-editor.md#editable-fields) (en inglés) lista lo que expone cada generación. La generación IV no tiene campos de Pokédex ni de inventario. La generación VI solo tiene dinero, puntos de batalla y Poké Millas.

Los juegos de Pokémon Mundo Misterioso, Pokémon Trading Card Game y Pokémon Snap tienen sus propios perfiles. También los juegos de GameCube Pokémon Colosseum, Pokémon XD y Pokémon Box. Consulta [Juegos por plataforma](../../reference/save-editor.md#games-by-platform) (en inglés).

## Relacionado

- [Cómo usar el editor de partidas online](../../how-to/edit-game-saves.md) (en inglés): reconocimiento, comprobaciones de seguridad y copias para cada juego compatible.
- [Compatibilidad del editor de partidas](../../reference/save-editor.md) (en inglés): campos, reconocimiento y reglas de integridad para cada generación.
- [Editar una partida desde la CLI](../../how-to/cli-save.md) (en inglés): los mismos cambios desde una terminal.
