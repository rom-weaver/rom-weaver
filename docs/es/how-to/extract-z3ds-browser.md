# Convertir Z3DS o ZCCI a CCI online

En imágenes de cartucho, cambia `.3ds` por `.cci` o viceversa. [Convierte un `.cia` descifrado a `.cci`](../../how-to/convert-cia-to-cci-browser.md) (en inglés). Descomprime `.z3ds` o `.zcci` aquí sin subir archivos.

<!-- START doctoc -->
## Table of contents

- [Descomprimir el archivo de 3DS](#descomprimir-el-archivo-de-3ds)
- [Probar con un cartucho de práctica](#probar-con-un-cartucho-de-pr%C3%A1ctica)
- [Comprobar el nombre del archivo](#comprobar-el-nombre-del-archivo)
- [Si la conversión falla](#si-la-conversi%C3%B3n-falla)
- [Comprobar el resultado y el espacio](#comprobar-el-resultado-y-el-espacio)

<!-- END doctoc -->

## Descomprimir el archivo de 3DS

1. Abre [Extraer](https://rom-weaver.com/extract-files).
2. Añade un archivo `.z3ds`, `.zcci`, `.zcxi`, `.zcia` o `.z3dsx` en **Archivo comprimido**, elígelo con **Elegir un archivo Z3DS** en esta página o suéltalo aquí para abrir Extraer con él.
3. Espera a que **Archivos** muestre el archivo descomprimido.
4. Mantén ese archivo seleccionado y elige **Descargar 1 archivo**.
5. Guarda la descarga antes de añadir otro archivo.

Mantén la pestaña abierta hasta que termine la descarga. Si el archivo está dentro de un ZIP o 7z, puedes añadir ese archivo comprimido.

## Probar con un cartucho de práctica

Guarda [practice-cartridge.zcci](../../samples/practice-discs/practice-cartridge.zcci) y añádelo a Extraer. Este archivo de 484 bytes es una imagen de cartucho sintética, no un juego. Un emulador no puede arrancarla.

Extraer crea `practice-cartridge.cci`, de 1048576 bytes. Su SHA-1 en [Sumas de verificación](https://rom-weaver.com/file-checksum) es `71a452b2343241da261b0efb08603f1a9b1e3c1c`.

## Comprobar el nombre del archivo

| Archivo comprimido | Resultado |
| --- | --- |
| `.zcci` | `.cci` |
| `.zcxi` | `.cxi` |
| `.zcia` | `.cia` |
| `.z3dsx` | `.3dsx` |

Un `.z3ds` puede producir un `.cci` cuando contiene una imagen de cartucho. Cambiar la extensión de `.zcia` a `.z3ds` no convierte un CIA en una imagen de cartucho. Para eso, sigue [Convertir CIA a CCI (en inglés)](../../how-to/convert-cia-to-cci-browser.md).

<a id="si-el-emulador-no-abre-el-archivo"></a>

## Si la conversión falla

| Qué ves | Qué hacer |
| --- | --- |
| **no es un archivo comprimido ni una imagen de disco que Extraer pueda abrir** | El contenido no es Z3DS, diga lo que diga el nombre. Consigue de nuevo el archivo comprimido original. |
| La extracción se detiene con un error | El archivo está incompleto o dañado. Compara su tamaño o su suma de verificación con el origen y vuelve a copiarlo o descargarlo. |
| El emulador no abre el archivo extraído | La extracción quita la compresión, pero no descifra la ROM. Comprueba si tu emulador necesita una copia descifrada. |

## Comprobar el resultado y el espacio

Si guardaste el archivo original sin comprimir, compara ambos en [Sumas de verificación](https://rom-weaver.com/file-checksum). Conserva la copia comprimida hasta probar el resultado.

Reserva espacio para el archivo descomprimido y para la descarga.

Para aplicar un parche no necesitas extraer antes: [parchea la ROM de 3DS (en inglés)](../../how-to/patch-3ds-roms-browser.md) tal como está.

Para volver a comprimirlo, sigue [Comprimir 3DS a Z3DS (en inglés)](../../how-to/convert-to-z3ds-browser.md).
