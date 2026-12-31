# Editar partidas de Pokémon online

Edita una partida de Pokémon en tu navegador y descarga una copia con sus sumas de verificación reparadas. Tu archivo original no cambia.

Las sumas de verificación son los códigos de comprobación que usan los juegos para detectar errores. Funciona con los juegos principales desde Rojo y Azul hasta Rubí Omega y Zafiro Alfa. Las generaciones I a III y V editan entrenadores, dinero y medallas. La generación IV edita ID de entrenador, género, dinero y medallas (no el nombre del entrenador). La generación VI solo edita dinero, puntos de batalla y Poké Millas. [Qué juegos funcionan](#qu%C3%A9-juegos-funcionan).

Necesitas el archivo normal de guardado dentro del juego, normalmente `.sav` o `.srm`. Un estado guardado rápido de emulador no funciona.

<!-- START doctoc -->
## Table of contents

- [Editar la partida](#editar-la-partida)
- [Probar la partida editada](#probar-la-partida-editada)
- [¿Puedo editar la partida de un ROM hack?](#puedo-editar-la-partida-de-un-rom-hack)
- [Qué necesitas](#qu%C3%A9-necesitas)
- [¿Qué juegos funcionan?](#qu%C3%A9-juegos-funcionan)
- [Relacionado](#relacionado)

<!-- END doctoc -->

## Editar la partida

1. Abre el [Editor de partidas](https://rom-weaver.com/rom-save-editor) y añade tu archivo de partida. ¿Lo jugaste aquí en el Emulador? [Ábrelo desde ahí](../../how-to/edit-game-saves.md#other-ways-to-open-a-save) (en inglés).
2. Elige el juego si el editor lo pregunta. Rojo y Azul comparten el mismo diseño. También lo comparten Oro y Plata, Rubí y Zafiro, y Rojo Fuego y Verde Hoja.
3. Revisa la insignia de estado de la partida (como **Integridad válida** o **Válido con advertencias**) y cualquier advertencia. Si bloquea la edición o muestra **Integridad no válida**, restaura una copia de seguridad que funcione.
4. Usa **Buscar una propiedad** para buscar un campo, como el dinero o una medalla, y cámbialo.
5. Selecciona **Vista previa de los cambios** y luego **Escribir copia editada**. Esto crea el archivo e inicia la descarga donde tu navegador lo permite. Si no se descargó automáticamente, selecciona **Descargar copia editada**.

El editor actualiza automáticamente las sumas de verificación de la partida para que el juego siga aceptándola. Los archivos se quedan en tu dispositivo.

## Probar la partida editada

Carga la copia editada en tu emulador, o selecciona **Elegir ROM y probar** para jugarla en el navegador. [Probar la copia editada](../../how-to/edit-game-saves.md#test-the-edited-copy) (en inglés) cubre ambas opciones.

## ¿Puedo editar la partida de un ROM hack?

El editor solo lista juegos comerciales oficiales. La partida de un ROM hack se abre solo si pasa las comprobaciones del juego comercial. Aunque se abra, el hack puede guardar los datos en ubicaciones distintas. Prueba siempre la copia editada antes de confiar en ella.

## Qué necesitas

- El archivo normal de guardado dentro del juego (normalmente un archivo `.sav` o `.srm` de tu emulador). Un estado guardado rápido de emulador no funciona.
- Para juegos de Nintendo DS, un archivo `.sav` simple de 512 KiB o un archivo `.dsv` de DeSmuME.
- Para juegos de Game Boy Advance, también se abre una partida de dispositivo de trucos GameShark SP (`.sps`, `.xps` o `.gsv`). La copia editada conserva ese formato.
- Para juegos de Nintendo 3DS, el archivo de partida `main` descifrado y exportado con un gestor de partidas de 3DS como Checkpoint (no copiado directamente desde la tarjeta SD de la 3DS). Los archivos de X e Y ocupan 415232 bytes; los de Rubí Omega y Zafiro Alfa ocupan 483328 bytes.

## ¿Qué juegos funcionan?

- Game Boy: Rojo, Azul y Amarillo.
- Game Boy Color: Oro, Plata y Cristal.
- Game Boy Advance: Rubí, Zafiro, Esmeralda, Rojo Fuego y Verde Hoja.
- Nintendo DS: Diamante, Perla, Platino, HeartGold, SoulSilver, Negro, Blanco, Negro 2 y Blanco 2.
- Nintendo 3DS: X, Y, Rubí Omega y Zafiro Alfa.

Estos perfiles están hechos para las versiones comerciales en inglés de los juegos. No puedes cambiar los Pokémon del equipo ni los de las cajas del PC. Consulta [Campos editables](../../reference/save-editor.md#editable-fields) (en inglés) para ver qué permite editar cada generación, como objetos o registros de la Pokédex. La generación IV no tiene campos de Pokédex ni de inventario, y la generación V no tiene campos de Pokédex.

Los juegos de Pokémon Mundo Misterioso, Pokémon Trading Card Game y Pokémon Snap tienen sus propios perfiles. También los juegos de GameCube Pokémon Colosseum, Pokémon XD y Pokémon Box. Consulta [Juegos por plataforma](../../reference/save-editor.md#games-by-platform) (en inglés).

## Relacionado

- [Cómo usar el editor de partidas online](../../how-to/edit-game-saves.md) (en inglés): reconocimiento, comprobaciones de seguridad y copias de seguridad para cada juego compatible.
- [Compatibilidad del editor de partidas](../../reference/save-editor.md) (en inglés): campos, reconocimiento y reglas de seguridad para cada generación.
- [Editar una partida desde la CLI](../../how-to/cli-save.md) (en inglés): los mismos cambios desde una terminal.
