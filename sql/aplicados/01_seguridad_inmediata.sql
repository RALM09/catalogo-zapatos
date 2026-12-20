-- =====================================================================
-- SEGURIDAD INMEDIATA: se puede ejecutar YA, no depende de ningun deploy
-- =====================================================================
-- El sitio que hoy esta en linea sigue funcionando igual despues de esto.
-- No borra ni modifica datos. Idempotente y en una transaccion: o se aplica
-- todo, o nada. Puede volver a correrse antes o despues de
-- 03_seguridad_catalogo_publico sin deshacerlo.
--
-- COMPLEMENTO OBLIGATORIO (no se puede hacer por SQL): cerrar el registro
-- publico en Supabase > Authentication > "Allow new users to sign up" = OFF.
-- Todas las politicas dan acceso total a `authenticated`, o sea, a cualquier
-- cuenta registrada.
-- =====================================================================

BEGIN;

-- ─── 1) Crear vendedoras y cambiar PIN: solo el admin ─────────────────────
-- Postgres da EXECUTE a todos (PUBLIC) por defecto: con la clave publica
-- cualquiera podia crear vendedoras o cambiar un PIN.
-- validar_vendedor y get_vendedor_productos NO se tocan: las usa el portal.
REVOKE EXECUTE ON FUNCTION public.crear_vendedor(text, text, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.actualizar_pin_vendedor(uuid, text)    FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.crear_vendedor(text, text, text, text) TO authenticated;
GRANT  EXECUTE ON FUNCTION public.actualizar_pin_vendedor(uuid, text)    TO authenticated;


-- ─── 2) Config: el publico solo ve las claves publicas ────────────────────
-- Antes se podian leer tipo_cambio, porc_ganancia y ganancia_*.
-- El admin conserva acceso total por la politica "Admin modifica config".
DROP POLICY IF EXISTS "Config publica" ON public.config;
DROP POLICY IF EXISTS "Config publica (claves publicas)" ON public.config;
CREATE POLICY "Config publica (claves publicas)"
  ON public.config FOR SELECT
  TO anon
  USING (clave IN ('secciones', 'marcas', 'nombre', 'subtitulo', 'footer_texto', 'whatsapp'));


-- ─── 3) Vista vendedor_productos: sin uso, se cierra ──────────────────────
-- El codigo no la usa (la reemplazo get_vendedor_productos) y se saltaba RLS.
REVOKE ALL ON public.vendedor_productos FROM anon, authenticated;
ALTER VIEW public.vendedor_productos SET (security_invoker = on);


-- ─── 4) Quitar al publico permisos que no necesita ────────────────────────
-- Hoy los frena RLS, pero es la unica barrera (y TRUNCATE ni siquiera pasa por RLS).
REVOKE ALL ON public.abonos, public.cajas, public.clientes, public.facturas,
              public.factura_productos, public.proveedores, public.vendedores, public.ventas
  FROM anon;
-- En estas dos se conserva solo la lectura (no usar REVOKE ALL + GRANT SELECT:
-- devolveria las columnas que bloquea 03_seguridad_catalogo_publico)
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
  ON public.productos, public.config
  FROM anon;

COMMIT;


-- =====================================================================
-- REVERTIR (solo si algo se rompe)
-- =====================================================================
--   GRANT EXECUTE ON FUNCTION public.crear_vendedor(text, text, text, text) TO PUBLIC;
--   GRANT EXECUTE ON FUNCTION public.actualizar_pin_vendedor(uuid, text) TO PUBLIC;
--   DROP POLICY IF EXISTS "Config publica (claves publicas)" ON public.config;
--   CREATE POLICY "Config publica" ON public.config FOR SELECT USING (true);
--   GRANT SELECT ON public.vendedor_productos TO anon;
--   ALTER VIEW public.vendedor_productos RESET (security_invoker);
