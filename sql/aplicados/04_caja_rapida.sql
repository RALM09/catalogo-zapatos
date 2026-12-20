-- =====================================================================
-- CAJA RAPIDA: borradores, memoria de productos y guardado completo
-- =====================================================================
-- Se puede ejecutar YA, antes de publicar: solo agrega cosas nuevas, no
-- modifica ni borra nada de lo que existe. (El 03 sigue siendo para despues
-- de publicar; el orden entre los dos no importa.)
-- Idempotente y en una transaccion: o se aplica todo, o nada.
-- =====================================================================

BEGIN;

-- ─── 1) Borradores: una caja a medio revisar ──────────────────────────────
-- datos = todo el avance del wizard. version evita que dos dispositivos se
-- pisen: solo se guarda si nadie mas guardo antes.
CREATE TABLE IF NOT EXISTS public.importaciones (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre      text NOT NULL DEFAULT '',
  datos       jsonb NOT NULL DEFAULT '{}'::jsonb,
  version     integer NOT NULL DEFAULT 1,
  estado      text NOT NULL DEFAULT 'borrador',
  caja_id     uuid REFERENCES public.cajas(id) ON DELETE SET NULL,
  created_at  timestamptz DEFAULT now(),
  updated_at  timestamptz DEFAULT now(),
  CONSTRAINT importaciones_estado_check CHECK (estado IN ('borrador', 'guardada'))
);

-- ─── 2) Memoria: lo que ya se confirmo de cada codigo ─────────────────────
-- La proxima vez que se compre el mismo codigo, sale lleno.
CREATE TABLE IF NOT EXISTS public.productos_memoria (
  codigo      text PRIMARY KEY,
  nombre      text NOT NULL DEFAULT '',
  color       text NOT NULL DEFAULT '',
  seccion     text NOT NULL DEFAULT '',
  marca       text NOT NULL DEFAULT '',
  genero      text NOT NULL DEFAULT '',
  imagenes    text[] NOT NULL DEFAULT '{}'::text[],
  updated_at  timestamptz DEFAULT now()
);

ALTER TABLE public.importaciones     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.productos_memoria ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS auth_all_importaciones ON public.importaciones;
CREATE POLICY auth_all_importaciones ON public.importaciones
  FOR ALL TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS auth_all_productos_memoria ON public.productos_memoria;
CREATE POLICY auth_all_productos_memoria ON public.productos_memoria
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

REVOKE ALL ON public.importaciones, public.productos_memoria FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.importaciones, public.productos_memoria TO authenticated;


