-- 06_recuperar_guess_woman.sql
-- Regresa al catalogo el perfume Guess Woman 75ml (32051LF, Caja #14). Se vendio, el cliente ya no lo
-- quiso y al eliminar la venta el producto no volvio. Confirmado por el usuario el 2026-12-22.
--
-- Los datos salen de la caja guardada y de su compra (misma foto, precio Q425). Se vuelve a ligar a la
-- compra para no perder costo ni ganancia.
-- Seguro de repetir: si el producto ya existe, ya esta ligado o tiene una venta, no hace nada.

WITH nuevo AS (
  INSERT INTO public.productos (seccion, marca, talla, codigo, descripcion, genero, precio, precio_interno,
                                propietario, imagenes, disponible, pendiente_llegada, existencias, created_at)
  SELECT 'perfumes', '', '75ml', fp.codigo, 'Guess Woman', 'Dama', '425', fp.precio_vendedor,
         fp.propietario,
         ARRAY['https://qsrnvaxoogtvxkkfgxmi.supabase.co/storage/v1/object/public/imagenes-productos/1797777391009_cr_7730p0vk.jpg'],
         true, false, 1, fp.created_at
  FROM public.factura_productos fp
  WHERE fp.id = 'c96e4cce-c816-4a1f-8ef0-380246d360c8'
    AND fp.codigo = '32051LF'
    AND fp.producto_id IS NULL
    AND NOT EXISTS (SELECT 1 FROM public.productos p WHERE p.codigo = fp.codigo)
    AND NOT EXISTS (SELECT 1 FROM public.ventas v WHERE v.factura_producto_id = fp.id)
  RETURNING id
)
UPDATE public.factura_productos fp
SET producto_id = nuevo.id
FROM nuevo
WHERE fp.id = 'c96e4cce-c816-4a1f-8ef0-380246d360c8'
RETURNING fp.codigo, fp.nombre, fp.producto_id;   -- debe mostrar 1 fila la primera vez
