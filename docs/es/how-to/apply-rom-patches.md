# Parchear ROMs online: BPS, IPS, UPS y xdelta

Aplica una traducción, un ROM hack u otro parche en el navegador. Usa este [parcheador de ROMs online](https://rom-weaver.com/apply-rom-patches). Es gratis, no pide cuenta y no sube tus archivos.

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

1. Abre [Aplicar](https://rom-weaver.com/apply-rom-patches).
2. Suelta la ROM original y el parche en **Entradas** o elige **Añadir archivos**.
3. Espera a que termine **Calculando sumas de verificación** y abre **Comprobaciones** en la tarjeta del parche.
4. Elige **Aplicar y descargar** y guarda la ROM parcheada.

Tu ROM original no cambia. Un archivo `.bps`, `.ips` o `.ups` es un parche, no un juego. El emulador solo abre la ROM creada al aplicarlo.

¿Aún no tienes archivos? Abre la [práctica guiada](https://rom-weaver.com/apply-rom-patches?guide=apply) y pulsa **Usar archivos de práctica** para cargar una ROM homebrew y dos parches.

## Qué necesitas

- **ROM original:** tu propia copia del juego, en la versión exacta que indica el autor del parche.
- **Parche:** el archivo `.bps`, `.ips`, `.ups`, `.xdelta`, `.ppf` o de otro [formato compatible](../../reference/formats.md#patch-formats) (en inglés).

Un ZIP, 7z o RAR con cualquiera de los dos funciona sin descomprimirlo antes.

Si el juego es de GameCube, Wii, PS2, 3DS, Game Boy Advance, Super Nintendo, Nintendo DS o PlayStation 1, consulta la guía de tu consola (en inglés): [GameCube y Wii](../../how-to/patch-gamecube-wii-games-browser.md), [PS2](../../how-to/patch-ps2-games-browser.md), [3DS](../../how-to/patch-3ds-roms-browser.md), [Game Boy Advance](../../how-to/patch-gba-roms-browser.md), [Super Nintendo](../../how-to/patch-snes-roms-browser.md), [Nintendo DS](../../how-to/patch-ds-roms-browser.md) o [PlayStation 1](../../how-to/patch-ps1-games-browser.md). Un volcado cifrado de 3DS y uno descifrado son archivos distintos. Un parche hecho para uno no sirve para el otro.

Consulta en las notas del autor la región, la revisión y la suma de verificación. Mira también si la ROM debe tener cabecera. Compara la suma de verificación, no el nombre del archivo.

## Qué comprueba cada formato

| Formato | Comprobación de la ROM original |
| --- | --- |
| BPS y UPS | El parche guarda el CRC32 de la ROM correcta, y Aplicar lo compara por ti |
| xdelta y VCDIFF | Depende de cómo se creó el parche; compara también la suma de verificación publicada por el autor |
| IPS e IPS32 | Ninguna; compara la suma de verificación publicada por el autor con [Sumas de verificación](https://rom-weaver.com/file-checksum) |
| PPF | Tamaño o bloque de muestra según la versión; consulta la [guía de PPF](../../how-to/apply-ppf-patch-browser.md) (en inglés) del parcheador de PPF en línea |

Con IPS, la aplicación puede terminar sin errores incluso con la ROM equivocada.

## Aplicar varios parches en orden

Los parches se aplican de arriba abajo. Arrastra el control numerado para cambiar el orden y sigue el que indican los autores. Desactiva un parche para dejarlo fuera.

Después de cambiar el orden, abre **Comprobaciones** otra vez. Un parche puede estar hecho para la ROM original o para el resultado del parche anterior. Elígelo en **Se aplica a** en cada parche, o deja **Automático** para que rom-weaver lo detecte.

## Elegir la salida

1. En **Aplicar**, escribe el nombre del archivo sin la extensión.
2. Mantén el formato de la propia ROM, salvo que necesites **.zip**, **.7z** o un formato de disco comprimido.
3. Elige **Aplicar y descargar**.

## Si la ROM no coincide

La tarjeta muestra **Este parche necesita otra ROM** y la aplicación queda bloqueada. Las causas más comunes son:

- una región o revisión distinta de la que usó el autor;
- una ROM que ya tiene otro parche;
- una cabecera de copiadora que sobra o falta en una ROM de Super Nintendo;
- parches en el orden equivocado.

La tarjeta indica qué ROM **Necesita** y cuál **Añadiste**. Selecciona **Elegir otra ROM** para cambiarla. **Parchear de todos modos** omite la comprobación, pero no arregla la ROM. Puede que el juego no arranque o que falle más adelante. El ajuste **Parchear solo las ROM cuya suma de verificación coincida**, en **Ajustes**, está activado de forma predeterminada. Si lo desactivas, rom-weaver parchea sin detenerse.

Si la tarjeta muestra **El archivo del parche está dañado**, descarga el parche de nuevo.

[Corregir errores de suma de verificación](fix-checksum-errors.md) trata cada causa en orden.

## Probar el resultado

Elige **Jugar** para probar la ROM parcheada en el navegador, o ábrela en tu emulador. Prueba las partes que cambia el parche: llegar a la pantalla de título no demuestra que todo funcione.

La [guía completa (en inglés)](../../how-to/apply-rom-patches.md) cubre trucos, parches de Dreamcast, audio MSU-1 y la creación de un parche combinado.
