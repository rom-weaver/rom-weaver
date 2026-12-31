# Convertir RVZ a ISO online

Descomprime una imagen de disco RVZ de GameCube o Wii a ISO localmente en tu navegador. No hace falta instalar Dolphin y tu juego se queda en tu dispositivo.

<!-- START doctoc -->
## Table of contents

- [Extraer la ISO](#extraer-la-iso)
- [Probar con un disco de práctica](#probar-con-un-disco-de-pr%C3%A1ctica)
- [Si la conversión falla](#si-la-conversi%C3%B3n-falla)
- [Comprobar la compatibilidad y el espacio](#comprobar-la-compatibilidad-y-el-espacio)

<!-- END doctoc -->

## Extraer la ISO

Para empezar aquí mismo, selecciona **Elegir un archivo CHD o RVZ** en esta página o suelta tu archivo `.rvz` en la página.

1. O abre [Extraer](https://rom-weaver.com/extract-files) y añade un archivo `.rvz` en **Archivo comprimido**.
2. Espera a que **Archivos** muestre tu archivo `.iso`, conservando el nombre de tu RVZ (cambiando `.rvz` por `.iso`).
3. Mantén la ISO marcada.
4. Selecciona **Descargar 1 archivo** y guarda el `.iso`.

Extraer procesa una imagen de disco cada vez. Espera a que termine la descarga antes de añadir otro archivo.

## Probar con un disco de práctica

Descarga [practice-disc.rvz](../../samples/practice-discs/practice-disc.rvz) y añádelo a Extraer. Este archivo de 2728 bytes es un pequeño archivo de prueba de GameCube, no un juego jugable, así que un emulador no puede arrancarlo.

Extraer crea `practice-disc.iso` (`1048576` bytes). Su suma de verificación SHA-1 (huella digital) en [Sumas de verificación](https://rom-weaver.com/file-checksum) es `cdb3b5b9a22d56bb13987dbb408ef961a19b9761`.

## Si la conversión falla

| Qué ves | Qué hacer |
| --- | --- |
| **no es un archivo comprimido ni una imagen de disco que Extraer pueda abrir** | El archivo no es un RVZ por dentro, diga lo que diga su nombre. Vuelve a descargar o copiar el `.rvz` original. |
| La extracción se detiene a medias con un error | El RVZ está incompleto o dañado. Compara su tamaño o su suma de verificación con el origen y vuelve a copiarlo o descargarlo. |
| Falta memoria o almacenamiento | Cierra otras pestañas pesadas y libera espacio en el disco, o usa la [extracción nativa](../../how-to/work-with-archives.md#extract-an-iso-from-rvz) (en inglés). |

## Comprobar la compatibilidad y el espacio

RVZ ahorra espacio de almacenamiento en discos de GameCube y Wii. Un ISO normal ocupa más espacio, unos 1,4 GB para un disco de GameCube o 4,4 GB para un disco estándar de Wii, pero funciona con más herramientas.

Deja espacio libre de sobra para la ISO descomprimida, el espacio de trabajo del navegador y la descarga guardada. La memoria disponible y los límites de almacenamiento del navegador varían según el dispositivo, así que mantén abierta esta pestaña hasta que termine la descarga. Si los errores de memoria o espacio se repiten, usa la [extracción nativa](../../how-to/work-with-archives.md#extract-an-iso-from-rvz) (en inglés).

Por ejemplo, `mi-disco.rvz` se descomprime a `mi-disco.iso`. Si conservaste la ISO original, compara su suma de verificación en [Sumas de verificación](https://rom-weaver.com/file-checksum) con el `.iso` descomprimido, no con la suma de verificación del `.rvz`. Conserva el RVZ hasta probar la ISO.

Para otros formatos, usa [Extraer archivos](../../how-to/extract-files-browser.md) (en inglés). [Elegir un formato de compresión](../../explanation/compression-formats.md) (en inglés) compara RVZ con otros formatos.

No necesitas una ISO solo para aplicar un parche. [Parchea el disco de GameCube o Wii](../../how-to/patch-gamecube-wii-games-browser.md) (en inglés) directamente como RVZ.

Para volver a comprimir la ISO, sigue [Convertir ISO a RVZ](convert-to-rvz-browser.md).
