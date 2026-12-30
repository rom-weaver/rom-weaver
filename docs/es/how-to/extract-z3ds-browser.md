# Convertir Z3DS o ZCCI a CCI online

Descomprime archivos de Nintendo 3DS en tu navegador o [convierte un `.cia` descifrado a `.cci`](convert-cia-to-cci-browser.md). Los archivos se quedan en tu dispositivo.

Admite archivos `.z3ds`, `.zcci`, `.zcxi`, `.zcia` y `.z3dsx`, que vuelven a su formato original sin comprimir. Consejo: en juegos de cartucho, `.3ds` y `.cci` son el mismo formato, así que puedes renombrar uno al otro.

<!-- START doctoc -->
## Table of contents

- [Descomprimir el archivo de 3DS](#descomprimir-el-archivo-de-3ds)
- [Probar con un cartucho de práctica](#probar-con-un-cartucho-de-pr%C3%A1ctica)
- [Comprobar el nombre del archivo](#comprobar-el-nombre-del-archivo)
- [Si la conversión falla](#si-la-conversi%C3%B3n-falla)
- [Comprobar el resultado y el espacio](#comprobar-el-resultado-y-el-espacio)

<!-- END doctoc -->

## Descomprimir el archivo de 3DS

1. Abre [Extraer](https://rom-weaver.com/extract-files).
2. Añade un archivo `.z3ds`, `.zcci`, `.zcxi`, `.zcia` o `.z3dsx` en **Archivo comprimido**. También puedes usar **Elegir un archivo Z3DS** en esta página o soltarlo aquí para abrir Extraer con él.
3. Espera a que **Archivos** muestre el archivo descomprimido.
4. Mantén ese archivo marcado y elige **Descargar 1 archivo**.
5. Guarda la descarga antes de añadir otro archivo comprimido.

Mantén la página abierta hasta que terminen la extracción y la descarga. Para detener la extracción, selecciona el botón de cancelar (**×**) en la barra de progreso.

Si tu archivo comprimido está dentro de un `.zip` o `.7z`, puedes añadir ese archivo comprimido. Extraer también abre archivos comprimidos compatibles encontrados en su interior.

## Probar con un cartucho de práctica

Guarda [practice-cartridge.zcci](../../samples/practice-discs/practice-cartridge.zcci) y añádelo a Extraer. Este archivo de 484 bytes es una pequeña imagen de cartucho de prueba, no un juego real, así que un emulador no puede arrancarlo.

Extraer crea `practice-cartridge.cci` de 1048576 bytes. Su suma de verificación SHA-1 (huella digital) en [Sumas de verificación](https://rom-weaver.com/file-checksum) es `71a452b2343241da261b0efb08603f1a9b1e3c1c`.

## Comprobar el nombre del archivo

Usa el nombre de archivo que aparece en **Archivos**. Un `.zcia` produce `.cia`, `.zcci` produce `.cci`, `.zcxi` produce `.cxi` y `.z3dsx` produce `.3dsx`.

Un archivo `.z3ds` produce `.cci` cuando su contenido es una imagen de cartucho, en lugar de terminar siempre en `.3ds`. Un `.zcci` es una imagen de cartucho `.cci` comprimida, así que descomprimirlo devuelve el `.cci`.

Consulta la [referencia de nombres de Z3DS](../../reference/formats.md#z3ds-filename-variants) (en inglés) para ver la lista completa. Renombrar `.zcia` a `.z3ds` no convierte un paquete CIA en una imagen de cartucho; para hacerlo, [convierte la CIA a CCI](convert-cia-to-cci-browser.md).

<a id="si-el-emulador-no-abre-el-archivo"></a>

## Si la conversión falla

| Qué ves | Qué hacer |
| --- | --- |
| **no es un archivo comprimido ni una imagen de disco que Extraer pueda abrir** | El archivo no contiene datos Z3DS por dentro, diga lo que diga su nombre. Consigue de nuevo el archivo comprimido original. |
| La extracción se detiene con un error | El archivo está incompleto o dañado. Compara su tamaño o su suma de verificación con el origen y vuelve a copiarlo o descargarlo. |
| El emulador no abre el archivo extraído | Descomprimir solo quita la compresión Z3DS. Si el juego se volcó cifrado desde una 3DS sin descifrarlo antes, la mayoría de los emuladores seguirán sin ejecutarlo. |

## Comprobar el resultado y el espacio

Abre el archivo extraído en un emulador o herramienta compatible. Descomprimir solo quita la compresión Z3DS; no descifra una ROM cifrada ni cambia el formato del juego.

Si tienes la suma de verificación del archivo original sin comprimir, comprueba tu descarga en [Sumas de verificación](https://rom-weaver.com/file-checksum) y pega el valor esperado en **Comparar con una suma de verificación esperada**.

Asegúrate de que tu navegador y tu carpeta de descargas tengan suficiente espacio libre para el archivo sin comprimir. Conserva la copia comprimida hasta comprobar la descarga.

No necesitas descomprimir un archivo antes de parchearlo. [Parchea la ROM de 3DS](../../how-to/patch-3ds-roms-browser.md) (en inglés) tal como está.

Para invertir este proceso, [comprime una ROM de Nintendo 3DS a Z3DS](convert-to-z3ds-browser.md). Para otros contenedores, usa [Extraer archivos](../../how-to/extract-files-browser.md) (en inglés).