-- ─── 3) Guardar la caja completa, de una sola vez ─────────────────────────
-- Corre con los permisos de quien llama (solo el admin). Si cualquier paso
-- falla, no queda nada a medias. Un borrador no se puede guardar dos veces.
CREATE OR REPLACE FUNCTION public.guardar_caja_importada(p_importacion uuid, p_datos jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
AS $function$
DECLARE
  v_estado    text;
  v_caja      uuid;
  v_factura   uuid;
  v_proveedor uuid;
  v_producto  uuid;
  v_unidades  integer;
  v_mapa      jsonb := '{}'::jsonb;   -- clave del producto en el wizard -> id real
  c jsonb := p_datos->'caja';
  f jsonb;
  p jsonb;
  l jsonb;
BEGIN
  SELECT estado INTO v_estado FROM public.importaciones WHERE id = p_importacion FOR UPDATE;
  IF v_estado IS NULL THEN RAISE EXCEPTION 'El borrador de la caja no existe'; END IF;
  IF v_estado = 'guardada' THEN RAISE EXCEPTION 'Esta caja ya estaba guardada'; END IF;

  SELECT count(*) INTO v_unidades
  FROM jsonb_array_elements(p_datos->'facturas') fa, jsonb_array_elements(fa->'lineas') li;
  IF v_unidades = 0 THEN RAISE EXCEPTION 'La caja no tiene productos'; END IF;

  -- El total se cuenta solo: de el sale el flete por producto
  INSERT INTO public.cajas (nombre, fecha, flete_dolares, tipo_cambio, total_productos, notas)
  VALUES (c->>'nombre', (c->>'fecha')::date, (c->>'flete_dolares')::numeric, (c->>'tipo_cambio')::numeric,
          v_unidades, coalesce(c->>'notas', ''))
  RETURNING id INTO v_caja;

  FOR p IN SELECT * FROM jsonb_array_elements(p_datos->'productos') LOOP
    INSERT INTO public.productos (seccion, marca, talla, codigo, descripcion, genero, precio, precio_interno,
                                  propietario, imagenes, disponible, pendiente_llegada, existencias)
    VALUES (p->>'seccion', coalesce(p->>'marca', ''), coalesce(p->>'talla', ''), p->>'codigo',
            coalesce(p->>'descripcion', ''), coalesce(p->>'genero', ''), coalesce(p->>'precio', ''),
            (p->>'precio_interno')::numeric, p->>'propietario',
            ARRAY(SELECT jsonb_array_elements_text(p->'imagenes')),
            (p->>'disponible')::boolean, (p->>'pendiente_llegada')::boolean, (p->>'existencias')::integer)
    RETURNING id INTO v_producto;
    v_mapa := v_mapa || jsonb_build_object(p->>'clave', v_producto);
  END LOOP;

  FOR f IN SELECT * FROM jsonb_array_elements(p_datos->'facturas') LOOP
    v_proveedor := NULL;
    IF coalesce(f->>'proveedor', '') <> '' THEN
      SELECT id INTO v_proveedor FROM public.proveedores
      WHERE lower(nombre) = lower(f->>'proveedor') ORDER BY created_at LIMIT 1;
      IF v_proveedor IS NULL THEN
        INSERT INTO public.proveedores (nombre) VALUES (f->>'proveedor') RETURNING id INTO v_proveedor;
      END IF;
    END IF;

    INSERT INTO public.facturas (caja_id, numero, proveedor_id, propietario, notas,
                                 total_impuesto, total_factura, cantidad_productos)
    VALUES (v_caja, f->>'numero', v_proveedor, f->>'propietario', coalesce(f->>'notas', ''),
            (f->>'total_impuesto')::numeric, (f->>'total_factura')::numeric, jsonb_array_length(f->'lineas'))
    RETURNING id INTO v_factura;

    FOR l IN SELECT * FROM jsonb_array_elements(f->'lineas') LOOP
      v_producto := (v_mapa->>(l->>'producto'))::uuid;
      IF v_producto IS NULL THEN RAISE EXCEPTION 'La linea % no tiene producto', l->>'codigo'; END IF;
      INSERT INTO public.factura_productos (factura_id, codigo, nombre, precio_dolares, impuesto_dolares,
                                            costo_quetzales, ganancia_mia, precio_venta, precio_vendedor, producto_id,
                                            propietario, ganancia_raul, ganancia_miriam, ganancia_vendedor)
      VALUES (v_factura, l->>'codigo', coalesce(l->>'nombre', ''), (l->>'precio_dolares')::numeric,
              (l->>'impuesto_dolares')::numeric, (l->>'costo_quetzales')::numeric, (l->>'ganancia_mia')::numeric,
              (l->>'precio_venta')::numeric, (l->>'precio_vendedor')::numeric, v_producto,
              f->>'propietario', (l->>'ganancia_raul')::numeric, (l->>'ganancia_miriam')::numeric,
              (l->>'ganancia_vendedor')::numeric);
    END LOOP;
  END LOOP;

  INSERT INTO public.productos_memoria (codigo, nombre, color, seccion, marca, genero, imagenes)
  SELECT DISTINCT ON (m->>'codigo') m->>'codigo', coalesce(m->>'nombre', ''), coalesce(m->>'color', ''),
         coalesce(m->>'seccion', ''), coalesce(m->>'marca', ''), coalesce(m->>'genero', ''),
         ARRAY(SELECT jsonb_array_elements_text(m->'imagenes'))
  FROM jsonb_array_elements(p_datos->'memoria') m
  WHERE coalesce(m->>'codigo', '') <> ''
  ORDER BY m->>'codigo', jsonb_array_length(m->'imagenes') DESC
  ON CONFLICT (codigo) DO UPDATE
    SET nombre = excluded.nombre, color = excluded.color, seccion = excluded.seccion, marca = excluded.marca,
        genero = excluded.genero, imagenes = excluded.imagenes, updated_at = now();

  UPDATE public.importaciones
  SET estado = 'guardada', caja_id = v_caja, updated_at = now()
  WHERE id = p_importacion;

  RETURN v_caja;
END;
$function$;

REVOKE ALL ON FUNCTION public.guardar_caja_importada(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.guardar_caja_importada(uuid, jsonb) TO authenticated;

COMMIT;


-- =====================================================================
-- REVERTIR (borra los borradores y la memoria; no toca cajas ni productos)
-- =====================================================================
--   DROP FUNCTION IF EXISTS public.guardar_caja_importada(uuid, jsonb);
--   DROP TABLE IF EXISTS public.importaciones, public.productos_memoria;
