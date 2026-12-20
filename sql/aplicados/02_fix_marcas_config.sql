-- =====================================================================
-- FIX: lista de marcas incompleta en config
-- =====================================================================
-- Problema: config.marcas quedo como ["Nike"], pero hay productos de
-- Adidas, New Balance, Puma y Tommy Hilfiger. Consecuencias:
--   - En el catalogo publico esas marcas no aparecian como filtro.
--   - En el admin solo se podia elegir "Nike" al crear productos.
--
-- Que hace: conserva las marcas que ya estan en config (en su orden) y
-- agrega al final, en orden alfabetico, toda marca usada por algun producto
-- (publicado o no) que falte. No borra ni modifica productos.
--
-- Se puede ejecutar en cualquier momento en Supabase > SQL Editor: no
-- depende de ningun deploy. Idempotente: correrlo de nuevo no duplica nada.
-- Alternativa manual: Admin > Secciones y marcas > agregar cada marca.
-- =====================================================================

UPDATE public.config
SET valor = (
  SELECT COALESCE(json_agg(marca ORDER BY orden, marca), '[]'::json)::text
  FROM (
    SELECT marca, MIN(orden) AS orden
    FROM (
      -- marcas que ya estan en config, con su posicion actual
      SELECT e.marca, e.ord AS orden
      FROM public.config c,
           jsonb_array_elements_text(c.valor::jsonb) WITH ORDINALITY AS e(marca, ord)
      WHERE c.clave = 'marcas'
      UNION ALL
      -- marcas usadas por productos (van al final)
      SELECT DISTINCT trim(p.marca), 1000000
      FROM public.productos p
      WHERE trim(COALESCE(p.marca, '')) <> ''
    ) u
    GROUP BY marca
  ) t
)
WHERE clave = 'marcas';

-- Resultado (esperado hoy: ["Nike","Adidas","New Balance","Puma","Tommy Hilfiger"])
SELECT valor AS marcas FROM public.config WHERE clave = 'marcas';
