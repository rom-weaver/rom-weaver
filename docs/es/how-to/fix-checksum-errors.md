# Corregir errores de suma de verificación

Una suma de verificación distinta significa que tu ROM no es el archivo esperado: suele ser otra región, revisión o cabecera, o una copia ya parcheada.

<!-- START doctoc -->
## Table of contents

- [¿Qué significa el aviso?](#qu%C3%A9-significa-el-aviso)
- [Encontrar la ROM que espera el parche](#encontrar-la-rom-que-espera-el-parche)
- [¿Qué mensajes son estrictos?](#qu%C3%A9-mensajes-son-estrictos)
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

Los bytes comprobados difieren del archivo esperado. Compara el mismo algoritmo en [Sumas de verificación](https://rom-weaver.com/file-checksum). BPS y UPS llevan comprobaciones; para IPS, usa las notas del autor. [Sumas de verificación frente a nombres de archivo](../../explanation/how-patching-works.md#what-a-checksum-proves-and-what-a-filename-does-not) (en inglés) explica la evidencia.

## Encontrar la ROM que espera el parche

Un parche BPS o UPS registra la CRC32 de la ROM con la que se creó. Busca ese valor para saber qué versión necesitas.

1. Abre [Aplicar](https://rom-weaver.com/apply-rom-patches) y añade tu ROM y el parche.
2. Abre **Comprobaciones** en la tarjeta de la ROM, o **Entrada** bajo **Comprobaciones** en la tarjeta del parche. Compara la CRC32 **Esperado** con la CRC32 **Calculado** de tu ROM.
3. Abre una página nueva de [Identificar](https://rom-weaver.com/identify-rom).
4. Pega la CRC32 esperada en **Identificar por suma de verificación o nombre del juego** y selecciona la versión.
5. Vuelve a [Aplicar](https://rom-weaver.com/apply-rom-patches), toca **Elegir otra ROM** en la tarjeta del parche y elige tu propia copia de esa versión. Sustituye a la ROM equivocada.

Por ejemplo, Identificar nombra la CRC32 `DD88761C` como `Pokemon - Fire Red Version (U) (V1.0) [!]` y `84EE4776` como `Pokemon - Fire Red Version (U) (V1.1) [!]`. Un parche hecho desde una versión falla en la otra.

Para IPS, xdelta y otros formatos, toma la suma de verificación esperada de las notas del autor. [Buscar sumas de verificación de ROM](../../how-to/search-rom-checksums-browser.md) (en inglés) cubre la búsqueda por CRC32, MD5 o SHA-1.

## ¿Qué mensajes son estrictos?

Abre **Comprobaciones** en las tarjetas. Un nombre de archivo distinto es un aviso si el tamaño y las sumas de verificación coinciden. Una diferencia de tamaño o de suma de verificación requiere investigación.

Aplicar se detiene ante una diferencia mientras **Parchear solo las ROM cuya suma de verificación coincida** esté activado en **Ajustes**, que es lo predeterminado. Para parchear una vez de todos modos, selecciona **Parchear de todos modos** en la tarjeta y confirma. **Parchear siempre de todos modos, con cualquier parche** en esa confirmación desactiva el ajuste.

## Comprobar estas causas en orden

1. Confirma la región, revisión, estado de cabecera, algoritmo de suma de verificación, disposición del disco y orden de parches del autor. Pide los detalles que falten.
2. Selecciona una ROM original limpia. Usa [Identificar](https://rom-weaver.com/identify-rom) para un origen desconocido.
3. Compara las sumas de verificación de la ROM o pista extraída, no los hashes del contenedor ZIP, RVZ o CHD.
4. Revisa la causa correspondiente abajo; cambia una sola cosa a la vez.

## Región o revisión equivocadas

Usa la versión documentada. Nombres de archivo o pantallas de título parecidas no pueden demostrar bytes idénticos entre regiones o revisiones.

## Archivo equivocado dentro de un archivo comprimido

Cambia a **Detallada** y abre **Archivos** en la tarjeta de la ROM. Elige la ROM o pista esperada, no simplemente el BIN más grande. Mantén juntas las hojas CUE o GDI y las pistas asociadas. Quita y vuelve a añadir el archivo comprimido para corregir una selección.

## Diferencias de cabecera de cartucho

Una cabecera de copiadora, a menudo de 512 bytes, cambia los desplazamientos y las sumas de verificación. Mantén el manejo automático salvo que se indique lo contrario. Revisa el control de cabecera de la tarjeta del parche y **Cabecera de salida** en **Aplicar** → **Opciones** para la descarga. rom-weaver prueba formas con cabecera y sin ella cuando la evidencia del parche lo permite. El manejo de la entrada y la cabecera de la salida descargada son decisiones distintas.

## Orden de bytes de Nintendo 64

`.z64`, `.v64` y `.n64` suelen usar órdenes de bytes distintos. El manejo automático prueba el orden demostrado por la suma de verificación y restaura el orden de entrada al guardar. Las extensiones por sí solas no son una prueba.

## Orden de parches equivocado

Si el primer parche pasa pero el siguiente falla, revisa **Se aplica a** y **Comprobaciones** en cada parche. Un parche dependiente debe seguir al resultado que espera; **ROM original** lee el origen limpio. Restaura el orden y los interruptores obligatorios del autor. Usa solo combinaciones opcionales probadas.

## Archivos ya modificados

Vuelve a la copia limpia salvo que la versión pida expresamente una entrada incremental. Los archivos parcheados, entrenados, recortados o editados pueden seguir arrancando aunque tengan bytes incorrectos. Si hace falta, repite tu proceso legal de volcado.

Cuando las comprobaciones coincidan, vuelve a [Aplicar](https://rom-weaver.com/apply-rom-patches). Consulta [por qué forzar una diferencia es arriesgado](../../explanation/how-patching-works.md#why-forcing-past-a-mismatch-is-risky) o [validación con la CLI](../../how-to/cli-apply.md#check-patches-without-writing-anything) (en inglés) para más diagnósticos.
