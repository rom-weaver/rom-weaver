# Parchear ROMs: BPS, IPS, UPS, xdelta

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

1. Abre [Aplicar](https://rom-weaver.com/apply-rom-patches) y suelta ambos archivos en **Entradas**, o elige **Añadir archivos**. También funciona una carpeta, un ZIP, 7z o RAR. Si te pregunta, elige el archivo que indicó el autor.
2. Espera a **Propiedades** en la tarjeta del parche:
   - **Una marca de verificación:** selecciona la marca para ver qué coincidió. Si dice «La entrada coincide con lo que produce este parche», el parche lo deshará. Para parchear el juego, empieza con la ROM limpia.
   - **Listo, sin comprobar:** este parche no puede saberlo. [Compara la suma de verificación del autor](../../how-to/checksum-roms-browser.md) (en inglés) tú mismo.
   - **Este parche necesita otra ROM:** [corrige la discrepancia](fix-checksum-errors.md) primero.
3. Elige **Aplicar y descargar**. Obtienes un archivo nuevo y la original queda tal como estaba.
4. Si **Jugar** está disponible, selecciónalo para [probar el resultado](test-roms-in-browser.md#probar-un-resultado-de-aplicar).

Conserva tu copia limpia; la necesitarás para la siguiente versión del parche. Un archivo `.bps`, `.ips` o `.ups` es un parche, no un juego: el emulador solo abre la ROM creada al aplicarlo.

¿Aún no tienes archivos? Abre la [práctica guiada](https://rom-weaver.com/apply-rom-patches?guide=apply) y pulsa **Usar archivos de práctica** para cargar una ROM homebrew y dos parches.

## Qué necesitas

- **ROM original:** tu propia copia de la versión exacta que indica el autor del parche, con la misma región y revisión.
- **Parche:** el archivo `.bps`, `.ips`, `.ups`, `.xdelta`, `.ppf` o de otro [formato compatible](../../reference/formats.md#patch-formats) (en inglés).

Un ZIP, 7z o RAR con cualquiera de los dos funciona sin descomprimirlo antes.

Si el juego es de GameCube, Wii, PS2, 3DS, Game Boy Advance, Super Nintendo, NES, Nintendo DS o PlayStation 1, consulta la guía de tu consola (en inglés): [GameCube y Wii](../../how-to/patch-gamecube-wii-games-browser.md), [PS2](../../how-to/patch-ps2-games-browser.md), [3DS](../../how-to/patch-3ds-roms-browser.md), [Game Boy Advance](../../how-to/patch-gba-roms-browser.md), [Super Nintendo](../../how-to/patch-snes-roms-browser.md), [NES](../../how-to/patch-nes-roms-browser.md), [Nintendo DS](../../how-to/patch-ds-roms-browser.md) o [PlayStation 1](../../how-to/patch-ps1-games-browser.md). Un volcado cifrado de 3DS y uno descifrado son archivos distintos. Un parche hecho para uno no sirve para el otro.

Lee las notas del autor antes de empezar. Busca una suma de verificación (la huella digital de un archivo), si la ROM necesita cabecera (512 bytes extra en algunos volcados de cartucho) y el orden si hay varios parches. Iguala la suma de verificación, no el nombre del archivo.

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

Después de cambiar el orden, las entradas o los interruptores, vuelve a revisar **Propiedades**. Las comprobaciones de entrada muestran lo que espera un parche antes de aplicarse; las comprobaciones de salida integradas muestran lo que produce un parche por sí solo, no necesariamente el resultado final tras aplicar varios parches juntos. Elige en **Se aplica a** si cada parche cambia la **ROM original** o el **Resultado del parche anterior**, o deja **Automático** para que ROM Weaver detecte qué archivo espera cada parche (por ejemplo, **ROM original (automático)**).

## Elegir la salida

1. En **Aplicar**, escribe el nombre del archivo sin la extensión; el formato la añade.
2. Mantén el formato de la propia ROM, salvo que necesites **.zip**, **.7z**, un formato de disco comprimido (como **.chd**) o los archivos sin comprimir (**.bin/.cue**, **.gdi**, **.iso** o **Ninguna** para un CHD de CD sin identificar; los discos de varios archivos se descargan juntos en un ZIP sin comprimir).
3. Abre **Opciones** para los ajustes de compresión, **Cabecera de salida**, **Dividir BIN por pista** o qué ocurre después de parchear (como **Abrir el emulador después de aplicar**).
4. Elige **Aplicar y descargar**.

## Si la ROM no coincide

La tarjeta muestra **Este parche necesita otra ROM** y la aplicación queda bloqueada. Las causas más comunes son:

- una región o revisión distinta de la que usó el autor;
- una ROM que ya tiene otro parche;
- una cabecera de copiadora que sobra o falta en una ROM de cartucho (usa **Cabecera de la ROM** en la tarjeta del parche);
- parches en el orden equivocado.

La tarjeta indica qué ROM **Necesita** y cuál **Añadiste**. Selecciona **Elegir otra ROM** para cambiarla. **Parchear de todos modos** omite la comprobación, pero no arregla la ROM. Puede que el juego no arranque o que falle más adelante. El ajuste **Parchear solo las ROM cuya suma de verificación coincida**, en **Ajustes**, está activado de forma predeterminada; activar **Parchear siempre de todos modos, con cualquier parche. Puedes cambiarlo en Ajustes.** en ese diálogo lo desactiva.

Si la tarjeta muestra **El archivo del parche está dañado**, descarga el parche de nuevo, abre el menú **Acciones del parche** en la tarjeta y elige **Reemplazar parche**.

[Corregir errores de suma de verificación](fix-checksum-errors.md) trata cada causa en orden.

## Probar el resultado

Elige **Jugar** para probar la ROM parcheada en el navegador, o ábrela en tu emulador. Prueba las partes que cambia el parche: llegar a la pantalla de título no demuestra que todo funcione.

La [guía completa (en inglés)](../../how-to/apply-rom-patches.md) cubre trucos, parches de Dreamcast, audio MSU-1, weaves y la creación de un parche combinado.
