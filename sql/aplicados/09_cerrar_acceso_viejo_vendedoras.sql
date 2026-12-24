-- =====================================================================
-- CERRAR EL ACCESO VIEJO DEL PORTAL DE VENDEDORAS
-- =====================================================================
-- Ejecutar DESPUES de publicar la pagina nueva. Antes, el portal dejaria de
-- funcionar. Quita las dos funciones que permitian ver precios sin entrar y
-- probar PIN sin limite. Si el 08 no esta aplicado, se detiene sin cambiar nada.
-- Idempotente. (Su codigo esta en sql/esquema_actual.sql del commit 3c75358.)
-- =====================================================================

BEGIN;

DO $$ BEGIN
  IF to_regprocedure('public.productos_vendedor(text)') IS NULL THEN
    RAISE EXCEPTION 'Primero hay que ejecutar el script 08';
  END IF;
END $$;

DROP FUNCTION IF EXISTS public.get_vendedor_productos();
DROP FUNCTION IF EXISTS public.validar_vendedor(text, text);

NOTIFY pgrst, 'reload schema';

COMMIT;
