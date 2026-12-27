# Parchear ROMs online: BPS, IPS, UPS y xdelta

Aplica un parche de traducción o un ROM hack en el navegador. Usa este [parcheador de ROMs online](https://rom-weaver.com/apply-rom-patches). Es gratis, no pide cuenta y no sube tus archivos.

<!-- START doctoc -->
## Table of contents

- [Parchear una ROM en cuatro pasos](#parchear-una-rom-en-cuatro-pasos)
- [Qué necesitas](#qu%C3%A9-necesitas)
- [Qué comprueba cada formato](#qu%C3%A9-comprueba-cada-formato)
- [Aplicar varios parches en orden](#aplicar-varios-parches-en-orden)
- [Elegir la salida](#elegir-la-salida)
- [Si la ROM no coincide](#si-la-rom-no-coincide)
- [Probar el resultado](#probar-el-resultado)

<!-- END doctoc -->

## Parchear una ROM en cuatro pasos

1. Abre [Apply](https://rom-weaver.com/apply-rom-patches).
2. Suelta la ROM original y el parche en **Entradas** o elige **Añadir archivos**.
3. Espera a que termine **Calculando sumas de verificación** y abre **Comprobaciones** en la tarjeta del parche.
4. Elige **Aplicar y descargar** y guarda la ROM parcheada.

Tu ROM original no cambia. Un archivo `.bps`, `.ips` o `.ups` es un parche, no un juego. El emulador solo abre la ROM creada al aplicarlo.

¿Aún no tienes archivos? Abre la [práctica guiada](https://rom-weaver.com/apply-rom-patches?guide=apply) y pulsa **Continuar** dos veces para cargar una ROM homebrew y dos parches.

## Qué necesitas

- **ROM original:** tu propia copia del juego, en la versión exacta que indica el autor del parche.
- **Parche:** el archivo `.bps`, `.ips`, `.ups`, `.xdelta`, `.ppf` o de otro [formato compatible](../../reference/formats.md#patch-formats).

Un ZIP, 7z o RAR con cualquiera de los dos funciona sin descomprimirlo antes.

Consulta en las notas del autor la región, la revisión y la suma de verificación. Mira también si la ROM debe tener cabecera. Compara la suma de verificación, no el nombre del archivo.

## Qué comprueba cada formato

| Formato | Comprobación de la ROM original |
| --- | --- |
| BPS y UPS | El parche guarda el CRC32 de la ROM correcta, y Aplicar lo compara por ti |
| xdelta y VCDIFF | Depende de cómo se creó el parche; compara también la suma publicada por el autor |
| IPS e IPS32 | Ninguna; compara la suma publicada por el autor con la [herramienta de sumas de verificación](https://rom-weaver.com/file-checksum) |

Con IPS, la aplicación puede terminar sin errores incluso con la ROM equivocada.

## Aplicar varios parches en orden

Los parches se aplican de arriba abajo. Arrastra el control numerado para cambiar el orden y sigue el que indican los autores. Desactiva un parche para dejarlo fuera.

Después de cambiar el orden, abre **Comprobaciones** otra vez. Un parche puede estar hecho para la ROM original o para el resultado del parche anterior.

## Elegir la salida

1. En **Aplicar**, escribe el nombre del archivo sin la extensión.
2. Mantén el formato de la propia ROM, salvo que necesites **.zip**, **.7z** o un formato de disco comprimido.
3. Elige **Aplicar y descargar**.

## Si la ROM no coincide

La tarjeta muestra **Este parche necesita otra ROM** y la aplicación queda bloqueada. Las causas más comunes son:

- una región o revisión distinta de la que usó el autor;
- una ROM que ya tiene otro parche;
- una cabecera de copiador que sobra o falta en una ROM de Super Nintendo;
- parches en el orden equivocado.

La tarjeta indica qué ROM **Necesita** y cuál **Añadiste**. Selecciona **Elegir otra ROM** para cambiarla. **Parchear de todos modos** omite la comprobación, pero no arregla la ROM. Si la tarjeta muestra **El archivo del parche está dañado**, descarga el parche de nuevo.

[Corregir errores de suma de verificación (en inglés)](../../how-to/fix-checksum-errors.md) trata cada causa en orden.

## Probar el resultado

Elige **Jugar** para probar la ROM parcheada en el navegador, o ábrela en tu emulador. Prueba las partes que cambia el parche: llegar a la pantalla de título no demuestra que todo funcione.

La [guía completa (en inglés)](../../how-to/apply-rom-patches.md) cubre trucos, parches de Dreamcast, audio MSU-1 y la creación de un parche combinado.
