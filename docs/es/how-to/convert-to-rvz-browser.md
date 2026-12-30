# Convertir ISO a RVZ online

Comprime una ISO de GameCube o Wii a RVZ en tu navegador. Usa este conversor de ISO a RVZ sin subir tu disco ni crear una cuenta.

<!-- START doctoc -->
## Table of contents

- [Añadir la ISO](#a%C3%B1adir-la-iso)
- [Crear el RVZ](#crear-el-rvz)
- [Probar con un disco de práctica](#probar-con-un-disco-de-pr%C3%A1ctica)
- [Si RVZ no aparece](#si-rvz-no-aparece)
- [Comprobar el resultado](#comprobar-el-resultado)

<!-- END doctoc -->

## Añadir la ISO

1. Abre [Comprimir](https://rom-weaver.com/compress-files).
2. Añade un archivo `.iso`, `.gcm` o `.wbfs` de GameCube o Wii en **Entradas**. También puedes elegirlo con **Elegir un archivo ISO** en esta página. O suéltalo aquí para abrir Comprimir con él.
3. Quita los demás archivos antes de elegir el formato.

La imagen debe ser de GameCube o Wii. Cambiar la extensión de otra imagen a `.iso` no la hace compatible con RVZ.

Comprimir acepta un `.wbfs` completo. Si el tuyo está dividido en `.wbf1` y otras partes, [extráelo antes a ISO (en inglés)](../../how-to/extract-files-browser.md).

Si la imagen está dentro de un ZIP o 7z, añade ese archivo comprimido. Selecciona la imagen de disco y elige **Añadir 1 archivo**.

## Crear el RVZ

1. En **Salida**, elige **RVZ**.
2. Escribe el nombre del archivo, sin la extensión.
3. Mantén la compresión predeterminada o abre **Opciones** para cambiarla.
4. Selecciona **Comprimir y descargar** y espera el resultado.
5. El archivo `.rvz` se descarga cuando está listo. Si no se guarda, selecciona **Descargar**.

El tamaño de bloque predeterminado es 131072 bytes. En **Opciones** puedes escribir otra potencia de dos entre 32768 y 1073741824 bytes, como 65536 o 1048576. Un valor no válido muestra un error antes de empezar.

Mantén la pestaña abierta hasta que termine la descarga.

## Probar con un disco de práctica

[Extrae](convert-rvz-to-iso-browser.md) [practice-disc.rvz](../../samples/practice-discs/practice-disc.rvz) para obtener `practice-disc.iso`, una imagen sintética de GameCube de 1048576 bytes. Añade la ISO a Comprimir y elige **RVZ**.

Extrae el RVZ nuevo y comprueba otra vez la ISO. Su SHA-1 es `cdb3b5b9a22d56bb13987dbb408ef961a19b9761` en ambos casos, porque RVZ no pierde datos.

## Si RVZ no aparece

Deja un solo `.iso`, `.gcm` o `.wbfs` en **Entradas**. Con varios archivos, la salida es un archivo comprimido. RVZ solo aparece si rom-weaver reconoce un disco de GameCube o Wii. Para un CD o DVD de otra consola, sigue [Convertir ISO o BIN/CUE a CHD](convert-to-chd-browser.md).

Si falta memoria o espacio, cierra otras pestañas y libera espacio en el disco. También puedes usar la [compresión nativa (en inglés)](../../how-to/work-with-archives.md#compress-a-rom-or-disc-image-instead).

## Comprobar el resultado

Abre el RVZ en un emulador compatible. Conserva la ISO original hasta probarlo.

RVZ no pierde datos. Para comprobarlo, [convierte el RVZ a ISO](convert-rvz-to-iso-browser.md). Compara ambas ISO en [Sumas de verificación](https://rom-weaver.com/file-checksum).

Para cambiar antes el juego, [parchea el disco de GameCube o Wii (en inglés)](../../how-to/patch-gamecube-wii-games-browser.md). Aplicar puede guardarlo como RVZ.
