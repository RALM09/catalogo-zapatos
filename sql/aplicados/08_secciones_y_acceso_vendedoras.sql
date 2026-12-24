-- =====================================================================
-- SECCIONES NUEVAS + ACCESO SEGURO AL PORTAL DE VENDEDORAS
-- =====================================================================
-- Ejecutar ANTES de publicar la pagina nueva. La pagina actual sigue
-- funcionando igual con esto aplicado. (El 09 va DESPUES de publicar.)
-- Idempotente y en una transaccion: o se aplica todo, o nada.
-- =====================================================================

BEGIN;

-- ─── 1) Secciones: las que se creen en Mantenimiento tambien aceptan productos
-- Antes solo se permitian 5 fijas. Ahora, cualquier id bien formado (minusculas, numeros y _).
ALTER TABLE public.productos DROP CONSTRAINT IF EXISTS productos_seccion_check;
ALTER TABLE public.productos ADD CONSTRAINT productos_seccion_check CHECK (seccion ~ '^[a-z0-9_]+$');


-- ─── 2) Portal de vendedoras: limite de intentos y sesion verificada por la base
ALTER TABLE public.vendedores ADD COLUMN IF NOT EXISTS intentos_fallidos integer NOT NULL DEFAULT 0;
ALTER TABLE public.vendedores ADD COLUMN IF NOT EXISTS bloqueado_hasta timestamptz;

-- Solo la tocan las funciones de abajo. Se guarda la huella del token, no el token.
CREATE TABLE IF NOT EXISTS public.sesiones_vendedor (
  token_hash   text PRIMARY KEY,
  vendedor_id  uuid NOT NULL REFERENCES public.vendedores(id) ON DELETE CASCADE,
  expira       timestamptz NOT NULL
);
ALTER TABLE public.sesiones_vendedor ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sesiones_vendedor FROM PUBLIC, anon, authenticated;

-- Devuelve {estado: 'ok', token, id, nombre} | {estado: 'incorrecto'} | {estado: 'bloqueado', minutos}
-- Al 5o PIN equivocado seguido se bloquea 15 minutos; si siguen fallando, 30, 45 y luego 60 cada vez.
-- No usa RAISE: un error desharia la cuenta de intentos.
CREATE OR REPLACE FUNCTION public.entrar_vendedor(p_usuario text, p_pin text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v       public.vendedores;
  v_token text;
BEGIN
  -- FOR UPDATE: varios intentos a la vez se cuentan uno por uno
  SELECT * INTO v FROM public.vendedores WHERE usuario = p_usuario AND activo FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('estado', 'incorrecto'); END IF;

  IF v.bloqueado_hasta > now() THEN
    RETURN jsonb_build_object('estado', 'bloqueado',
      'minutos', ceil(extract(epoch FROM v.bloqueado_hasta - now()) / 60)::integer);
  END IF;

  IF p_pin IS NULL OR v.pin_hash IS DISTINCT FROM extensions.crypt(p_pin, v.pin_hash) THEN
    v.intentos_fallidos := v.intentos_fallidos + 1;
    v.bloqueado_hasta := CASE WHEN v.intentos_fallidos >= 5
      THEN now() + least(15 * (v.intentos_fallidos - 4), 60) * interval '1 minute' END;
    UPDATE public.vendedores
    SET intentos_fallidos = v.intentos_fallidos, bloqueado_hasta = v.bloqueado_hasta WHERE id = v.id;
    IF v.bloqueado_hasta IS NULL THEN RETURN jsonb_build_object('estado', 'incorrecto'); END IF;
    RETURN jsonb_build_object('estado', 'bloqueado',
      'minutos', ceil(extract(epoch FROM v.bloqueado_hasta - now()) / 60)::integer);
  END IF;

  UPDATE public.vendedores SET intentos_fallidos = 0, bloqueado_hasta = NULL WHERE id = v.id;
  DELETE FROM public.sesiones_vendedor WHERE expira < now();
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  INSERT INTO public.sesiones_vendedor (token_hash, vendedor_id, expira)
  VALUES (encode(sha256(v_token::bytea), 'hex'), v.id, now() + interval '12 hours');
  RETURN jsonb_build_object('estado', 'ok', 'token', v_token, 'id', v.id, 'nombre', v.nombre);
END;
$function$;

-- Lo mismo que get_vendedor_productos, pero solo con una sesion vigente de una vendedora activa
CREATE OR REPLACE FUNCTION public.productos_vendedor(p_token text)
RETURNS TABLE(id uuid, codigo text, marca text, descripcion text, talla text, seccion text, genero text,
              imagenes text[], disponible boolean, pendiente_llegada boolean, precio_venta numeric)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.sesiones_vendedor s JOIN public.vendedores v ON v.id = s.vendedor_id
                 WHERE s.token_hash = encode(sha256(p_token::bytea), 'hex') AND s.expira > now() AND v.activo) THEN
    RAISE EXCEPTION 'sesion_vencida';
  END IF;
  -- precio_venta = precio_interno del producto o, si no tiene, el precio_vendedor de su ultima compra
  RETURN QUERY
  SELECT p.id, p.codigo, p.marca, p.descripcion, p.talla, p.seccion, p.genero, p.imagenes,
         p.disponible, p.pendiente_llegada,
         coalesce(p.precio_interno, (SELECT fp.precio_vendedor FROM public.factura_productos fp
                                     WHERE fp.producto_id = p.id ORDER BY fp.created_at DESC LIMIT 1))
  FROM public.productos p
  ORDER BY p.codigo;
END;
$function$;

-- Cambiar el PIN tambien quita el bloqueo y cierra las sesiones abiertas de esa vendedora
CREATE OR REPLACE FUNCTION public.actualizar_pin_vendedor(p_id uuid, p_pin text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public', 'extensions'
AS $function$
  UPDATE vendedores
  SET pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf')), intentos_fallidos = 0, bloqueado_hasta = NULL
  WHERE id = p_id;
  DELETE FROM sesiones_vendedor WHERE vendedor_id = p_id;
$function$;

REVOKE ALL ON FUNCTION public.entrar_vendedor(text, text), public.productos_vendedor(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.entrar_vendedor(text, text), public.productos_vendedor(text) TO anon, authenticated;
REVOKE ALL ON FUNCTION public.actualizar_pin_vendedor(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.actualizar_pin_vendedor(uuid, text) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
