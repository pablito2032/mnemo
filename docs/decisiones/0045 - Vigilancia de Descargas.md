---
tags: [mnemo, decision]
numero: 0045
estado: aceptada
fecha: 2026-11-15
---

# 0045 · Vigilancia de Descargas

**Estado:** aceptada · **Fecha:** 2026-11-15

## Contexto
La etapa 4 pide que la exportación oficial de Claude se importe sola al llegar a Descargas ([[0002 - Sincronización semiautomática|0002]]). Al mirar la exportación del 23/10 salió:

- No llega en un solo archivo: un `manifest-<id>.json` lista las partes (`conversations`, `projects`, `frames`, `light_metadata`, cada una en uno o más ZIP) y cada parte se baja desde su propio link. La última vez llegaron en 14 minutos. Los links vencen a las 24 horas.
- Los nombres de los ZIP se repiten en cada exportación (`conversations-000.zip`). Si queda uno viejo, el navegador baja el nuevo como `conversations-000 (1).zip`.
- Mientras baja, Edge y Chrome lo guardan como `.crdownload`; Firefox deja el nombre final vacío y escribe al lado un `.part`.
- En esta PC, Descargas está en otro disco (del estilo de `D:\Usuarios\<usuario>\Descargas`), no en `%USERPROFILE%\Downloads`.
- `light_metadata` trae el mail, el teléfono y las IP de los ingresos. Mnemo no lo lee nunca.

## Decisión
Pablo eligió las tres primeras; el resto es técnico.

1. **Mover o copiar se elige en un ajuste** (`export_action`, por defecto `move`). Al mover, Descargas queda limpia y una exportación vieja no se confunde con la nueva. Al copiar, los originales quedan y ocupa el doble.
2. **Se importa cuando llegaron todas las partes del manifest.** Si falta alguna, el panel muestra cuáles faltan y cuándo vencen los links, con el botón "Importar ahora con lo que hay" (`POST /api/exports/import-now`).
3. **`light_metadata` se mueve con el resto** a `data/exportaciones/`, que git no sube.
4. **Corre dentro de `npm start`, prendida por defecto** (`export_watch`), como la lectura en vivo ([[0044 - Lectura en vivo de Claude Code|0044]]). Usa `fs.watch` sobre Descargas (sin recursión), más una mirada por minuto por si se pierde un aviso. Se ve en el botón "Descargas" de la cabecera, que abre un panel con el interruptor, mover o copiar y lo último que pasó. Los avisos llegan por el mismo `/api/events` (evento `exports`; los chats importados van por `sync`).
5. **Carpeta de Descargas:** `MNEMO_DOWNLOADS_DIR`, si no la del registro de Windows (carpeta conocida `{374DE290-…}` en `User Shell Folders`, con `%VARIABLES%` expandidas), si no `~/Downloads`.
6. **Qué cuenta como parte bajada** (`src/sync/export-files.ts`):
   - el nombre del manifest, con o sin un " (n)";
   - modificada después del `created_at` del manifest, con 10 minutos de margen por el reloj;
   - no vacía y sin un `.part` al lado;
   - en los ZIP, con el registro de cierre (`PK\x05\x06`) en la cola del archivo.
   Con todo presente, se espera a que nada cambie durante 3 s.
7. **Solo la exportación más nueva** de Descargas que no esté importada. "Importada" quiere decir que hay una fila en `app_exports` con su `created_at`; así, al copiar, no se vuelve a importar.
8. **Destino:** `data/exportaciones/AAAA-MM-DD/` con la fecha local del `created_at`, o `-2`, `-3`… si ya hay una ese día. Cada archivo queda con el nombre del manifest, sin el " (n)". Primero se copia todo, y si algo falla se borra lo copiado sin tocar Descargas. Al mover, recién después se borran los originales: Descargas suele estar en otro disco, donde renombrar no sirve.
9. Si la importación falla con la exportación ya pasada a su carpeta, no se reintenta sola (armaría otra copia en cada intento). Se reintenta con el botón del panel.

## Consecuencias
- Pedir la exportación y bajar los archivos del mail alcanza: lo demás lo hace Mnemo.
- El importador de la app ahora informa qué chats cambió (`ImportReport.changed`), así la interfaz se refresca como con Claude Code.
- Si nunca se baja el manifest, no se detecta nada: es la única forma de saber qué partes esperar.
- Las pruebas de interfaz miran una carpeta de Descargas propia (`MNEMO_DOWNLOADS_DIR`), con un servidor más en el puerto 4183.
- Con el servidor cerrado no se mira Descargas; al abrirlo se revisa.

## Alternativas descartadas
- **Importar apenas llegan `conversations` y `projects`:** más rápido, pero deja exportaciones a medias en la carpeta y obliga a mover el resto después.
- **Leer la exportación desde Descargas sin moverla:** los nombres repetidos y los " (n)" la vuelven frágil, y Descargas se llena de ZIP.
- **Borrar `light_metadata`:** la exportación quedaría incompleta, sin forma de recuperarla.
- **chokidar:** igual que en [[0044 - Lectura en vivo de Claude Code|0044]], `fs.watch` alcanza.
