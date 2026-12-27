# Convertir Z3DS o ZCCI a CCI online

Descomprime ROMs de Nintendo 3DS en formato `.z3ds` o `.zcci` en tu navegador, sin subir archivos. Un volcado de cartucho `.3ds` ya es un `.cci`: basta con cambiar la extensión.

<!-- START doctoc -->
## Table of contents

- [Descomprimir el archivo de 3DS](#descomprimir-el-archivo-de-3ds)
- [Comprobar el nombre del archivo](#comprobar-el-nombre-del-archivo)
- [Si el emulador no abre el archivo](#si-el-emulador-no-abre-el-archivo)
- [Comprobar el resultado y el espacio](#comprobar-el-resultado-y-el-espacio)

<!-- END doctoc -->

## Descomprimir el archivo de 3DS

1. Abre [Extract](https://rom-weaver.com/extract-files).
2. Añade un archivo `.z3ds`, `.zcci`, `.zcxi`, `.zcia` o `.z3dsx` en **Archivo comprimido**.
3. Espera a que **Archivos** muestre el archivo descomprimido.
4. Mantén ese archivo seleccionado y elige **Descargar 1 archivo**.
5. Guarda la descarga antes de añadir otro archivo.

Mantén la pestaña abierta hasta que termine la descarga. Si el archivo está dentro de un ZIP o 7z, puedes añadir ese archivo comprimido.

## Comprobar el nombre del archivo

| Archivo comprimido | Resultado |
| --- | --- |
| `.zcci` | `.cci` |
| `.zcxi` | `.cxi` |
| `.zcia` | `.cia` |
| `.z3dsx` | `.3dsx` |

Un `.z3ds` puede producir un `.cci` cuando contiene una imagen de cartucho. Cambiar la extensión de `.zcia` a `.z3ds` no convierte un CIA en una imagen de cartucho. Para eso, sigue [Convertir CIA a CCI (en inglés)](../../how-to/convert-cia-to-cci-browser.md).

## Si el emulador no abre el archivo

La extracción quita la compresión, pero no descifra la ROM. Comprueba si tu emulador necesita una copia descifrada.

Si la extracción se detiene con un error, el archivo puede estar incompleto o dañado. Compara su tamaño o su suma de verificación con el origen y vuelve a copiarlo.

## Comprobar el resultado y el espacio

Si guardaste el archivo original sin comprimir, compara ambos con la [herramienta de sumas de verificación](https://rom-weaver.com/file-checksum). Conserva la copia comprimida hasta probar el resultado.

Reserva espacio para el archivo descomprimido y para la descarga. Para volver a comprimirlo, sigue [Comprimir 3DS a Z3DS (en inglés)](../../how-to/convert-to-z3ds-browser.md).
