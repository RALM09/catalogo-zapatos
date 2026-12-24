-- =====================================================================
-- ESQUEMA REAL DE LA BASE (leido de produccion el 2026-12-19, PostgreSQL 17)
-- =====================================================================
-- Documento de REFERENCIA. No ejecutar en produccion: las tablas ya existen
-- y fallaria (va en una transaccion, asi que no dejaria nada a medias).
-- Sirve para consultar el esquema y para recrear la base en otro proyecto
-- o en un Postgres local de pruebas.
--
-- Reemplaza como fuente de consulta a los scripts de sql/antiguos/, que
-- quedaron desactualizados.
--
-- Al dia con los scripts de sql/aplicados/ (01 a 04). No incluye datos.
-- =====================================================================

BEGIN;

-- ─── TABLAS ──────────────────────────────────────────────────────────────

CREATE TABLE public.config (
  clave       text PRIMARY KEY,
  valor       text NOT NULL,
  updated_at  timestamptz DEFAULT now()
);

CREATE TABLE public.productos (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seccion            text NOT NULL,
  marca              text NOT NULL,
  talla              text DEFAULT '',
  codigo             text DEFAULT '',
  precio             text DEFAULT '',            -- precio de OFERTA publico (texto libre)
  imagenes           text[] DEFAULT '{}',        -- [1] = portada
  disponible         boolean DEFAULT true,
  created_at         timestamptz DEFAULT now(),
  genero             text DEFAULT '',
  pendiente_llegada  boolean DEFAULT false,
  precio_interno     numeric(10,2),
  propietario        text,
  costo_directo      numeric(10,2),
  ganancia_directa   numeric(10,2),
  descripcion        text DEFAULT '',
  existencias        integer NOT NULL DEFAULT 1,
  ganancia_raul      numeric,
  ganancia_miriam    numeric,
  ganancia_vendedor  numeric,
  CONSTRAINT productos_seccion_check
    CHECK (seccion ~ '^[a-z0-9_]+$'),
  CONSTRAINT productos_propietario_check
    CHECK (propietario IN ('Miriam','Raul') OR propietario IS NULL)
);

CREATE TABLE public.proveedores (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre      text NOT NULL,
  categoria   text DEFAULT '',
  created_at  timestamptz DEFAULT now()
);

CREATE TABLE public.cajas (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre              text NOT NULL,
  fecha               date DEFAULT CURRENT_DATE,
  flete_dolares       numeric(10,2) DEFAULT 175,
  tipo_cambio         numeric(10,4) DEFAULT 7.92,
  total_productos     integer DEFAULT 0,
  flete_por_producto  numeric(10,4) GENERATED ALWAYS AS (
                        CASE WHEN total_productos > 0
                             THEN (flete_dolares * tipo_cambio) / total_productos::numeric
                             ELSE 0::numeric END) STORED,
  notas               text DEFAULT '',
  created_at          timestamptz DEFAULT now()
);

CREATE TABLE public.facturas (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  caja_id             uuid REFERENCES public.cajas(id) ON DELETE CASCADE,
  numero              text NOT NULL,
  proveedor_id        uuid REFERENCES public.proveedores(id),
  propietario         text DEFAULT 'Miriam',
  notas               text DEFAULT '',
  created_at          timestamptz DEFAULT now(),
  total_impuesto      numeric(10,2) DEFAULT 0,
  total_factura       numeric(10,2) DEFAULT 0,
  cantidad_productos  integer DEFAULT 0,
  CONSTRAINT facturas_propietario_check CHECK (propietario IN ('Miriam','Raul'))
);

CREATE TABLE public.factura_productos (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  factura_id         uuid REFERENCES public.facturas(id) ON DELETE CASCADE,
  codigo             text NOT NULL,
  nombre             text DEFAULT '',
  precio_dolares     numeric(10,2) DEFAULT 0,
  impuesto_dolares   numeric(10,4) DEFAULT 0,
  costo_quetzales    numeric(10,2) DEFAULT 0,
  ganancia_mia       numeric(10,2) DEFAULT 0,
  precio_venta       numeric(10,2) DEFAULT 0,
  precio_vendedor    numeric(10,2) DEFAULT 0,
  producto_id        uuid REFERENCES public.productos(id) ON DELETE SET NULL,
  created_at         timestamptz DEFAULT now(),
  propietario        text,
  ganancia_raul      numeric,
  ganancia_miriam    numeric,
  ganancia_vendedor  numeric
);

