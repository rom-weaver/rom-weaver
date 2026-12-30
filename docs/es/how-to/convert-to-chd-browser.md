# Convertir ISO o BIN/CUE a CHD online

Comprime imágenes de disco ISO o BIN/CUE a CHD en tu navegador. Usa este conversor de CHD sin subir archivos ni crear una cuenta.

<!-- START doctoc -->
## Table of contents

- [Añadir el disco](#a%C3%B1adir-el-disco)
- [Convertir un disco BIN/CUE a CHD](#convertir-un-disco-bincue-a-chd)
- [Crear el CHD](#crear-el-chd)
- [Si CHD no aparece](#si-chd-no-aparece)
- [Comprobar el resultado y el espacio](#comprobar-el-resultado-y-el-espacio)

<!-- END doctoc -->

## Añadir el disco

1. Abre [Comprimir](https://rom-weaver.com/compress-files?output=chd).
2. Para un DVD, añade solo el archivo `.iso`. Para un CD o GD-ROM, añade la hoja `.cue` o `.gdi` con todas sus pistas. También puedes elegir los archivos con **Elegir un disco ISO o CUE/BIN** en esta página. O suéltalos aquí para abrir Comprimir con ellos.
3. Deja en **Entradas** solo los archivos de ese disco.

Si la imagen está dentro de un ZIP o 7z, añade el archivo comprimido. Selecciona la ISO o el conjunto CUE/BIN completo y confirma la selección.

## Convertir un disco BIN/CUE a CHD

Un CD suele tener una hoja `.cue` y un archivo `.bin` por pista. Por ejemplo, un disco de dos pistas tiene estos archivos:

- `juego.cue`
- `juego (Track 1).bin`
- `juego (Track 2).bin`

Añade los tres archivos a la vez, incluidas las pistas de audio. No cambies sus nombres: la hoja CUE los usa para encontrar cada pista. Cambiar la extensión de BIN a ISO no convierte los sectores.

## Crear el CHD

1. En **Salida**, elige **CHD**.
2. Escribe el nombre del archivo, sin la extensión, o deja el que aparece.
3. Mantén los códecs predeterminados o abre **Opciones** para cambiar la compresión.
4. Selecciona **Comprimir y descargar** y espera el resultado.
5. El archivo `.chd` se descarga cuando está listo. Si no se guarda, selecciona **Descargar**.

## Si CHD no aparece

- Comprueba que has añadido todas las pistas que nombra la hoja CUE o GDI.
- Quita las hojas adicionales y los archivos que no pertenecen al disco.
- Si solo tienes un `.bin`, añade también su hoja `.cue`.
- Si es una ISO, puede estar incompleta. Su tamaño debe ser un múltiplo exacto de 2048 o 2352 bytes.

**Comprimir** crea CHD solo a partir de imágenes de CD, GD-ROM y DVD. Para otras entradas, consulta la [referencia de formatos (en inglés)](../../reference/formats.md).

## Comprobar el resultado y el espacio

Reserva espacio para el disco original, el almacenamiento de trabajo del navegador y el CHD. Mantén esta página abierta hasta que termine la descarga.

Prueba el CHD en tu emulador antes de borrar los archivos originales. La compatibilidad depende del emulador y de su versión.

Para cambiar antes un juego de PS2, [parchea el disco (en inglés)](../../how-to/patch-ps2-games-browser.md). Aplicar puede guardarlo como CHD.

Para recuperar los archivos del disco, sigue [Convertir CHD a ISO, BIN/CUE o GDI](extract-chd-browser.md).
