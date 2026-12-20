-- =====================================================================
-- SEGURIDAD: ocultar costos, ganancias y propietario de `productos` al publico
-- =====================================================================
-- Problema: con la clave publica (anon) cualquiera podia leer de `productos`
-- precio_interno, costo_directo, ganancia_*, propietario, etc.
-- RLS filtra FILAS, no COLUMNAS: por eso se restringen columnas con GRANT.
--
-- ORDEN OBLIGATORIO:
--   1) Publicar primero el index.html que pide columnas explicitas
--      (COLUMNAS_PUBLICAS). Si este script se corre antes, el catalogo
--      publico en linea (que hace select('*')) deja de cargar.
--   2) Ejecutar este script en Supabase > SQL Editor.
--
-- La parte de `config` y los demas permisos estan en 01_seguridad_inmediata.sql,
-- que no depende del deploy.
--
-- No afecta: admin.html (rol authenticated) ni el portal de vendedoras
-- (usa RPCs SECURITY DEFINER). Idempotente: se puede ejecutar varias veces.
-- =====================================================================

BEGIN;

-- Si el catalogo publico necesita otra columna, agregarla aqui Y en
-- COLUMNAS_PUBLICAS de public/index.html. Nunca agregar costos/ganancias.
REVOKE SELECT ON public.productos FROM anon;
GRANT SELECT (id, seccion, marca, talla, codigo, descripcion, genero,
              precio, imagenes, disponible, created_at)
  ON public.productos TO anon;

COMMIT;


-- =====================================================================
-- VERIFICACION (solo lectura): deben salir solo las 11 columnas de arriba
-- =====================================================================
--   SELECT column_name FROM information_schema.column_privileges
--   WHERE table_schema = 'public' AND table_name = 'productos'
--     AND grantee = 'anon' AND privilege_type = 'SELECT' ORDER BY 1;


-- =====================================================================
-- REVERTIR (solo si algo se rompe)
-- =====================================================================
--   GRANT SELECT ON public.productos TO anon;