CREATE TABLE public.clientes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre      text NOT NULL,
  telefono    text DEFAULT '',
  notas       text DEFAULT '',
  created_at  timestamptz DEFAULT now()
);

CREATE TABLE public.vendedores (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre      text NOT NULL,
  telefono    text DEFAULT '',
  usuario     text NOT NULL UNIQUE,
  pin_hash    text NOT NULL,                     -- bcrypt (pgcrypto), nunca el PIN
  activo      boolean DEFAULT true,
  created_at  timestamptz DEFAULT now(),
  intentos_fallidos  integer NOT NULL DEFAULT 0,   -- PIN equivocados seguidos (script 08)
  bloqueado_hasta    timestamptz
);

CREATE TABLE public.ventas (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  producto_id            uuid REFERENCES public.productos(id) ON DELETE SET NULL,
  factura_producto_id    uuid REFERENCES public.factura_productos(id) ON DELETE SET NULL,
  vendedor_id            uuid REFERENCES public.vendedores(id) ON DELETE SET NULL,
  codigo                 text DEFAULT '',
  descripcion            text DEFAULT '',
  seccion                text DEFAULT '',
  imagen                 text DEFAULT '',        -- URL de la portada; sigue en uso aunque el producto se borre
  cliente_nombre         text NOT NULL,
  cliente_telefono       text DEFAULT '',
  vendedora              text DEFAULT '',
  propietario            text,
  ganancia_mia           numeric(10,2) DEFAULT 0,
  ganancia_vendedor      numeric(10,2) DEFAULT 0,
  monto_total            numeric(10,2) NOT NULL DEFAULT 0,
  fecha_venta            date DEFAULT CURRENT_DATE,
  notas                  text DEFAULT '',
  created_at             timestamptz DEFAULT now(),
  cliente_id             uuid REFERENCES public.clientes(id) ON DELETE SET NULL,
  comision_pagada        boolean DEFAULT false,
  comision_pagada_fecha  date,
  producto_copia         jsonb,                  -- producto completo al venderlo, para poder regresarlo (script 07)
  CONSTRAINT ventas_propietario_check
    CHECK (propietario IN ('Miriam','Raul') OR propietario IS NULL)
);

CREATE TABLE public.abonos (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venta_id    uuid REFERENCES public.ventas(id) ON DELETE CASCADE,
  monto       numeric(10,2) NOT NULL,
  fecha       date DEFAULT CURRENT_DATE,
  notas       text DEFAULT '',
  created_at  timestamptz DEFAULT now()
);

-- Indices: solo los de PRIMARY KEY y vendedores.usuario. Sin triggers.


-- ─── VISTA (sin uso en el codigo; la reemplazo get_vendedor_productos) ────

CREATE VIEW public.vendedor_productos WITH (security_invoker = on) AS
  SELECT id, codigo, marca, talla, seccion, genero, imagenes, disponible, pendiente_llegada,
         (SELECT fp.precio_vendedor FROM public.factura_productos fp
          WHERE fp.producto_id = p.id ORDER BY fp.created_at DESC LIMIT 1) AS precio_venta
  FROM public.productos p;


-- ─── FUNCIONES (RPC). Requieren la extension pgcrypto en el esquema extensions ──

