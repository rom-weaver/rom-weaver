# Convertir ISO o BIN/CUE a CHD online

Comprime imágenes de disco ISO, BIN/CUE o GDI a CHD localmente en tu navegador. Tu disco se queda en tu dispositivo, sin subidas ni cuenta.

<!-- START doctoc -->
## Table of contents

- [Añadir el disco](#a%C3%B1adir-el-disco)
- [Crear el CHD](#crear-el-chd)
- [Convertir un disco BIN/CUE a CHD](#convertir-un-disco-bincue-a-chd)
- [Si la conversión falla](#si-la-conversi%C3%B3n-falla)
- [Comprobar la compatibilidad y el espacio](#comprobar-la-compatibilidad-y-el-espacio)

<!-- END doctoc -->

## Añadir el disco

Para empezar aquí mismo, selecciona **Elegir un disco ISO o CUE/BIN** en esta página o suelta los archivos del disco en la página. Ese selector filtra archivos `.iso`, `.cue` y `.bin`. Para un disco `.gdi`, suelta el `.gdi` y todos sus archivos de pista en esta página o añádelos directamente en Comprimir.

1. Abre [Comprimir](https://rom-weaver.com/compress-files?output=chd).
2. Añade tu `.iso`, o añade la hoja `.cue` o `.gdi` junto con todos los archivos de pista que enumera.
3. Deja en **Entradas** solo los archivos de ese disco.

También puedes añadir directamente un archivo comprimido `.zip` o `.7z` sin descomprimirlo antes. Selecciona dentro la ISO o el conjunto CUE/BIN completo y luego selecciona **Añadir 1 archivo** (o **Añadir 2 archivos**, etc.).

Si añades un único archivo `.bin`, Comprimir te pide su hoja `.cue` y los demás archivos de pista. Cuando todos los archivos necesarios están en **Entradas**, Comprimir selecciona `.chd` automáticamente salvo que ya hayas elegido otro formato.

Para un CD con música o voces, asegúrate de incluir todas las pistas de audio. Consulta [Convertir un disco BIN/CUE a CHD](#convertir-un-disco-bincue-a-chd) más abajo.

## Crear el CHD

1. En **Salida**, asegúrate de que `.chd` esté seleccionado en el desplegable de formato.
2. Mantén el nombre junto a `.chd` o escribe un nombre de archivo nuevo sin la extensión.
3. Mantén los ajustes predeterminados o abre **Opciones** para ajustar la compresión.
4. Selecciona **Comprimir y descargar** y espera a que termine el navegador.
5. Tu archivo `.chd` se descarga cuando está listo. Si no se guardó, selecciona **Descargar otra vez** (o el botón de descarga con el nombre del archivo).

CHD solo funciona con imágenes completas de CD, GD-ROM de Dreamcast o DVD, no con archivos de cartucho ni archivos `.bin` renombrados. **Salida** solo ofrece `.chd` cuando **Entradas** contiene un disco compatible. Otras entradas ofrecen `.zip` o `.7z` (y `.rvz` para discos de GameCube o Wii, incluso recortados).

Para imágenes de disco duro o `.bin` sin procesar, elige `.chd` como salida en **Aplicar** o **Weave**. Para otros tipos de entrada, consulta la [compresión nativa](../../how-to/work-with-archives.md#compress-a-rom-or-disc-image-instead) y la [referencia de formatos](../../reference/formats.md#container-and-compression-formats) (en inglés).

## Convertir un disco BIN/CUE a CHD

Una hoja cue (`.cue`) es un archivo de texto sin formato que enumera los nombres y el orden de las pistas del disco. Un volcado de CD de dos pistas suele tener este aspecto.

- `game.cue`
- `game (Track 1).bin`
- `game (Track 2).bin`

Añade los tres archivos a **Entradas** y elige `.chd`. Escribe `game` como nombre de salida y selecciona **Comprimir y descargar**. Ambas pistas se empaquetan en `game.chd`.

Si la hoja cue enumera un solo archivo `.bin`, añade solo ese `.bin` y el `.cue`.

Si falta `.chd` en **Salida**, revisa los archivos en **Entradas**.

- Añade todos los archivos de pista que enumera la hoja cue.
- Devuelve cualquier pista renombrada al nombre exacto que figura dentro del archivo `.cue` (no importan mayúsculas, minúsculas ni carpetas).
- Si dos pistas comparten el mismo nombre base, renómbralas y abre el archivo `.cue` en el Bloc de notas o TextEdit para actualizar los nombres `.bin` listados y que coincidan.
- Quita cualquier hoja `.cue` adicional o cualquier archivo que no figure en la hoja.
- Añade la hoja `.cue` si solo añadiste un archivo `.bin`.

## Si la conversión falla

| Qué ves | Qué hacer |
| --- | --- |
| `.chd` falta en **Salida** | Para un CD, revisa la [hoja cue y sus pistas](#convertir-un-disco-bincue-a-chd). Para una ISO o un único BIN, el archivo debe ser una imagen de disco completa (un número entero de sectores de disco de 2048 o 2352 bytes) y pasar la comprobación de disco de la [referencia de formatos](../../reference/formats.md#container-and-compression-formats) (en inglés). Cambiar el nombre de `.bin` a `.iso` no lo convierte. |
| Un `.bin` solo ofrece `.zip` y `.7z` | Añade su hoja `.cue`. Los archivos `.bin` de cartucho no pueden convertirse en CHD. |
| Falta memoria o almacenamiento | Cierra otras pestañas pesadas y libera espacio en el disco, o usa la [compresión nativa](../../how-to/work-with-archives.md#create-a-chd-from-a-cuebin-set) (en inglés). |

## Comprobar la compatibilidad y el espacio

CHD reduce el tamaño de los archivos de disco conservando toda la disposición del disco. La compatibilidad depende de la consola y de la versión del emulador.

Deja espacio libre en tu dispositivo para los archivos de origen, el espacio de trabajo del navegador, el archivo de salida y la descarga. Los límites de almacenamiento y la memoria del navegador varían según el dispositivo, y el ahorro de espacio no está garantizado. Si los errores de memoria o almacenamiento se repiten, usa la [compresión nativa](../../how-to/work-with-archives.md#create-a-chd-from-a-cuebin-set) (en inglés).

Antes de borrar el disco original, prueba el `.chd` en tu emulador. También puedes extraerlo y comparar las sumas de verificación (huellas digitales) de las ISO de DVD en [Sumas de verificación](https://rom-weaver.com/file-checksum). Compara las sumas de verificación de pistas de CD solo cuando ambas copias usen la misma disposición de pistas (un `.bin` combinado frente a archivos `.bin` separados por pista).

Para probar primero el proceso sin riesgo, prueba el [tutorial del disco sintético](../../tutorials/patch-compressed-disc.md) (en inglés). Para parchear un juego de PS2 antes de comprimirlo, [parchea el disco](../../how-to/patch-ps2-games-browser.md) (en inglés) y elige `.chd` como salida.

Para descomprimir un CHD más adelante, sigue [Convertir CHD a ISO, BIN/CUE o GDI](extract-chd-browser.md). [Elegir un formato de compresión](../../explanation/compression-formats.md) (en inglés) compara CHD con RVZ y archivos comprimidos.
