# Aplicar un parche IPS a una ROM

Aplica un parche IPS a una ROM en la página [Aplicar](https://rom-weaver.com/apply-rom-patches). Como un parche IPS no sabe qué ROM espera, comprueba la ROM primero.

Los archivos se quedan en tu dispositivo.

<!-- START doctoc -->
## Table of contents

- [Qué necesitas](#qu%C3%A9-necesitas)
- [Aplicar el parche IPS](#aplicar-el-parche-ips)
- [Comprobar la ROM tú mismo](#comprobar-la-rom-t%C3%BA-mismo)
- [Cabeceras y parches IPS](#cabeceras-y-parches-ips)
- [IPS32 y ROM grandes](#ips32-y-rom-grandes)
- [Probar con archivos de práctica](#probar-con-archivos-de-pr%C3%A1ctica)
- [Probar la ROM parcheada](#probar-la-rom-parcheada)
- [Relacionado](#relacionado)

<!-- END doctoc -->

## Qué necesitas

- El parche `.ips` o `.ips32`. Solo contiene cambios, no el juego.
- Tu propia copia de la ROM que indica el autor del parche.
- Las notas del autor: región, revisión, si la ROM necesita una cabecera de copiadora adicional de 512 bytes y una suma de verificación (una huella digital del archivo) cuando la den.

Un ZIP o 7z que contenga cualquiera de los dos archivos funciona tal cual.

## Aplicar el parche IPS

1. Abre [Aplicar](https://rom-weaver.com/apply-rom-patches).
2. Suelta la ROM y el archivo `.ips` en **Entradas** o elige **Añadir archivos**.
3. Espera a que termine **Calculando sumas de verificación**.
4. [Comprueba la ROM tú mismo](#comprobar-la-rom-t%C3%BA-mismo). La línea **Info del archivo** de la tarjeta del parche muestra **Listo, sin comprobar** para cualquier ROM, porque el parche no tiene suma de verificación que comparar. En la vista **Simple** también muestra **IPS**.
5. Elige **Aplicar y descargar** y guarda la ROM parcheada.

La descarga se nombra según la ROM y el parche, como `game [hack].sfc`. Tu ROM original no cambia. [Elegir la salida y aplicar](apply-rom-patches.md) cubre el nombre, la salida ZIP o 7z y otras opciones.

## Comprobar la ROM tú mismo

Un parche IPS no guarda suma de verificación de la ROM, del resultado ni de sí mismo. Aplicar parchea una ROM equivocada sin avisar. Una descarga terminada no demuestra que la ROM fuera la correcta.

Cuando el autor da una CRC32, MD5 o SHA-1, deja que Aplicar la compare:

1. Abre **Info del archivo** en la tarjeta del parche.
2. Junto a **Entrada: ROM original (automático)** (o **Entrada: Detección automática**), abre **Añadir** y elige el tipo de suma de verificación.
3. Pega el valor del autor y pulsa Enter.

La ROM correcta muestra **Coincide con la ROM**. Una ROM equivocada muestra **Este parche necesita otra ROM** y bloquea **Aplicar y descargar**. [Corregir errores de suma de verificación de una ROM](fix-checksum-errors.md) lista las causas; una ROM nueva soltada en **Entradas** sustituye a la equivocada.

Cuando el autor no da una suma de verificación, iguala la región y la revisión según sus notas. Después [prueba el resultado](#probar-la-rom-parcheada) antes de confiar en él.

## Cabeceras y parches IPS

Algunos volcados de cartucho empiezan con una cabecera de copiadora (512 bytes adicionales añadidos por antiguos dispositivos de copia). Desplaza todas las posiciones en las que escribe un parche IPS.

rom-weaver lee el parche en busca de indicios sobre qué forma espera. Un indicio no es una prueba. Mantén la elección automática en **Cabecera de la ROM** salvo que el autor diga lo contrario; [Diferencias de cabecera de cartucho](fix-checksum-errors.md#diferencias-de-cabecera-de-cartucho) cubre los controles.

## IPS32 y ROM grandes

Un parche IPS no puede empezar un cambio en 16 MiB ni más allá. Los parches para archivos más grandes usan IPS32, con la extensión `.ips32`. Los pasos anteriores sirven para ambos.

## Probar con archivos de práctica

1. Guarda [hello-world.nes](https://rom-weaver.com/hello-world.nes), una ROM homebrew pequeña, y [hello-to-rom.ips](../../samples/practice-patches/hello-to-rom.ips), un parche de 18 bytes.
2. Añade ambos a [Aplicar](https://rom-weaver.com/apply-rom-patches).
3. Abre **Info del archivo** en la tarjeta del parche. Junto a **Entrada: ROM original (automático)** (o **Entrada: Detección automática**), abre **Añadir**, elige **CRC32** y pega `3e30b9b3`. El parche IPS no puede comprobarla por ti, así que esto permite que Aplicar la verifique.
4. Elige **Aplicar y descargar**.

El mensaje del juego cambia de `HELLO WORLD` a `ROM WORLD`. La ROM parcheada sigue ocupando 24592 bytes. Para comprobarlo en [Sumas de verificación](https://rom-weaver.com/file-checksum), pega `888a122bc19f2146fb459420f99166b3649a7029` en **Comparar con una suma de verificación esperada**.

## Probar la ROM parcheada

Cuando Aplicar termine, elige **Jugar** para probar el resultado en el navegador. [Probar un resultado de Aplicar](test-roms-in-browser.md) explica qué demuestra esa prueba y qué no.

## Relacionado

- [Aplicar varios parches en orden](apply-rom-patches.md): hacks que incluyen varios parches.
- [Convertir IPS a BPS](../../how-to/convert-patch-format-browser.md) (en inglés): añade sumas de verificación a un parche que publicas.
- [Crear un parche de ROM](../../how-to/create-rom-patches.md) (en inglés): publica tu propio IPS.
- [IPS y otros formatos comparados](../../explanation/patch-formats.md#ips-and-ips32) (en inglés): por qué IPS no tiene comprobaciones.
- [Aplicar parches con la CLI](../../how-to/cli-apply.md) (en inglés): el mismo trabajo desde una terminal.
- Otros formatos: [BPS](apply-bps-patch-browser.md), [UPS](../../how-to/apply-ups-patch-browser.md) (en inglés) y [xdelta](apply-xdelta-patch-browser.md). Para el resto, consulta [cómo parchear una ROM](apply-rom-patches.md).
