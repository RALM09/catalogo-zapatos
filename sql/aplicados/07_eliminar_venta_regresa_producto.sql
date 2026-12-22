-- =====================================================================
-- ELIMINAR VENTA: el producto puede regresar al catalogo
-- =====================================================================
-- Ejecutar ANTES de publicar la pagina nueva: el admin nuevo escribe en
-- ventas.producto_copia y llama a eliminar_venta. La pagina actual sigue
-- funcionando igual con esto aplicado.
-- Idempotente y en una transaccion: o se aplica todo, o nada.
-- =====================================================================

BEGIN;

-- Copia completa del producto al venderlo (la ultima unidad se borra del catalogo)
ALTER TABLE public.ventas ADD COLUMN IF NOT EXISTS producto_copia jsonb;

-- Elimina la venta (y sus abonos, por CASCADE). Con p_regresar, ademas devuelve la unidad:
--   'sumado'   = el producto seguia en el catalogo: existencias + 1
--   'creado'   = se volvio a crear igual que estaba, con el mismo id
--   'borrador' = venta antigua sin copia: se arma con la compra y la venta, oculto para revisarlo
--   'eliminada'= solo se elimino la venta
-- Todo o nada, con los permisos de quien llama (solo el admin).
CREATE OR REPLACE FUNCTION public.eliminar_venta(p_venta uuid, p_regresar boolean)
RETURNS text
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
AS $function$
DECLARE
  v          public.ventas;
  fp         public.factura_productos;
  m          public.productos_memoria;
  p          public.productos;
  v_producto uuid;
  v_marca    text;
  v_precio   numeric;
  v_accion   text := 'eliminada';
BEGIN
  SELECT * INTO v FROM public.ventas WHERE id = p_venta FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Esta venta ya no existe'; END IF;

  IF p_regresar THEN
    UPDATE public.productos SET existencias = existencias + 1
    WHERE id = coalesce(v.producto_id, (v.producto_copia->>'id')::uuid)
    RETURNING id INTO v_producto;

    IF v_producto IS NOT NULL THEN
      v_accion := 'sumado';
    ELSIF v.producto_copia IS NOT NULL THEN
      p := jsonb_populate_record(NULL::public.productos, v.producto_copia);
      p.existencias := 1;
      INSERT INTO public.productos SELECT p.*;
      v_producto := p.id;
      v_accion := 'creado';
    ELSE
      SELECT * INTO fp FROM public.factura_productos WHERE id = v.factura_producto_id;
      SELECT * INTO m FROM public.productos_memoria WHERE codigo = v.codigo AND v.codigo <> '';

      -- ventas.descripcion = "marca talla": se separa con las marcas conocidas
      SELECT x.marca INTO v_marca
      FROM (SELECT marca FROM public.productos
            UNION SELECT marca FROM public.productos_memoria
            UNION SELECT jsonb_array_elements_text(valor::jsonb) FROM public.config WHERE clave = 'marcas') x
      WHERE x.marca <> '' AND starts_with(lower(v.descripcion) || ' ', lower(x.marca) || ' ')
      ORDER BY length(x.marca) DESC LIMIT 1;
      v_marca  := coalesce(v_marca, '');
      v_precio := coalesce(fp.precio_vendedor, v.monto_total);

      INSERT INTO public.productos (seccion, marca, talla, codigo, descripcion, genero, precio, precio_interno,
                                    propietario, ganancia_directa, imagenes, disponible, pendiente_llegada, existencias)
      VALUES (v.seccion, v_marca, trim(substr(v.descripcion, length(v_marca) + 1)), v.codigo,
              coalesce(m.nombre, ''), coalesce(m.genero, ''), trim_scale(v_precio)::text, v_precio,
              v.propietario, CASE WHEN fp.id IS NULL THEN v.ganancia_mia END,
              CASE WHEN v.imagen = '' THEN '{}'::text[] ELSE ARRAY[v.imagen] END, false, false, 1)
      RETURNING id INTO v_producto;
      v_accion := 'borrador';
    END IF;

    -- Al borrarse el producto, su compra quedo suelta: se vuelve a ligar para no perder el costo
    UPDATE public.factura_productos SET producto_id = v_producto
    WHERE id = v.factura_producto_id AND producto_id IS NULL;
  END IF;

  DELETE FROM public.ventas WHERE id = p_venta;
  RETURN v_accion;
END;
$function$;

REVOKE ALL ON FUNCTION public.eliminar_venta(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.eliminar_venta(uuid, boolean) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;


-- =====================================================================
-- REVERTIR (antes, volver a la pagina anterior)
-- =====================================================================
--   DROP FUNCTION IF EXISTS public.eliminar_venta(uuid, boolean);
--   ALTER TABLE public.ventas DROP COLUMN IF EXISTS producto_copia;
