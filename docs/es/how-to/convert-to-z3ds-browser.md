# Convertir 3DS a Z3DS y ZCCI online

Comprime archivos de Nintendo 3DS a formatos Z3DS en tu navegador para ahorrar espacio. Los archivos se quedan en tu dispositivo.

Los archivos comprimidos siguen cargando en emuladores como Azahar. Las entradas compatibles son juegos de cartucho (`.3ds`, `.cci`), paquetes de instalación (`.cia`) y aplicaciones independientes o homebrew (`.cxi`, `.app`, `.3dsx`). Comprimir convierte `.3ds` o `.cci` en `.zcci`, `.cxi` o `.app` en `.zcxi`, `.cia` en `.zcia` y `.3dsx` en `.z3dsx`.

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
2. Añade un archivo `.3ds`, `.cci`, `.cxi`, `.cia`, `.3dsx` o `.app` en **Entradas**. También puedes usar **Elegir un archivo de Nintendo 3DS** en esta página o soltarlo aquí para abrir Comprimir con él.
3. Quita cualquier otro archivo de **Entradas** antes de elegir el formato de salida.

Si la ROM está dentro de un `.zip`, `.7z` o un archivo 3DS ya comprimido, añade ese archivo a Comprimir. Selecciona dentro la ROM y elige **Añadir 1 archivo**.

## Crear el archivo comprimido

1. En **Salida**, elige el formato comprimido correspondiente (**.zcci** para `.3ds`/`.cci`, **.zcxi** para `.cxi`/`.app`, **.zcia** para `.cia` o **.z3dsx** para `.3dsx`).
2. Cambia el nombre del archivo de salida si quieres (sin escribir la extensión).
3. Mantén el nivel de compresión predeterminado o abre **Opciones** para cambiarlo.
4. Selecciona **Comprimir y descargar** (o **Comprimir** en algunos navegadores móviles) y espera a que termine.
5. El archivo comprimido se descarga cuando está listo. Si no se guardó automáticamente, selecciona el botón **Descargar otra vez** (o **Descargar**) que aparece junto al nombre del archivo.

Comprimir muestra la extensión comprimida exacta que corresponde al archivo que añadiste (por ejemplo, `.3ds` da **.zcci**, mientras que `.cia` da **.zcia**). Mantén la extensión que asigna Comprimir. La [referencia de nombres de Z3DS](../../reference/formats.md#z3ds-filename-variants) (en inglés) lista cada asignación.

Si el formato comprimido falta en **Salida**, revisa la extensión del archivo y deja un solo archivo en **Entradas**. Cambiar la extensión de un archivo no convierte su contenido, y la compresión falla si el archivo no contiene datos reales de 3DS.

## Probar con un cartucho de práctica

[Extrae](extract-z3ds-browser.md) [practice-cartridge.zcci](../../samples/practice-discs/practice-cartridge.zcci) para obtener `practice-cartridge.cci`, un archivo de prueba de 1048576 bytes (no es un juego real). Añádelo a Comprimir y elige **.zcci** para crear `practice-cartridge.zcci`.

Extrae tu nuevo archivo y comprueba `practice-cartridge.cci` en [Sumas de verificación](https://rom-weaver.com/file-checksum). Su suma de verificación SHA-1 (huella digital) es `71a452b2343241da261b0efb08603f1a9b1e3c1c` en ambos casos porque Z3DS no pierde datos (no se pierde ni se altera ningún dato).

## Si la conversión falla

| Qué ves | Qué hacer |
| --- | --- |
| Falta **.zcci**, **.zcxi**, **.zcia** o **.z3dsx** en **Salida** | Deja un solo archivo en **Entradas** y comprueba que su extensión esté en la [lista anterior](#a%C3%B1adir-el-archivo-de-nintendo-3ds). |
| La compresión falla | El archivo no contiene datos válidos de 3DS, diga lo que diga su nombre. Vuelve a copiar o descargar el archivo original. |
| Falta memoria o espacio de almacenamiento | Cierra otras pestañas pesadas y libera espacio en disco, o usa la [compresión nativa](../../how-to/work-with-archives.md#compress-a-rom-or-disc-image-instead) (en inglés). |

## Comprobar el resultado

Prueba el archivo comprimido en un emulador compatible con su formato Z3DS. Conserva el archivo original hasta comprobar el resultado.

Para verificar los datos sin comprimir, [extrae el archivo comprimido](extract-z3ds-browser.md), añádelo a [Sumas de verificación](https://rom-weaver.com/file-checksum) y pega la suma de verificación original en **Comparar con una suma de verificación esperada**.

Reserva espacio libre suficiente para el archivo original y la salida comprimida. La compresión no elimina el cifrado de la consola Nintendo (así que un volcado cifrado seguirá sin ejecutarse en un emulador). Tampoco convierte un paquete instalable `.cia` en una imagen de cartucho; para hacerlo, sigue [Convertir CIA a CCI](convert-cia-to-cci-browser.md).

Para aplicar antes un mod o una traducción al juego, [aplica un parche a la ROM de 3DS](../../how-to/patch-3ds-roms-browser.md) (en inglés); la página **Aplicar** puede guardar el archivo parcheado comprimido.

[Elegir un formato de compresión](../../explanation/compression-formats.md#3ds-rom-compression-z3ds) (en inglés) explica la compatibilidad de Z3DS. Para discos de GameCube y Wii, usa [Convertir ISO a RVZ](convert-to-rvz-browser.md).
