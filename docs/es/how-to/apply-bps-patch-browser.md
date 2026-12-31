# Aplicar un parche BPS a una ROM

Aplica un parche BPS a una ROM en la página [Aplicar](https://rom-weaver.com/apply-rom-patches). Comprueba que tu ROM sea la que espera el parche. Los archivos se quedan en tu dispositivo.

<!-- START doctoc -->
## Table of contents

- [Qué necesitas](#qu%C3%A9-necesitas)
- [Aplicar el parche BPS](#aplicar-el-parche-bps)
- [Qué comprueba un parche BPS](#qu%C3%A9-comprueba-un-parche-bps)
- [Si fallan las comprobaciones](#si-fallan-las-comprobaciones)
- [Probar con archivos de práctica](#probar-con-archivos-de-pr%C3%A1ctica)
- [Probar la ROM parcheada](#probar-la-rom-parcheada)
- [Relacionado](#relacionado)

<!-- END doctoc -->

## Qué necesitas

- El parche `.bps`. Solo contiene cambios, no el juego.
- Tu propia copia de la ROM que indica el autor del parche, con la misma región y revisión.

Un ZIP o 7z que contenga cualquiera de los dos archivos funciona tal cual.

## Aplicar el parche BPS

1. Abre [Aplicar](https://rom-weaver.com/apply-rom-patches).
2. Suelta la ROM y el archivo `.bps` en **Entradas** o elige **Añadir archivos**.
3. Espera a que termine **Calculando sumas de verificación**.
4. Lee la línea **Info del archivo** de la tarjeta del parche. Debe mostrar una marca de verificación. En la vista **Simple** también muestra **BPS**.
5. Elige **Aplicar y descargar** y guarda la ROM parcheada.

La descarga se nombra según la ROM y el parche, como `game [hack].sfc`. Tu ROM original no cambia. [Elegir la salida y aplicar](apply-rom-patches.md) cubre el nombre, la salida ZIP o 7z y otras opciones.

## Qué comprueba un parche BPS

Un parche BPS guarda tres sumas de verificación CRC32 (huellas digitales cortas de los archivos), y Aplicar compara cada una por ti.

| Suma guardada | Qué demuestra una coincidencia |
| --- | --- |
| Archivo de parche | El archivo `.bps` está completo y no está dañado |
| ROM de origen, con su tamaño | Tu ROM es la que el autor parcheó |
| ROM parcheada, con su tamaño | El resultado es el que creó el autor |

Abre **Info del archivo** en la tarjeta del parche para ver los valores. **Entrada** enumera los valores de la ROM de origen y **Resultado del parche** los de la ROM parcheada. La marca de verificación significa que tu ROM coincide con los valores de entrada.

Aplicar compara al final la ROM parcheada y se detiene con un error si difiere.

## Si fallan las comprobaciones

Con la ROM equivocada, la tarjeta del parche dice **Este parche necesita otra ROM**. Nombra la ROM que necesita el parche y la que añadiste. **Aplicar y descargar** sigue bloqueado. Para comparar los valores tú mismo, abre **Info del archivo** en la tarjeta de la ROM: **Calculado** es tu ROM y **Esperado** es lo que pide el parche.

Las causas habituales son la región o revisión equivocadas, o una copia que ya tiene otro parche. Toca **Elegir otra ROM** y escoge la correcta; sustituye a la incorrecta. [Corregir errores de suma de verificación de una ROM](fix-checksum-errors.md) aborda cada causa en orden.

**Parchear de todos modos** omite la comprobación. No repara la ROM, así que es posible que el resultado no funcione. Activa **Parchear siempre de todos modos, con cualquier parche. Puedes cambiarlo en Ajustes.** antes de confirmar para omitirla en todos los parches. Para volver a comprobar, activa **Parchear solo las ROM cuya suma de verificación coincida** en **Ajustes**.

Si la tarjeta muestra **El archivo del parche está dañado**, descarga el parche de nuevo. Después abre el menú **Acciones del parche** en la tarjeta y elige **Reemplazar parche**. Aplicar no puede comprobar la ROM con un parche dañado.

## Probar con archivos de práctica

1. Guarda [hello-world.nes](https://rom-weaver.com/hello-world.nes), una ROM homebrew pequeña, y [hello-to-rom.bps](../../samples/practice-patches/hello-to-rom.bps), un parche de 34 bytes.
2. Añade ambos a [Aplicar](https://rom-weaver.com/apply-rom-patches).
3. Lee la línea **Info del archivo**. Muestra una marca de verificación: el parche espera CRC32 `3e30b9b3` y la ROM lo tiene.
4. Elige **Aplicar y descargar**.

El mensaje del juego cambia de `HELLO WORLD` a `ROM WORLD`. La ROM parcheada sigue ocupando 24592 bytes. Para comprobarlo en [Sumas de verificación](https://rom-weaver.com/file-checksum), pega `888a122bc19f2146fb459420f99166b3649a7029` en **Comparar con una suma de verificación esperada**.

## Probar la ROM parcheada

Cuando Aplicar termine, elige **Jugar** para probar el resultado en el navegador. [Probar un resultado de Aplicar](test-roms-in-browser.md) explica qué demuestra esa prueba y qué no.

## Relacionado

- [Aplicar varios parches en orden](apply-rom-patches.md): hacks que incluyen varios parches.
- [Convertir BPS a IPS](../../how-to/convert-patch-format-browser.md) (en inglés): cuando otra herramienta necesita otro formato.
- [Crear un parche de ROM](../../how-to/create-rom-patches.md) (en inglés): publica tu propio BPS.
- [BPS y otros formatos comparados](../../explanation/patch-formats.md#bps) (en inglés): por qué BPS incluye sumas de verificación.
- [Aplicar parches con la CLI](../../how-to/cli-apply.md) (en inglés): el mismo trabajo desde una terminal.
- Otros formatos: [IPS](apply-ips-patch-browser.md), [UPS](../../how-to/apply-ups-patch-browser.md) (en inglés) y [xdelta](apply-xdelta-patch-browser.md). Para el resto, consulta [cómo parchear una ROM](apply-rom-patches.md).
