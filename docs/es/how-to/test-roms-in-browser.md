# Jugar y probar ROMs en el navegador

Juega ROMs locales y juegos parcheados en el navegador con el emulador integrado de ROM Weaver, sin subidas ni cuenta. Las partidas se quedan en tu dispositivo.

<!-- START doctoc -->
## Table of contents

- [Plataformas compatibles](#plataformas-compatibles)
- [Cargar una ROM](#cargar-una-rom)
- [Probar un resultado de Aplicar](#probar-un-resultado-de-aplicar)
- [Partidas y guardado](#partidas-y-guardado)
- [Exportar y restaurar partidas](#exportar-y-restaurar-partidas)
- [Pantalla completa y otras funciones](#pantalla-completa-y-otras-funciones)
- [Jugar con un amigo](#jugar-con-un-amigo)
- [MSU-1, servidores y almacenamiento](#msu-1-servidores-y-almacenamiento)

<!-- END doctoc -->

## Plataformas compatibles

El emulador del navegador reproduce juegos de estos sistemas:

- Nintendo: NES, Famicom Disk System, SNES, Game Boy, Game Boy Color, GBA, Virtual Boy, Nintendo 64, DS, 3DS, GameCube y Wii.
- Sega: Master System, Game Gear, Mega Drive, 32X y Saturn.
- Atari: 2600, 7800 y Lynx.
- NEC: PC Engine, TurboGrafx-16 y SuperGrafx.
- SNK: Neo Geo Pocket y Neo Geo Pocket Color.
- Bandai: WonderSwan y WonderSwan Color.
- Sony: PlayStation, PlayStation 2 y PSP.

Para GameCube puedes añadir una imagen de disco o un programa independiente de GameCube (archivo `.dol`). Para PlayStation 2 y Saturn no necesitas añadir tu propio firmware de arranque de consola (archivo BIOS): ya vienen incluidos. Para Dreamcast o Sega CD necesitas un emulador de esa plataforma. Que ROM Weaver convierta, parchee o identifique una ROM no significa que el reproductor del navegador la admita. La [compatibilidad del emulador](../../reference/emulator-support.md) (en inglés) lista los límites exactos de plataformas y núcleos. También hay guías paso a paso para [PlayStation 2](../../how-to/play-ps2-games-browser.md), [GameCube y Wii](../../how-to/play-gamecube-wii-games-browser.md) y [Nintendo 3DS](../../how-to/play-3ds-roms-browser.md) (en inglés).

## Cargar una ROM

1. Abre el [Emulador de ROM](https://rom-weaver.com/rom-emulator).
2. Suelta una ROM en **Load a game** o selecciona esa zona para elegir un archivo. También sirve un ZIP o 7z: si contiene varios juegos, elige uno. Una hoja `.cue` y sus archivos de pista `.bin` cuentan como una sola opción.
3. Si el reproductor muestra **Jugar**, selecciónalo. En dispositivos táctiles puede hacer falta ese toque antes de reproducir.
4. Usa la barra de control bajo el juego, o encima en un dispositivo táctil. **Menú** pausa el juego y se abre a un lado. Selecciona **Continuar** o **Menú** otra vez para volver.

El menú tiene las secciones **Juego**, **Estados guardados**, **Partida guardada**, **Imagen**, **Captura**, **Controles**, **Trucos** y **Opciones del núcleo**. Un reproductor estrecho elige la sección de una lista. **Buscar un ajuste** busca en todas ellas.

El juego se pausa con su sonido al cambiar a otra aplicación o pestaña o al bloquear la pantalla, y continúa al volver. En iPhone e iPad conserva el sonido en modo silencioso.

Una CHD de PlayStation, Mega Drive o Genesis se abre sin extraerla, como una CHD de PlayStation 2. Una CHD identificada como Sega CD o Mega-CD no tiene núcleo incluido y no se reproduce.

Si necesitas un archivo de práctica, abre el [Emulador de ROM guiado](https://rom-weaver.com/rom-emulator?guide=play). Carga una diminuta ROM homebrew de NES de este proyecto.

## Probar un resultado de Aplicar

Para probar una ROM parcheada en línea, envía el resultado de Aplicar directamente al reproductor del navegador:

1. Carga tu ROM y los parches en la [página Aplicar](https://rom-weaver.com/apply-rom-patches).
2. En **Opciones**, deja **Abrir el emulador después de aplicar** en **Con un botón** (o elige **Automáticamente**) y aplica los parches.
3. Selecciona **Jugar** cuando Aplicar termine. Si el botón está desactivado porque la plataforma no se puede probar, usa otro emulador o el hardware de destino.
4. Juega lo suficiente para recorrer el contenido parcheado.
5. Vuelve a Aplicar y descarga el resultado si aún no lo has hecho.

**Abrir el emulador después de aplicar** puede abrir el emulador automáticamente u ocultar su botón. Aplicar omite la prueba automática en plataformas no compatibles. El botón desactivado nombra la plataforma no admitida.

Una prueba de emulador no demuestra que todas las partes de un parche funcionen. Conserva el original limpio y prueba los caminos importantes en el hardware de destino cuando sea posible. Para confirmar el volcado exacto, usa [Sumas de verificación](../../how-to/checksum-roms-browser.md) o [Identificar](../../how-to/identify-roms-browser.md) (ambos en inglés); que un juego arranque no prueba su suma de verificación.

## Partidas y guardado

ROM Weaver guarda dos tipos de progreso: **estados guardados** (instantáneas del emulador en el momento exacto) y **partidas guardadas dentro del juego** (las que haces dentro del propio juego, a menudo llamadas SRAM).

**Guardar** en la barra del reproductor guarda un estado en la siguiente ranura libre. Cuando las nueve ranuras están ocupadas, **Guardar** sustituye la ranura resaltada. Selecciona **Cargar** para ver las ranuras como imágenes y elige una para volver a ella. **Deshacer** revierte un guardado, una carga o un borrado.

Un mensaje con **Deshacer** permanece hasta que lo cierras, haces otra cosa que se puede deshacer o guardas encima de la ranura que restaura. **Deshacer** después de una carga o un reinicio descarta el progreso hecho desde entonces.

Nota: ROM Weaver 0.30.0 actualizó sus motores de emulación (núcleos), por lo que los estados guardados de una versión anterior pueden no cargar, aunque las partidas guardadas dentro del juego no se ven afectadas.

En **Estados guardados** puedes seleccionar el nombre de una ranura para sustituirla, descargarla o borrarla. **Guardar aquí ahora** fija dónde escribe el siguiente **Guardar**. **Donde lo dejaste** contiene el punto que guardó el último **Detener**. **Cargar un archivo de estado** carga un estado descargado. Las teclas rápidas del emulador usan las mismas ranuras.

La partida del juego (SRAM) se guarda mientras juegas. **Partida guardada** lista las partidas recientes y marca la que está en uso. Selecciona una anterior para reiniciar el juego desde ella. **Partidas a conservar** decide cuántas guarda la lista: 3, 5, 10 o 20. También puedes exportar o importar un archivo de partida allí. PlayStation 2, PSP, GameCube, Wii y Nintendo 3DS no tienen lista: guardan en una tarjeta compartida o en carpetas.

Los estados guardados y la SRAM se quedan en este navegador. Cada partida usa la suma de verificación SHA-1 de la ROM como identidad; por eso la misma ROM encuentra su partida aunque renombres el archivo. La tarjeta sobre el reproductor muestra el título del juego o, si no se identifica, el nombre del archivo. Abre **Propiedades** en ella para ver el SHA-1 completo, o el ID de guardado de un disco.

Un disco de PlayStation, Saturn o GameCube también encuentra su partida después de comprimirlo o extraerlo, por ejemplo de BIN a CHD o de ISO a RVZ. [IDs de partida del navegador](../../reference/emulator-support.md#browser-save-ids) (en inglés) lista los formatos que comparten partida.

## Exportar y restaurar partidas

Exporta una partida antes de borrar los datos del navegador o cambiar a otro navegador. Las partidas de Nintendo 3DS se guardan en carpetas y no aparecen en **Partidas del emulador**.

1. Carga la ROM en la página [Emulador de ROM](https://rom-weaver.com/rom-emulator).
2. Crea un estado guardado desde la barra del reproductor o guarda dentro del juego.
3. Abre **Ajustes** y selecciona **Partidas y almacenamiento**. En un teléfono, abre **Menú** → **Almacenamiento**.
4. Busca la ROM en **Partidas del emulador**.
5. Selecciona **Exportar** y conserva el archivo ZIP descargado.

Para restaurar la partida en un navegador que tenga la misma ROM, abre **Ajustes** → **Partidas y almacenamiento**, selecciona **Importar partida**, elige el ZIP exportado de ROM Weaver y selecciona **Importar**. Confirma que el nombre de la ROM y el SHA-1 aparecen en **Partidas del emulador** y carga la misma ROM en el emulador. La partida del juego se carga automáticamente; para un estado, selecciona **Cargar** en la barra del reproductor y luego la imagen de la ranura. Para importar un archivo de partida sin comprimir (`.srm`, `.sav` o `.state`), elige el archivo, selecciona **SRAM** o **Estado guardado** e introduce el SHA-1 de la ROM o el ID de guardado del disco copiado del panel superior del reproductor o de **Partidas y almacenamiento** / **Identificar**.

La copia de seguridad solo sustituye la partida si contiene una. Las ranuras que no figuran en la copia se conservan en el dispositivo. Esto también se aplica a las copias en conflicto. Además, al importar una copia en conflicto, en cada ranura ocupada se conserva el estado más reciente. Si falta alguna de las dos fechas, se conserva el estado del dispositivo.

**Partidas y almacenamiento** también acepta la exportación JSON sin comprimir anterior. Con **Exportar partidas y ajustes** (o **Exportar todas las partidas** si no hay ajustes personalizados del emulador) guardas todas las partidas. Conserva el ZIP aparte de los datos del navegador. Contiene una copia JSON por juego. Un juego cuya partida no se puede exportar queda fuera y el panel muestra su nombre. Importa el ZIP para restaurar todas las partidas que contiene; la página indica cuántas se importaron. También puedes soltar un ZIP o JSON exportado en cualquier página: **Partidas y almacenamiento** se abre con el archivo listo para importar.

## Pantalla completa y otras funciones

Selecciona **Ampliar** en la barra del reproductor para entrar en pantalla completa, y **Salir** para dejarla. Con un ratón, la barra flota sobre la imagen y se oculta tras 3 segundos sin movimiento. En iPhone e iPad, el botón usa un reproductor de todo el viewport; Safari no ofrece pantalla completa para este contenido. Un reproductor estrecho muestra menos botones; las demás acciones están en **Menú**.

Selecciona **Elegir otra ROM** para sustituir el juego actual. Selecciona **Detener** en la barra del reproductor para parar el juego. ROM Weaver guarda tu posición y la partida del juego, y conserva la ROM: selecciona **Continuar** para volver a la misma posición o **Empezar desde el principio** para reiniciar el juego. Después de recargar o cerrar la página, añade la misma ROM para recuperar **Continuar**.

Un juego pausado de más de 128 MiB, como una imagen de disco, se cierra cuando empieza otra acción, por ejemplo Aplicar o Comprimir. También se cierra si añades más de 1 GiB de archivos a la vez en otra página. Un aviso en las otras páginas advierte mientras ese juego está en pausa. La partida del juego se conserva, pero se pierde el progreso desde el último guardado; vuelve a cargar el juego para continuar.

## Jugar con un amigo

Dos personas pueden jugar al mismo juego por internet. El juego se ejecuta en tu dispositivo. La otra persona lo ve como vídeo y juega como jugador 2, así que no necesita ninguna ROM. Es una función alfa y puede que no funcione en todos los dispositivos o redes.

1. Abre **Ajustes** y activa **Activar herramientas alfa**.
2. Inicia un juego para dos jugadores.
3. Selecciona **Menú**. En **Juego**, busca **Jugar con un amigo (alfa)** y selecciona **Invitar**.
4. Envía el enlace que aparece debajo del reproductor. Mantén la página abierta y visible: en segundo plano, el juego se pausa.
5. La otra persona abre el enlace y selecciona **Unirse**. No necesita activar las herramientas alfa.

Selecciona **Dejar de compartir** para terminar. Reiniciar o detener el juego también corta la conexión.

Si no podéis conectaros, probad otra red, como el wifi de casa. Algunas redes móviles, de oficina y de hotel no permiten una conexión directa. [Playing with a friend](../../legal/privacy.md#playing-with-a-friend) (en inglés) explica qué datos quedan a la vista.

## MSU-1, servidores y almacenamiento

El emulador también admite paquetes de audio MSU-1 para juegos de Super Nintendo, ROMs de una carpeta local y de tu propio servidor, y guardado en servidores WebDAV. Estas funciones, los demás ajustes y cómo resolver un juego que no arranca se explican en la [guía completa](../../how-to/test-roms-in-browser.md) (en inglés).

Si falta espacio o memoria, cierra otras pestañas pesadas, libera espacio en disco o desactiva **Guardar las partidas del emulador en este dispositivo** en **Ajustes**. Los estados y la SRAM nuevos no se guardarán; los existentes siguen en **Partidas y almacenamiento** hasta que los borres.
