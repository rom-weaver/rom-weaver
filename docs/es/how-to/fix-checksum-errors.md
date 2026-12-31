# Corregir suma de verificación de ROM

Tu ROM no coincide con la versión que espera el parche. Corrige **Este parche necesita otra ROM** y errores de `checksum mismatch`.

Por ejemplo, puedes tener la v1.0 en lugar de la v1.1 (como en Pokémon Rojo Fuego) o un archivo con una cabecera de copiadora adicional (512 bytes añadidos por antiguos volcadores de cartuchos). Esta guía ayuda a corregir `Source ROM checksum mismatch` (RomPatcher.js), `target window checksum mismatch` (xdelta) o **Este parche necesita otra ROM** en rom-weaver.

Encuentra la causa y elige la ROM correcta. **Parchear de todos modos** omite la comprobación; no repara la ROM.

<!-- START doctoc -->
## Table of contents

- [¿Qué significa el aviso?](#qu%C3%A9-significa-el-aviso)
- [Encontrar la ROM que espera el parche](#encontrar-la-rom-que-espera-el-parche)
- [¿Qué advertencias puedes ignorar?](#qu%C3%A9-advertencias-puedes-ignorar)
- [Comprobar estas causas en orden](#comprobar-estas-causas-en-orden)
- [Región o revisión equivocadas](#regi%C3%B3n-o-revisi%C3%B3n-equivocadas)
- [Archivo equivocado dentro de un archivo comprimido](#archivo-equivocado-dentro-de-un-archivo-comprimido)
- [Diferencias de cabecera de cartucho](#diferencias-de-cabecera-de-cartucho)
- [Orden de bytes de Nintendo 64](#orden-de-bytes-de-nintendo-64)
- [Orden de parches equivocado](#orden-de-parches-equivocado)
- [Archivos ya modificados](#archivos-ya-modificados)

<!-- END doctoc -->

## ¿Qué significa el aviso?

Aplicar lo muestra como **Este parche necesita otra ROM** y nombra la ROM necesaria cuando su base de datos la incluye. Otros parcheadores usan otras palabras: RomPatcher.js muestra `Source ROM checksum mismatch` y xdelta3 muestra `target window checksum mismatch`. Todos suelen indicar el archivo inicial equivocado.

El contenido de tu ROM no coincide con lo que espera el parche. Asegúrate de comparar el mismo tipo de suma de verificación (como CRC32, MD5 o SHA-1) en [Sumas de verificación](https://rom-weaver.com/file-checksum). Los parches BPS y UPS llevan comprobaciones integradas; para IPS, usa las notas del autor. [Sumas de verificación frente a nombres de archivo](../../explanation/how-patching-works.md#what-a-checksum-proves-and-what-a-filename-does-not) (en inglés) explica por qué.

## Encontrar la ROM que espera el parche

Un parche BPS o UPS registra la CRC32 de la ROM con la que se creó. Busca ese valor para saber qué versión necesitas.

1. Abre [Aplicar](https://rom-weaver.com/apply-rom-patches) y añade tu ROM y el parche.
2. Abre **Info del archivo** en la tarjeta de la ROM, o **Entrada** bajo **Info del archivo** en la tarjeta del parche. Compara la CRC32 **Esperado** con la CRC32 **Calculado** de tu ROM.
3. Abre una página nueva de [Identificar](https://rom-weaver.com/identify-rom).
4. Pega la CRC32 esperada en **Identificar por suma de verificación o nombre del juego** y selecciona la versión.
5. Vuelve a [Aplicar](https://rom-weaver.com/apply-rom-patches), toca **Elegir otra ROM** en la tarjeta del parche y elige tu propia copia de esa versión. Sustituye a la ROM equivocada.

Por ejemplo, Identificar nombra la CRC32 `DD88761C` como `Pokemon - Fire Red Version (U) (V1.0) [!]` y `84EE4776` como `Pokemon - Fire Red Version (U) (V1.1) [!]`. Un parche hecho desde una versión falla en la otra.

Para IPS, xdelta y otros formatos, toma la suma de verificación esperada de las notas del autor. [Buscar sumas de verificación de ROM](../../how-to/search-rom-checksums-browser.md) (en inglés) cubre la búsqueda por CRC32, MD5 o SHA-1.

<a id="qué-mensajes-son-estrictos"></a>

## ¿Qué advertencias puedes ignorar?

Abre **Info del archivo** en las tarjetas de la ROM y del parche. Puedes ignorar una diferencia en el nombre del archivo si el tamaño y las sumas de verificación coinciden. Una diferencia de tamaño o de suma de verificación significa que el archivo en sí es distinto.

Aplicar se detiene ante una diferencia mientras **Parchear solo las ROM cuya suma de verificación coincida** esté activado en **Ajustes** (viene activado por defecto). Para parchear una vez de todos modos, selecciona **Parchear de todos modos** en la tarjeta y confirma. Activa **Parchear siempre de todos modos, con cualquier parche. Puedes cambiarlo en Ajustes.** en ese diálogo para desactivar el ajuste.

## Comprobar estas causas en orden

1. Confirma las notas del autor: región, revisión, si hace falta una cabecera de copiadora, tipo de suma de verificación (CRC32, MD5 o SHA-1), formato del disco y orden de los parches.
2. Empieza con una copia limpia y sin modificar del juego. Usa [Identificar](https://rom-weaver.com/identify-rom) si no estás seguro de qué versión tienes.
3. Compara la suma de verificación de la ROM o la pista del disco dentro de un `.zip`, `.rvz` o `.chd`, no el archivo comprimido en sí.
4. Revisa cada causa abajo en orden, cambiando una sola cosa cada vez.

## Región o revisión equivocadas

Usa la versión documentada. Nombres de archivo o pantallas de título parecidas no pueden demostrar bytes idénticos entre regiones o revisiones.

## Archivo equivocado dentro de un archivo comprimido

Cambia a **Detallada** y abre **Archivos** en la tarjeta de la ROM para ver qué archivo se eligió dentro del archivo comprimido. Para elegir otra ROM o pista (no simplemente el `.bin` más grande), quita el archivo comprimido, vuelve a añadirlo y selecciona la entrada correcta cuando te lo pida. Mantén juntas las hojas `.cue` o `.gdi` con todos sus archivos de pista.

## Diferencias de cabecera de cartucho

Una cabecera de copiadora (512 bytes adicionales añadidos al principio por antiguos dispositivos de copia de cartuchos) desplaza todas las posiciones de bytes y cambia la suma de verificación. Mantén la elección automática en **Cabecera de la ROM** en la tarjeta del parche salvo que el autor diga lo contrario. Usa **Cabecera de salida** en **Aplicar** → **Opciones** para controlar si la ROM descargada conserva o elimina esa cabecera. El manejo de la entrada y la cabecera de salida son decisiones distintas.

## Orden de bytes de Nintendo 64

Los archivos `.z64`, `.v64` y `.n64` suelen usar órdenes de bytes distintos (formas en que los volcadores de N64 organizan los mismos datos del juego). El manejo automático prueba el orden de bytes que coincide con la suma de verificación y restaura el orden de tu entrada al guardar. La extensión del archivo por sí sola no demuestra su orden de bytes.

## Orden de parches equivocado

Si el primer parche pasa pero el siguiente falla, revisa **Se aplica a** y **Info del archivo** en cada parche. Un parche dependiente debe seguir al resultado que espera; **ROM original** lee el origen limpio. Restaura el orden y los interruptores obligatorios del autor. Usa solo combinaciones opcionales probadas.

## Archivos ya modificados

Vuelve a una copia sin modificar del juego salvo que el autor indique parchear sobre un parche anterior. Los archivos ya parcheados, modificados con trainers, recortados (sin el relleno vacío) o editados pueden seguir arrancando aunque sus bytes sean distintos. Si hace falta, vuelve a volcar tu copia del juego.

Cuando las comprobaciones coincidan, vuelve a [Aplicar](https://rom-weaver.com/apply-rom-patches). Consulta [por qué forzar una diferencia es arriesgado](../../explanation/how-patching-works.md#why-forcing-past-a-mismatch-is-risky) o [validación con la CLI](../../how-to/cli-apply.md#check-patches-without-writing-anything) (en inglés) para más diagnósticos.
