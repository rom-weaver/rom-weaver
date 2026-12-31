# Convertir CHD a ISO, BIN/CUE o GDI

Descomprime una imagen de disco CHD a ISO, BIN/CUE o GDI en tu navegador, sin subidas ni cuenta. Los archivos se quedan en tu dispositivo.

Los DVD se descomprimen a ISO. Los CD se descomprimen a BIN/CUE. Los GD-ROM de Dreamcast se descomprimen a BIN/CUE por defecto, o a GDI cuando **Dividir BIN por pista** está activado.

<!-- START doctoc -->
## Table of contents

- [Extraer el disco](#extraer-el-disco)
- [Descargar los archivos del disco](#descargar-los-archivos-del-disco)
- [Si la conversión falla](#si-la-conversi%C3%B3n-falla)
- [Comprobar el resultado y el espacio](#comprobar-el-resultado-y-el-espacio)

<!-- END doctoc -->

## Extraer el disco

Para empezar aquí mismo, selecciona **Elegir un archivo CHD o RVZ** en esta página o suelta tu archivo `.chd` en la página.

1. O abre [Extraer](https://rom-weaver.com/extract-files) y añade un archivo `.chd` en **Archivo comprimido**.
2. Espera a que los archivos descomprimidos aparezcan en **Archivos**. Un CD o GD-ROM sale por defecto como un archivo `.bin` y un archivo `.cue`.
3. Para CD con varias pistas o GD-ROM de Dreamcast, aparece **Opciones** en **Archivos** con **Dividir BIN por pista**. Déjalo desactivado para la mayoría de emuladores de CD, o actívalo si tu herramienta o emulador de Dreamcast necesita un `.bin` por pista (o pistas `.gdi`).

Extraer procesa una imagen de disco cada vez. Puedes cancelar desde la barra de progreso y seleccionar **Extraer de nuevo** para volver a ejecutarlo con otra disposición de pistas.

## Descargar los archivos del disco

Todos los archivos descomprimidos vienen seleccionados de forma predeterminada.

1. Para un DVD (un archivo `.iso`), selecciona **Descargar 1 archivo**.
2. Para un CD o GD-ROM, mantén seleccionados la hoja `.cue` o `.gdi` y todos sus archivos de pista, y luego selecciona el botón de descarga en ZIP (como **Descargar 2 archivos como ZIP**).
3. Cuando el ZIP termine, el navegador lo guarda. Si no se guardó, selecciona **Descargar `<nombre>.zip`**.
4. Descomprime el archivo descargado antes de abrir el disco.
5. Abre el archivo `.iso`, `.cue` o `.gdi` en tu emulador (no un archivo de pista `.bin`).

Mantén la hoja `.cue` o `.gdi` y sus archivos de pista en la misma carpeta con sus nombres originales. No todo CHD puede convertirse en ISO, y cambiar el nombre de un archivo `.bin` a `.iso` no funcionará.

## Si la conversión falla

| Qué ves | Qué hacer |
| --- | --- |
| **no es un archivo comprimido ni una imagen de disco que Extraer pueda abrir** | El archivo no es un CHD válido por dentro, diga lo que diga su nombre. Vuelve a descargar o copiar el `.chd` original. |
| El CHD no se abre | Suele estar incompleto. Compara su tamaño o su suma de verificación (huella digital) con el origen y vuelve a copiarlo o descargarlo. |
| Esperabas una ISO y obtuviste BIN/CUE | El CHD contiene un juego de CD, no un DVD. Abre el archivo `.cue` en tu emulador. |
| Falta memoria o almacenamiento | Cierra otras pestañas pesadas y libera espacio en el disco, o usa la [extracción nativa](../../how-to/work-with-archives.md#extract-a-chd) (en inglés). |

## Comprobar el resultado y el espacio

Deja suficiente espacio libre en tu dispositivo para el disco descomprimido, el espacio de trabajo del navegador y la descarga guardada. Los límites de almacenamiento y la memoria del navegador varían según el dispositivo, y debes mantener abierta esta pestaña hasta que termine la descarga. Si los errores de memoria o almacenamiento se repiten, usa la [extracción nativa](../../how-to/work-with-archives.md#extract-a-chd) (en inglés).

Antes de borrar tu `.chd`, comprueba que estén todas las pistas y prueba el disco descomprimido en tu emulador. Para probar primero con un CHD de práctica pequeño, sigue el [tutorial del disco sintético](../../tutorials/patch-compressed-disc.md) (en inglés).

No necesitas descomprimir un CHD de PS2 solo para aplicar un parche. [Parchea el juego de PS2](../../how-to/patch-ps2-games-browser.md) (en inglés) directamente como CHD.

Para volver a comprimir el disco, usa el [conversor de CHD](convert-to-chd-browser.md) o sigue [Convertir un disco BIN/CUE a CHD](convert-to-chd-browser.md#convertir-un-disco-bincue-a-chd). Para otros archivos comprimidos, sigue [Extraer archivos](../../how-to/extract-files-browser.md) (en inglés).
