# Aplicar un parche xdelta a ROM o disco online

Aplica un parche xdelta a una ROM o un disco con la página [Aplicar](https://rom-weaver.com/apply-rom-patches) de rom-weaver. No necesitas instalar xdelta. Los archivos se quedan en tu dispositivo.

<!-- START doctoc -->
## Table of contents

- [Qué necesitas](#qu%C3%A9-necesitas)
- [Aplicar el parche xdelta](#aplicar-el-parche-xdelta)
- [Comprobar el archivo de origen](#comprobar-el-archivo-de-origen)
- [Probar con archivos de práctica](#probar-con-archivos-de-pr%C3%A1ctica)
- [Parchear una imagen de disco](#parchear-una-imagen-de-disco)
- [Relacionado](#relacionado)

<!-- END doctoc -->

## Qué necesitas

- El parche: un archivo `.xdelta`, `.delta`, `.dat` o `.vcdiff`. Solo contiene cambios, no el juego.
- Tu propia copia de la ROM, imagen de disco o pista exacta que indica el autor del parche.
- Las notas del autor: región, revisión, disposición de la imagen y una suma de verificación cuando la den.

## Aplicar el parche xdelta

1. Abre [Aplicar](https://rom-weaver.com/apply-rom-patches).
2. Suelta la ROM o la imagen de disco y el parche en **Entradas** o elige **Añadir archivos**.
3. Espera a que termine **Calculando sumas de verificación**. Si te pregunta, elige la entrada que indica el autor.
4. [Comprueba el archivo de origen](#comprobar-el-archivo-de-origen). La línea **Comprobaciones** de la tarjeta del parche muestra un círculo de comprobación o **Listo, sin comprobar**. En la vista **Simple** también muestra **XDELTA** o **VCDIFF**.
5. Elige **Aplicar y descargar** y guarda el resultado.

La descarga se nombra según el archivo de origen y el parche, como `game [hack].bin`. Tu archivo original no cambia.

## Comprobar el archivo de origen

Un parche xdelta no tiene una suma de verificación fija del archivo que espera, salvo que el autor use la opción armor de xdelta3. Lo que detecta depende de cómo lo creó el autor.

- Un parche creado con la opción armor guarda un digest BLAKE3 del origen. Un origen equivocado falla con el mensaje `source file BLAKE3 mismatch` y bloquea **Aplicar y descargar**.
- Un parche con sumas de ventana detecta un origen equivocado. La tarjeta muestra **Este parche necesita otra ROM** con el mensaje `target window checksum mismatch` y bloquea **Aplicar y descargar**.
- Un parche sin ninguno de los dos se aplica a un origen equivocado sin avisar.

En parches sin armor, **Listo, sin comprobar** significa que el parche solo se aplica, así que compara la suma de verificación del autor tú mismo. Añádela como comprobación de entrada en la tarjeta del parche, como en [Comprobar la ROM tú mismo](apply-ips-patch-browser.md#comprobar-la-rom-t%C3%BA-mismo). Un archivo equivocado fallará entonces la comprobación.

Tras una comprobación fallida, [Corregir errores de suma de verificación de una ROM](fix-checksum-errors.md) lista las causas. Un archivo nuevo soltado en **Entradas** sustituye al equivocado.

## Probar con archivos de práctica

1. Guarda [hello-world.nes](https://rom-weaver.com/hello-world.nes), una ROM homebrew pequeña, y [hello-to-rom.xdelta](../../samples/practice-patches/hello-to-rom.xdelta), un parche de 88 bytes.
2. Añade ambos a [Aplicar](https://rom-weaver.com/apply-rom-patches).
3. Compara la CRC32 de la tarjeta de la ROM con `3e30b9b3`.
4. Elige **Aplicar y descargar**.

El mensaje del juego cambia de `HELLO WORLD` a `ROM WORLD`. La ROM parcheada sigue ocupando 24592 bytes. Su SHA-1 en [Sumas de verificación](https://rom-weaver.com/file-checksum) es `888a122bc19f2146fb459420f99166b3649a7029`.

## Parchear una imagen de disco

Para archivos y formatos de salida de una consola, consulta cómo parchear [GameCube o Wii](../../how-to/patch-gamecube-wii-games-browser.md) o [PS2](../../how-to/patch-ps2-games-browser.md) (en inglés). Para una imagen de cartucho 3DS, consulta [Aplicar un parche a una ROM de 3DS](../../how-to/patch-3ds-roms-browser.md) (en inglés).

Un parche de disco encaja con una disposición exacta de la imagen. Añade los archivos que indica el autor:

- un `.iso` por sí solo;
- un disco BIN/CUE con su `.cue` y todas sus pistas `.bin`;
- una CHD, RVZ, ZIP o 7z tal cual, porque Aplicar la desempaqueta primero.

Una extensión `.bin` o `.iso` no demuestra la disposición, así que compara la suma del autor con la imagen o la pista, no con el archivo comprimido que la rodea.

La salida de una imagen de disco empieza en un formato comprimido, como **.chd**. [Elegir la salida y aplicar](apply-rom-patches.md) explica cómo conservar archivos sin procesar. Los discos grandes necesitan memoria y almacenamiento libres; [los límites del navegador](../../explanation/local-first.md#what-this-costs-you) (en inglés) da los detalles.

## Relacionado

- [Parchear un disco CHD comprimido](../../tutorials/patch-compressed-disc.md) (en inglés): practica con un disco proporcionado.
- [Aplicar varios parches en orden](apply-rom-patches.md): lanzamientos que incluyen varios parches.
- [Crear un parche de ROM](../../how-to/create-rom-patches.md) (en inglés): publica tu propio xdelta.
- [xdelta y otros formatos comparados](../../explanation/patch-formats.md#xdelta-and-vcdiff) (en inglés): qué guarda xdelta.
- [Aplicar parches con la CLI](../../how-to/cli-apply.md) (en inglés): el mismo trabajo desde una terminal.
- Otros formatos: [BPS](apply-bps-patch-browser.md), [IPS](apply-ips-patch-browser.md) y [UPS](../../how-to/apply-ups-patch-browser.md) (en inglés). Para el resto, consulta [cómo parchear una ROM](apply-rom-patches.md).