CREATE FUNCTION public.crear_vendedor(p_nombre text, p_telefono text, p_usuario text, p_pin text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'extensions'
AS $function$
DECLARE new_id UUID;
BEGIN
  INSERT INTO vendedores (nombre, telefono, usuario, pin_hash)
  VALUES (p_nombre, p_telefono, p_usuario, extensions.crypt(p_pin, extensions.gen_salt('bf')))
  RETURNING id INTO new_id;
  RETURN new_id;
END;
$function$;

-- (actualizar_pin_vendedor: ver el script 08, al final)

CREATE FUNCTION public.validar_vendedor(p_usuario text, p_pin text)
RETURNS TABLE(id uuid, nombre text) LANGUAGE sql SECURITY DEFINER SET search_path TO 'public', 'extensions'
AS $function$
  SELECT id, nombre
  FROM vendedores
  WHERE usuario = p_usuario
    AND pin_hash = extensions.crypt(p_pin, pin_hash)
    AND activo = true;
$function$;

-- precio_venta = precio_interno del producto o, si no tiene, el precio_vendedor de su ultima compra
CREATE FUNCTION public.get_vendedor_productos()
RETURNS TABLE(id uuid, codigo text, marca text, descripcion text, talla text, seccion text, genero text,
              imagenes text[], disponible boolean, pendiente_llegada boolean, precio_venta numeric)
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT p.id, p.codigo, p.marca, p.descripcion, p.talla, p.seccion, p.genero, p.imagenes,
         p.disponible, p.pendiente_llegada,
         COALESCE(p.precio_interno,
                  (SELECT fp.precio_vendedor FROM factura_productos fp
                   WHERE fp.producto_id = p.id ORDER BY fp.created_at DESC LIMIT 1)) AS precio_venta
  FROM productos p
  ORDER BY p.codigo;
$function$;

-- Postgres da EXECUTE a todos por defecto: se quita en las dos que son solo del admin
REVOKE EXECUTE ON FUNCTION public.crear_vendedor(text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.crear_vendedor(text, text, text, text)  TO authenticated;
GRANT EXECUTE ON FUNCTION public.validar_vendedor(text, text)            TO anon;
GRANT EXECUTE ON FUNCTION public.get_vendedor_productos()                TO anon;


-- ─── RLS Y POLITICAS ──────────────────────────────────────────────────────

ALTER TABLE public.config            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.productos         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proveedores       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cajas             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturas          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.factura_productos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clientes          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendedores        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ventas            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.abonos            ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Config publica (claves publicas)" ON public.config FOR SELECT TO anon
  USING (clave IN ('secciones', 'marcas', 'nombre', 'subtitulo', 'footer_texto', 'whatsapp'));
CREATE POLICY "Admin modifica config" ON public.config FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE POLICY "Lectura publica" ON public.productos FOR SELECT USING (disponible = true);
CREATE POLICY "Admin lee todo"  ON public.productos FOR SELECT TO authenticated USING (true);
CREATE POLICY "Admin inserta"   ON public.productos FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Admin actualiza" ON public.productos FOR UPDATE TO authenticated USING (true);
CREATE POLICY "Admin elimina"   ON public.productos FOR DELETE TO authenticated USING (true);

CREATE POLICY auth_all_proveedores       ON public.proveedores       FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY auth_all_cajas             ON public.cajas             FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY auth_all_facturas          ON public.facturas          FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY auth_all_factura_productos ON public.factura_productos FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY auth_all_clientes          ON public.clientes          FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY auth_all_vendedores        ON public.vendedores        FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY auth_all_ventas            ON public.ventas            FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY auth_all_abonos            ON public.abonos            FOR ALL TO authenticated USING (true) WITH CHECK (true);


-- ─── PERMISOS ─────────────────────────────────────────────────────────────

GRANT ALL ON public.config, public.productos, public.proveedores, public.cajas, public.facturas,
             public.factura_productos, public.clientes, public.vendedores, public.ventas, public.abonos
  TO authenticated;

GRANT TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
  ON public.config, public.productos, public.proveedores, public.cajas, public.facturas,
     public.factura_productos, public.clientes, public.vendedores, public.ventas, public.abonos,
     public.vendedor_productos
  TO service_role;

-- El publico solo lee config y estas columnas de productos (RLS filtra las filas).
-- Nunca agregar costos, ganancias, precio_interno ni propietario.
GRANT SELECT ON public.config TO anon;
GRANT SELECT (id, seccion, marca, talla, codigo, descripcion, genero,
              precio, imagenes, disponible, created_at)
  ON public.productos TO anon;


-- ═══ CAJA RAPIDA (script 04) ═══════════════════════════════════════════════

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


-- ─── STORAGE ──────────────────────────────────────────────────────────────
-- Bucket publico, sin limite de tamano ni de tipo de archivo

INSERT INTO storage.buckets (id, name, public)
VALUES ('imagenes-productos', 'imagenes-productos', true)
ON CONFLICT DO NOTHING;

CREATE POLICY "Imagenes publicas"    ON storage.objects FOR SELECT USING (bucket_id = 'imagenes-productos');
CREATE POLICY "Admin sube imagenes"  ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'imagenes-productos');
CREATE POLICY "Admin borra imagenes" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'imagenes-productos');

COMMIT;

-- ═══ ELIMINAR VENTA (script 07) ═══════════════════════════════════════════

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


-- ═══ ACCESO DE VENDEDORAS (script 08) ═════════════════════════════════════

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
