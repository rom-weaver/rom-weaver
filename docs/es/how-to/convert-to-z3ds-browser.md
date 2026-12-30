# Convertir 3DS a Z3DS y ZCCI online

Comprime archivos `.3ds`, `.cci`, `.cxi`, `.cia`, `.3dsx` o `.app` en tu navegador con este conversor de Z3DS. Los archivos se quedan en tu dispositivo.

<!-- START doctoc -->
## Table of contents

- [Añadir el archivo de Nintendo 3DS](#a%C3%B1adir-el-archivo-de-nintendo-3ds)
- [Crear el archivo comprimido](#crear-el-archivo-comprimido)
- [Probar con un cartucho de práctica](#probar-con-un-cartucho-de-pr%C3%A1ctica)
- [Si la conversión falla](#si-la-conversi%C3%B3n-falla)
- [Comprobar el resultado](#comprobar-el-resultado)

<!-- END doctoc -->

## Añadir el archivo de Nintendo 3DS

1. Abre [Comprimir](https://rom-weaver.com/compress-files).
2. Añade un archivo `.3ds`, `.cci`, `.cxi`, `.cia`, `.3dsx` o `.app` en **Entradas**, elígelo con **Elegir un archivo de Nintendo 3DS** en esta página o suéltalo aquí para abrir Comprimir con él.
3. Quita otros archivos antes de elegir el formato de salida.

Si la ROM está dentro de un ZIP, 7z o un archivo 3DS ya comprimido, añade ese archivo a Comprimir. Selecciona la ROM y elige **Añadir 1 archivo**.

## Crear el archivo comprimido

1. En **Salida**, elige **Z3DS**.
2. Escribe el nombre del archivo de salida sin la extensión.
3. Mantén el nivel de compresión predeterminado o abre **Opciones** para cambiarlo.
4. Selecciona **Comprimir y descargar** y espera el resultado.
5. El archivo comprimido se descarga cuando está listo. Si no se guardó, selecciona **Descargar**.

La opción Z3DS cubre todos los subtipos de 3DS compatibles. Por ejemplo, un archivo `.cia` produce `.zcia`, mientras que `.3dsx` produce `.z3dsx`.

Mantén la extensión que asigna Comprimir. La [referencia de nombres de Z3DS](../../reference/formats.md#z3ds-filename-variants) (en inglés) lista cada asignación.

Si Z3DS no aparece, revisa la extensión de entrada y deja un solo archivo en **Entradas**. Cambiar la extensión no convierte el contenido, y la compresión Z3DS falla si el archivo no tiene contenido de 3DS.

## Probar con un cartucho de práctica

Extrae [practice-cartridge.zcci](../../samples/practice-discs/practice-cartridge.zcci) para obtener `practice-cartridge.cci`, una imagen sintética de cartucho de 1048576 bytes. Añádela a Comprimir y elige **Z3DS**. El resultado es `practice-cartridge.zcci`.

Extrae tu nuevo archivo y comprueba la CCI de nuevo. Su SHA-1 es `71a452b2343241da261b0efb08603f1a9b1e3c1c` en ambos casos, porque Z3DS no pierde datos.

## Si la conversión falla

| Qué ves | Qué hacer |
| --- | --- |
| **Z3DS** falta en **Salida** | Deja un solo archivo en **Entradas** y comprueba que su extensión esté en la [lista anterior](#a%C3%B1adir-el-archivo-de-nintendo-3ds). |
| La compresión falla | El archivo no tiene contenido de 3DS, diga lo que diga el nombre. Consigue de nuevo el archivo original. |
| Falta memoria o espacio de almacenamiento | Cierra otras pestañas pesadas y libera espacio en disco, o usa la [compresión nativa](../../how-to/work-with-archives.md#compress-a-rom-or-disc-image-instead) (en inglés). |

## Comprobar el resultado

Prueba el archivo comprimido en un emulador compatible con su subtipo Z3DS. Conserva el original hasta comprobar el resultado.

Para revisar los bytes sin comprimir, [extrae el archivo comprimido](extract-z3ds-browser.md). Compara su suma de verificación con la del original en [Sumas de verificación](https://rom-weaver.com/file-checksum).

Reserva espacio libre para el original y la salida comprimida. La compresión no descifra la ROM ni convierte un paquete CIA en una imagen de cartucho. Para eso, sigue [Convertir CIA a CCI](convert-cia-to-cci-browser.md).

Para modificar antes el juego, [aplica un parche a la ROM de 3DS](../../how-to/patch-3ds-roms-browser.md) (en inglés); Aplicar puede guardarla comprimida.

[Elegir un formato de compresión](../../explanation/compression-formats.md#3ds-rom-compression-z3ds) (en inglés) explica la compatibilidad de Z3DS. Para discos de GameCube y Wii, usa [Convertir ISO a RVZ](convert-to-rvz-browser.md).
