# Convertir CIA a CCI online

Convierte un paquete Nintendo 3DS `.cia` descifrado en una imagen de cartucho `.cci` en tu navegador. No se sube nada y las particiones se copian sin cambios.

<!-- START doctoc -->
## Table of contents

- [Convertir la CIA](#convertir-la-cia)
- [Probar con un paquete de práctica](#probar-con-un-paquete-de-pr%C3%A1ctica)
- [Si la conversión falla](#si-la-conversi%C3%B3n-falla)
- [Comprobar el resultado](#comprobar-el-resultado)

<!-- END doctoc -->

## Convertir la CIA

1. Abre [Convertir](https://rom-weaver.com/convert-files).
2. Añade un archivo `.cia`. También puedes soltarlo aquí o usar **Elegir un archivo CIA** en esta página.
3. En **Salida**, mantén **CCI**. Cambia el nombre del archivo si quieres.
4. Selecciona **Convertir**.
5. El archivo `.cci` se descarga cuando está listo. Si no se guardó, selecciona **Descargar**.

Si quieres guardar el propio `.cia` en un archivo más pequeño, elige **.zcia**. Eso no crea una imagen de cartucho.

Mantén la página abierta hasta que terminen la conversión y la descarga. Para detener la conversión, usa el control de cancelar de la barra de progreso.

Cambiar el nombre de un `.cia` a `.cci` no lo convierte. Un `.cci` y un `.3ds` de cartucho tienen el mismo formato. Puedes renombrar el resultado a `.3ds`.

Si tu archivo es un `.zcia`, [descomprímelo primero](extract-z3ds-browser.md). Si está dentro de un ZIP o 7z, extrae primero ese archivo comprimido. Después añade el `.cia` en sí.

## Probar con un paquete de práctica

Guarda [practice-package.cia](../../samples/practice-discs/practice-package.cia) y añádelo a Convertir. Este archivo de 17216 bytes es sintético, no es un juego. Un emulador no puede iniciarlo.

Convertir crea `practice-package.cci` de 18944 bytes. Su SHA-1 en [Sumas de verificación](https://rom-weaver.com/file-checksum) es `f3f6f2fef702ee2d9835ee8ecc563095bd4b670d`.

## Si la conversión falla

| Qué ves | Qué hacer |
| --- | --- |
| El archivo **está cifrado** | rom-weaver no tiene claves de consola. Descifra la CIA con una herramienta que use las claves de tu propia consola. Después convierte la copia descifrada. |
| El archivo **es una actualización, contenido descargable o un título del sistema** | No tienen forma de cartucho. Instala la CIA en tu emulador o en tu consola. |
| El archivo **está cortado** | El archivo está incompleto. Compara su tamaño con el origen y vuelve a copiarlo o descargarlo. |

## Comprobar el resultado

Abre el `.cci` en tu emulador. Conserva el `.cia` hasta comprobarlo.

Si Convertir avisa de que el contenido **no coincide con su SHA-256**, la CIA puede estar dañada. Algunas herramientas de descifrado conservan el hash antiguo, así que un archivo bueno también puede mostrar este aviso.

La nueva cabecera de cartucho no está firmada. Dos paquetes homebrew convertidos arrancan en Azahar 2127.1.1. La conversión no se ha probado en una consola ni en un flashcart. Tampoco se han probado juegos reales con datos de guardado.

Para reducir el resultado, [comprímelo a ZCCI](convert-to-z3ds-browser.md). Para convertir desde una terminal, usa la [guía de archivos de la CLI](../../how-to/work-with-archives.md#convert-a-3ds-cia-to-cci) (en inglés). La [referencia de formatos](../../reference/formats.md#cia-to-cci) (en inglés) lista lo que contiene la nueva cabecera.
