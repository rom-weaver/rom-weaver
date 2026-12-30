# Convertir RVZ a ISO online

Convierte una imagen de disco RVZ de GameCube o Wii a ISO en tu navegador sin instalar Dolphin. Usa este conversor de RVZ a ISO sin subir tu disco.

<!-- START doctoc -->
## Table of contents

- [Extraer la ISO](#extraer-la-iso)
- [Probar con un disco de práctica](#probar-con-un-disco-de-pr%C3%A1ctica)
- [Si la conversión falla](#si-la-conversi%C3%B3n-falla)
- [Comprobar la compatibilidad y el espacio](#comprobar-la-compatibilidad-y-el-espacio)

<!-- END doctoc -->

## Extraer la ISO

1. Abre [Extraer](https://rom-weaver.com/extract-files).
2. Añade un archivo `.rvz` en **Archivo comprimido**. También puedes elegirlo con **Elegir un archivo CHD o RVZ** en esta página. O suéltalo aquí para abrir Extraer con él.
3. Espera a que **Archivos** muestre la ISO, con el mismo nombre base que tu RVZ.
4. Mantén la ISO seleccionada.
5. Selecciona **Descargar 1 archivo**.
6. Guarda el archivo `.iso`.

La herramienta acepta un archivo comprimido o una imagen de disco cada vez. Añade otro solo cuando termine la descarga.

## Probar con un disco de práctica

Guarda [practice-disc.rvz](../../samples/practice-discs/practice-disc.rvz) y añádelo a Extraer. Este archivo de 2728 bytes es una imagen sintética de GameCube, no un juego. Un emulador no puede arrancarla.

Extraer crea `practice-disc.iso`, de 1048576 bytes. Su SHA-1 en [Sumas de verificación](https://rom-weaver.com/file-checksum) es `cdb3b5b9a22d56bb13987dbb408ef961a19b9761`.

## Si la conversión falla

| Qué ves | Qué hacer |
| --- | --- |
| **no es un archivo comprimido ni una imagen de disco que Extraer pueda abrir** | El contenido no es RVZ, diga lo que diga el nombre. Consigue de nuevo el `.rvz` original. |
| La extracción se detiene a medias con un error | El RVZ está incompleto o dañado. Compara su tamaño o su suma de verificación con el origen y vuelve a copiarlo o descargarlo. |
| Falta memoria o almacenamiento | Cierra otras pestañas que consuman mucho y libera espacio en el disco, o usa la [extracción nativa (en inglés)](../../how-to/work-with-archives.md#extract-an-iso-from-rvz). |

## Comprobar la compatibilidad y el espacio

RVZ guarda los datos de los discos de GameCube y Wii de forma eficiente. La ISO es compatible con más herramientas, pero suele ocupar más espacio.

Reserva espacio para la ISO descomprimida, el almacenamiento de trabajo del navegador y la descarga. No basta con el tamaño del RVZ. La memoria, la cuota del navegador y el espacio libre varían; no hay un tamaño máximo garantizado. Mantén la pestaña abierta hasta que termine la descarga.

Por ejemplo, `mi-disco.rvz` genera `mi-disco.iso`. Si guardaste la ISO original, compara su suma de verificación con la de la ISO extraída. Usa [Sumas de verificación](https://rom-weaver.com/file-checksum). No la compares con la del RVZ. Conserva el RVZ hasta probar la ISO.

Para aplicar un parche no necesitas extraer antes la ISO. [Parchea el disco de GameCube o Wii (en inglés)](../../how-to/patch-gamecube-wii-games-browser.md) en RVZ.

Para otros archivos, usa la guía [Extraer archivos (en inglés)](../../how-to/extract-files-browser.md). Para volver a comprimir la ISO, sigue [Convertir ISO a RVZ](convert-to-rvz-browser.md).
