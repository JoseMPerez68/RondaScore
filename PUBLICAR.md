# Publicar una versión y volver atrás

El sitio se publica solo desde `main` (GitHub Pages) uno o dos minutos después de fusionar.
La app de Google Play carga ese mismo sitio.

## Antes de fusionar

1. Sube el mismo número en `CACHE_VERSION` (`sw.js`) y en `APP_VERSION` (`index.html`). Una prueba comprueba que coinciden. No reutilices un número ya publicado.
2. Si cambias un archivo que no es una página (Vue, fuentes, iconos), cámbiale también el nombre y actualiza la lista `ASSETS` de `sw.js`.
3. Pasa las pruebas: `cd tests`, `npm ci` y `npm test`. También se ejecutan solas en cada pull request.

## Después de fusionar

1. Abre la app y mira el número de versión en Ajustes, abajo del todo.
2. Etiqueta la versión publicada, por ejemplo: `git tag v12` y `git push origin v12`.

## Volver a la versión anterior

1. En GitHub, abre el pull request que causó el problema y pulsa **Revert**.
2. En el pull request nuevo, sube otra vez el número de versión (nunca lo bajes: los teléfonos solo se actualizan si cambia).
3. Fusiónalo. Los teléfonos reciben la versión corregida al abrir la app con conexión.

Los datos guardados en cada teléfono no se tocan al publicar ni al volver atrás.

## Reglas de Firebase

`database.rules.json` es una copia de las reglas de la base de datos. Cambiarla aquí no cambia Firebase:
hay que copiarla en la consola (Realtime Database, pestaña Reglas).
