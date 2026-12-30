# Convertir CHD a ISO, BIN/CUE o GDI online

Descomprime un CHD en tu navegador con este conversor de CHD a ISO. El disco no se sube a ningún sitio.

Los DVD generan una ISO. Los CD generan BIN/CUE. Los GD-ROM de Dreamcast generan BIN/CUE por defecto, o GDI con **Dividir BIN por pista**.

<!-- START doctoc -->
## Table of contents

- [Extraer el disco](#extraer-el-disco)
- [Descargar los archivos del disco](#descargar-los-archivos-del-disco)
- [Si la conversión falla](#si-la-conversi%C3%B3n-falla)
- [Comprobar el resultado y el espacio](#comprobar-el-resultado-y-el-espacio)

<!-- END doctoc -->

## Extraer el disco

1. Abre [Extraer](https://rom-weaver.com/extract-files).
2. Añade un archivo `.chd` en **Archivo comprimido**. También puedes elegirlo con **Elegir un archivo CHD o RVZ** en esta página. O suéltalo aquí para abrir Extraer con él.
3. Para un CD con varias pistas, elige **Un archivo BIN** o **Un archivo BIN por pista**.
4. Espera a que los archivos extraídos aparezcan en **Archivos**.

La herramienta acepta un archivo comprimido o una imagen de disco cada vez. Cancela desde la barra de progreso y usa **Extraer de nuevo** para volver a empezar.

## Descargar los archivos del disco

1. Para un DVD, selecciona la ISO y elige **Descargar 1 archivo**.
2. Para un CD o GD-ROM, selecciona la hoja (CUE o GDI) y todas las pistas.
3. Elige **Descargar N archivos como ZIP** cuando haya varios archivos.
4. Cuando el ZIP esté listo, el navegador lo guarda. Si no ocurre, selecciona **Descargar `<nombre>.zip`**.
5. Descomprime el ZIP antes de abrir el disco en el emulador.

Mantén juntas la hoja CUE o GDI y las pistas, con sus nombres originales. Usa el resultado que aparece en **Archivos**. No todos los CHD se convierten en ISO; cambiar el nombre de un BIN a ISO no convierte los sectores.

## Si la conversión falla

| Qué ves | Qué hacer |
| --- | --- |
| **no es un archivo comprimido ni una imagen de disco que Extraer pueda abrir** | El contenido no es CHD, diga lo que diga el nombre. Consigue de nuevo el `.chd` original. |
| El CHD no se abre | Suele estar incompleto. Compara su tamaño o su suma de verificación con el origen y vuelve a copiarlo o descargarlo. |
| Esperabas una ISO y obtuviste BIN/CUE | El CHD contiene un CD, no un DVD. Abre el `.cue` en tu emulador. |
| Falta memoria o almacenamiento | Cierra otras pestañas que consuman mucho y libera espacio en el disco, o usa la [extracción nativa (en inglés)](../../how-to/work-with-archives.md#extract-a-chd). |

## Comprobar el resultado y el espacio

Reserva espacio para el disco descomprimido, para el almacenamiento de trabajo del navegador y para la descarga. Las cuotas y la memoria varían según el dispositivo. Mantén esta página abierta hasta que termine la descarga.

Para practicar sin riesgo, sigue el [tutorial del disco sintético (en inglés)](../../tutorials/patch-compressed-disc.md). Tras aplicar sus dos parches, **Un archivo BIN** genera 32768 bytes con el SHA-1 `ebce631d802abe7c450e3f6cb658f9679701fdd6`. Comprueba el BIN extraído en [Sumas de verificación](https://rom-weaver.com/file-checksum), no el CHD ni el CUE.

Confirma que están todas las pistas de tu disco. Pruébalo en el emulador antes de borrar el CHD. Es normal que un CD genere BIN/CUE en lugar de ISO.

Para aplicar un parche a un disco de PS2 no necesitas extraerlo antes. [Parchea el juego de PS2 (en inglés)](../../how-to/patch-ps2-games-browser.md) en CHD.

Para volver a comprimir el disco, sigue [Convertir ISO o BIN/CUE a CHD](convert-to-chd-browser.md). Para otros archivos, usa la guía [Extraer archivos (en inglés)](../../how-to/extract-files-browser.md).
