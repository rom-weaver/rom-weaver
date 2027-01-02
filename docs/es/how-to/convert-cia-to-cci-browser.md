# Convertir CIA a CCI online

Convierte un archivo `.cia` descifrado de Nintendo 3DS en una imagen de cartucho `.cci` para emuladores. Los archivos se quedan en tu dispositivo.

Un `.cia` es un paquete instalable de 3DS y un `.cci` es una imagen de cartucho que puedes abrir directamente en emuladores. ROM Weaver solo convierte `.cia` a `.cci`, no `.cci` a `.cia`.

<!-- START doctoc -->
## Table of contents

- [Convertir la CIA](#convertir-la-cia)
- [Probar con un paquete de práctica](#probar-con-un-paquete-de-pr%C3%A1ctica)
- [Si la conversión falla](#si-la-conversi%C3%B3n-falla)
- [Comprobar el resultado](#comprobar-el-resultado)

<!-- END doctoc -->

## Convertir la CIA

1. Abre [Convertir](https://rom-weaver.com/convert-files).
2. Añade un archivo `.cia` en **Entradas** (en **ROMs y archivos**). También puedes soltarlo aquí o usar **Elegir un archivo CIA** en esta página.
3. En **Salida**, mantén **CCI**. Cambia el nombre del archivo si quieres (sin escribir la extensión).
4. Selecciona **Convertir y descargar** (o **Convertir** en algunos navegadores móviles).
5. El archivo `.cci` se descarga cuando está listo. Si no se guardó automáticamente, selecciona el botón **Descargar otra vez** (o **Descargar**) que aparece junto al nombre del archivo.

Los datos del juego dentro del paquete se copian sin cambios. Si quieres reducir el propio `.cia` sin convertirlo en una imagen de cartucho, elige **.zcia** en **Salida**.

Mantén la página abierta hasta que terminen la conversión y la descarga. Para detener la conversión, pulsa el botón de cancelar (**×**) en la barra de progreso.

Cambiar el nombre de un `.cia` a `.cci` no lo convierte. Un `.cci` y un `.3ds` de cartucho tienen el mismo formato, así que puedes renombrar el resultado `.cci` a `.3ds` si tu emulador espera `.3ds`.

Si tu archivo es un `.zcia`, [descomprímelo primero](extract-z3ds-browser.md). Si está dentro de un `.zip` o `.7z`, extrae primero ese archivo comprimido y luego añade el `.cia` en sí.

## Probar con un paquete de práctica

Guarda [practice-package.cia](../../samples/practice-discs/practice-package.cia) y añádelo a Convertir. Este archivo de 17216 bytes es un archivo de prueba pequeño, no un juego real, así que un emulador no puede iniciarlo.

Convertir crea `practice-package.cci` de 18944 bytes. Su suma de verificación SHA-1 (huella digital) en [Sumas de verificación](https://rom-weaver.com/file-checksum) es `f3f6f2fef702ee2d9835ee8ecc563095bd4b670d`.

## Si la conversión falla

| Qué ves | Qué hacer |
| --- | --- |
| El archivo **está cifrado** | ROM Weaver no tiene claves de consola. Descifra primero el `.cia` con una herramienta que use las claves de tu propia consola 3DS y luego convierte la copia descifrada. |
| El archivo **es una actualización, contenido descargable o un título del sistema** | Solo los juegos, las demos y el homebrew pueden convertirse en imágenes de cartucho. Instala las actualizaciones, DLC o títulos del sistema en tu emulador o en tu consola. |
| El archivo **está cortado** | El archivo está incompleto. Compara su tamaño con el origen y vuelve a copiarlo o descargarlo. |

## Comprobar el resultado

Abre el `.cci` en tu emulador. Conserva el `.cia` original hasta comprobar el resultado.

Si Convertir avisa de que el contenido **no coincide con su SHA-256**, el `.cia` puede estar dañado. Algunas herramientas de descifrado dejan atrás el hash antiguo, así que un archivo que funciona también puede mostrar este aviso.

La nueva cabecera de cartucho no lleva firma de Nintendo (no está firmada), así que los emuladores pueden ejecutarla mientras que una consola real o un flashcart pueden rechazarla. Dos paquetes homebrew convertidos arrancan en Azahar 2127.1.1. Las consolas reales, los flashcarts y los juegos comerciales con datos de guardado no se han probado.

Para reducir el resultado, [comprímelo a ZCCI](convert-to-z3ds-browser.md). Para convertir desde una terminal, usa la [guía de archivos de la CLI](../../how-to/work-with-archives.md#convert-a-3ds-cia-to-cci) (en inglés). La [referencia de formatos](../../reference/formats.md#cia-to-cci) (en inglés) lista lo que contiene la nueva cabecera.
