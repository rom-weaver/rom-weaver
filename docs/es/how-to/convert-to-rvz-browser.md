# Convertir ISO a RVZ online

Comprime una imagen de disco de GameCube o Wii a RVZ localmente en tu navegador. Tu juego se queda en tu dispositivo, sin subidas ni cuenta.

<!-- START doctoc -->
## Table of contents

- [Añadir la ISO](#a%C3%B1adir-la-iso)
- [Crear el RVZ](#crear-el-rvz)
- [Probar con un disco de práctica](#probar-con-un-disco-de-pr%C3%A1ctica)
- [Si la conversión falla](#si-la-conversi%C3%B3n-falla)
- [Comprobar el resultado](#comprobar-el-resultado)

<!-- END doctoc -->

## Añadir la ISO

Para empezar aquí mismo, selecciona **Elegir un archivo ISO** en esta página o suelta tu archivo en la página.

1. O abre [Comprimir](https://rom-weaver.com/compress-files) y añade un archivo `.iso`, `.gcm` o `.wbfs` de GameCube o Wii en **Entradas**.
2. Quita los archivos adicionales para que solo quede ese disco en **Entradas**.

Usa una imagen de disco real de GameCube o Wii. Renombrar el archivo de otra consola a `.iso` no permite convertirlo en RVZ.

Comprimir acepta un único archivo `.wbfs` sin dividir. Si tu juego está dividido en `.wbfs`, `.wbf1` y partes posteriores para una unidad FAT32, [extráelo antes a ISO](../../how-to/convert-wbfs-to-iso-browser.md#extract-the-iso) (en inglés).

Si tu disco está dentro de un archivo `.zip`, `.7z` o `.wbfs`, añade ese archivo a Comprimir, selecciona la entrada del disco y elige **Añadir 1 archivo**.

## Crear el RVZ

1. En **Salida**, elige `.rvz` en el desplegable de formato.
2. Mantén el nombre de salida o escribe un nombre nuevo sin la extensión.
3. Mantén los ajustes predeterminados en **Opciones** (recomendado para la mayoría de usuarios), o abre **Opciones** para ajustar el nivel de compresión o el tamaño de bloque.
4. Selecciona **Comprimir y descargar** y espera a que termine el navegador.
5. Tu archivo `.rvz` se descarga cuando está listo. Si no se guardó, selecciona **Descargar otra vez** (o el botón de descarga con el nombre del archivo).

Si falta `.rvz` en **Salida**, asegúrate de que en **Entradas** haya un solo disco de GameCube o Wii. Con varios archivos se ofrecen formatos de archivo comprimido (`.zip` o `.7z`). Una `.iso` de otra consola, como un DVD de PS2 o un disco de PC, no ofrecerá `.rvz`.

Mantén abierta esta pestaña hasta que terminen la compresión y la descarga. Para detenerla antes, selecciona el botón de cancelar en la barra de progreso.

## Probar con un disco de práctica

[Extrae](convert-rvz-to-iso-browser.md) [practice-disc.rvz](../../samples/practice-discs/practice-disc.rvz) para obtener `practice-disc.iso` (`1048576` bytes). Es un pequeño archivo de prueba, no un juego jugable, así que no arrancará en un emulador.

Añade `practice-disc.iso` a Comprimir y elige `.rvz`. Extrae el nuevo `.rvz` otra vez a ISO y comprueba su suma de verificación SHA-1 (huella digital). Es `cdb3b5b9a22d56bb13987dbb408ef961a19b9761` en ambos casos porque RVZ no pierde datos.

## Si la conversión falla

| Qué ves | Qué hacer |
| --- | --- |
| `.rvz` falta en **Salida** | Deja un solo `.iso`, `.gcm` o `.wbfs` único en **Entradas**. Debe contener un disco de GameCube o Wii, diga lo que diga su nombre de archivo. |
| El disco es de otra consola | Usa [CHD](convert-to-chd-browser.md) para una imagen de CD o DVD. |
| Falta memoria o almacenamiento | Cierra otras pestañas pesadas y libera espacio en el disco, o usa la [compresión nativa](../../how-to/work-with-archives.md#compress-a-rom-or-disc-image-instead) (en inglés). |

## Comprobar el resultado

Abre el archivo `.rvz` en Dolphin o en otro emulador compatible con RVZ. Conserva la ISO original hasta probar el nuevo archivo.

Para comprobar de nuevo que no cambió ningún dato del juego, [descomprime el RVZ a ISO](convert-rvz-to-iso-browser.md). Compara la suma de verificación de esa ISO con tu ISO original en [Sumas de verificación](https://rom-weaver.com/file-checksum).

Deja suficiente espacio libre en tu dispositivo para la ISO y la salida comprimida. El tamaño final depende del juego y los ajustes. (Si ajustas **Tamaño de bloque** en **Opciones**, el valor predeterminado es `131072` bytes y acepta potencias de dos entre `32768` y `1073741824` bytes, como `65536` o `1048576`.)

Para aplicar primero un mod o una traducción, [parchea el disco de GameCube o Wii](../../how-to/patch-gamecube-wii-games-browser.md) (en inglés) y guárdalo como `.rvz`.

[Elegir un formato de compresión](../../explanation/compression-formats.md) (en inglés) compara RVZ con CHD y Z3DS. Para otros discos, usa el [conversor de CHD](convert-to-chd-browser.md), incluso para [BIN/CUE a CHD](convert-to-chd-browser.md#convertir-un-disco-bincue-a-chd).
