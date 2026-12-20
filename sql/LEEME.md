# Scripts SQL de Supabase

| Carpeta / archivo | Qué contiene | ¿Se ejecuta? |
|---|---|---|
| `pendientes/` | Scripts por ejecutar, numerados en orden | **Sí**, uno por uno |
| `aplicados/` | Scripts que ya se ejecutaron en producción (historial) | No hace falta |
| `antiguos/` | Scripts de la primera versión; ya no coinciden con la base real | **No** |
| `esquema_actual.sql` | Cómo es la base hoy: tablas, permisos y funciones (referencia) | **No** en producción |

## Cómo ejecutar un script

1. Abrir el archivo de `pendientes/` con el número más bajo y copiarlo completo.
2. Pegarlo en Supabase → SQL Editor y presionar **Run**.
3. Comprobar que funcionó y mover el archivo a `aplicados/`.

El script `03` va **después** de publicar el sitio: si se ejecuta antes, el catálogo en línea deja de cargar.
