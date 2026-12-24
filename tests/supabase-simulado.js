// Supabase simulado a nivel de red. Las paginas usan su supabase-js real, pero cada
// peticion a *.supabase.co se responde aqui, en memoria. Nada llega a produccion.
// Las columnas validas se leen de sql/esquema_actual.sql: si el codigo manda un campo
// que no existe, la prueba falla igual que fallaria la base real.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const base = require('@playwright/test');

const COLUMNAS_PUBLICAS = ['id', 'seccion', 'marca', 'talla', 'codigo', 'descripcion', 'genero', 'precio', 'imagenes', 'disponible', 'created_at'];
const CLAVES_PUBLICAS = ['secciones', 'marcas', 'nombre', 'subtitulo', 'footer_texto', 'whatsapp'];
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

// Credenciales inventadas, solo existen en estas pruebas
const ADMIN = { correo: 'prueba@ejemplo.test', clave: 'clave-de-prueba' };

const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');

const ESQUEMA = (() => {
  // esquema_actual.sql + lo que agreguen los scripts pendientes
  const dir = path.join(__dirname, '../sql/pendientes');
  const sql = [path.join(__dirname, '../sql/esquema_actual.sql'), ...fs.readdirSync(dir).map(f => path.join(dir, f))]
    .map(f => fs.readFileSync(f, 'utf8').replace(/\r/g, '')).join('\n');
  const tablas = {};
  for (const [, tabla, cuerpo] of sql.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?public\.(\w+) \(([\s\S]*?)\n\);/g)) {
    tablas[tabla] = [...cuerpo.matchAll(/^  (\w+) .*$/gm)]
      .filter(([linea, col]) => col !== 'CONSTRAINT' && !linea.includes('GENERATED ALWAYS'))
      .map(([, col]) => col);
  }
  for (const [, tabla, col] of sql.matchAll(/ALTER TABLE public\.(\w+) ADD COLUMN IF NOT EXISTS (\w+)/g)) {
    if (!tablas[tabla].includes(col)) tablas[tabla].push(col);
  }
  return tablas;
})();

function datosIniciales() {
  const config = {
    secciones: JSON.stringify([['dama', 'Dama'], ['caballero', 'Caballero'], ['perfumes', 'Perfumes'], ['otras', 'Otras Marcas'], ['ofertas', 'Ofertas']].map(([i, label]) => ({ id: i, label }))),
    marcas: JSON.stringify(['Nike', 'Adidas']), // incompleta a proposito: Puma debe salir igual en el filtro
    nombre: 'Tienda de Prueba', subtitulo: 'Calzado', footer_texto: 'Pie', whatsapp: '50200000000',
    tipo_cambio: '7.92', porc_ganancia: '40', ganancia_zapatos: '120', ganancia_perfumes: '60', ganancia_otras: '45'
  };
  const prod = (n, o) => ({ id: id(n), talla: '', descripcion: '', genero: '', precio: '', imagenes: [], disponible: true, pendiente_llegada: false, existencias: 1, precio_interno: 777, propietario: null, costo_directo: null, ganancia_directa: null, ganancia_raul: null, ganancia_miriam: null, ganancia_vendedor: null, created_at: '2026-12-0' + n + 'T12:00:00Z', ...o });
  const venta = (n, o) => ({ id: id(n), producto_id: null, factura_producto_id: null, cliente_id: id(30), cliente_nombre: 'Cliente Uno', cliente_telefono: '5555', vendedor_id: id(20), vendedora: 'Ana', propietario: 'Miriam', seccion: 'dama', imagen: '', monto_total: 400, ganancia_mia: 100, ganancia_vendedor: 0, comision_pagada: false, comision_pagada_fecha: null, fecha_venta: '2026-11-01', notas: '', created_at: '2026-11-01T12:00:00Z', ...o });
  return {
    config: Object.entries(config).map(([clave, valor]) => ({ clave, valor })),
    productos: [
      prod(1, { seccion: 'dama', marca: 'Puma', talla: '37', codigo: 'D1', existencias: 2, propietario: 'Miriam', costo_directo: 300, ganancia_directa: 100 }),
      prod(2, { seccion: 'caballero', marca: 'Adidas', talla: '41', codigo: 'C1', precio: 'Q. 350.00' }),
      prod(3, { seccion: 'perfumes', marca: '', talla: '100ml', codigo: 'P1', genero: 'Dama' }),
      prod(4, { seccion: 'dama', marca: 'Nike', talla: '38', codigo: 'OCULTO', disponible: false })
    ],
    proveedores: [{ id: id(10), nombre: 'Adidas' }],
    cajas: [{ id: id(11), nombre: 'Caja 1', fecha: '2026-12-01', flete_dolares: 175, tipo_cambio: 7.92, total_productos: 10, notas: '' }],
    facturas: [{ id: id(12), caja_id: id(11), numero: 'F1', proveedor_id: id(10), propietario: 'Miriam', total_impuesto: 0, total_factura: 0, cantidad_productos: 0 }],
    factura_productos: [{ id: id(13), factura_id: id(12), codigo: 'C1', nombre: '', producto_id: id(2), precio_dolares: 30, impuesto_dolares: 0, precio_venta: 500, precio_vendedor: 590, ganancia_mia: 140, costo_quetzales: 360 }],
    vendedores: [{ id: id(20), nombre: 'Ana', usuario: 'ana', telefono: '', activo: true, pin: '1234' }, { id: id(21), nombre: 'Bea', usuario: 'bea', telefono: '', activo: false, pin: '1111' }],
    clientes: [{ id: id(30), nombre: 'Cliente Uno', telefono: '5555' }],
    ventas: [
      venta(40, { codigo: 'EN-CERO', descripcion: 'Puma 38' }),
      venta(41, { codigo: 'INACTIVA', descripcion: 'Nike 39', vendedor_id: id(21), vendedora: 'Bea', ganancia_vendedor: 70 })
    ],
    abonos: [],
    importaciones: [],
    productos_memoria: []
  };
}

async function simular(context) {
  const db = { t: datosIniciales(), escrituras: [], lecturasAnon: [], archivos: [], borrados: [], guardadas: [], fallarGuardado: false, sesiones: {} };
  db.t.cajas.push({ id: id(14), nombre: 'caja #1 vieja', fecha: '2026-01-01', flete_dolares: 175, tipo_cambio: 7.92, total_productos: 1, notas: '' });
  db.t.ventas.push({ ...db.t.ventas[0], id: id(42), codigo: 'JR4944', seccion: 'caballero', vendedora: '', vendedor_id: null, descripcion: 'Adidas 40' });

  // Relaciones que el codigo pide embebidas en el select
  function embeber(tabla, fila) {
    const r = { ...fila }, t = db.t;
    if (tabla === 'ventas') r.abonos = t.abonos.filter(a => a.venta_id === r.id);
    if (tabla === 'factura_productos') r.factura = t.facturas.find(f => f.id === r.factura_id) || null;
    if (tabla === 'facturas') {
      r.factura_productos = t.factura_productos.filter(x => x.factura_id === r.id);
      r.proveedor = t.proveedores.find(p => p.id === r.proveedor_id) || null;
    }
    if (tabla === 'cajas') {
      r.flete_por_producto = r.total_productos > 0 ? r.flete_dolares * r.tipo_cambio / r.total_productos : 0;
      r.facturas = t.facturas.filter(f => f.caja_id === r.id).map(f => embeber('facturas', f));
    }
    return r;
  }

  // Mismo resultado que la funcion SQL (la de verdad se ensaya aparte, en Postgres)
  function guardarCaja({ p_importacion, p_datos }, responde) {
    const b = db.t.importaciones.find(x => x.id === p_importacion);
    if (db.fallarGuardado) return responde(400, { code: '23514', message: 'fallo simulado' });
    if (!b || b.estado !== 'borrador') return responde(400, { code: 'P0001', message: 'Esta caja ya estaba guardada' });
    const revisa = (tabla, fila, aparte = []) => { const x = Object.keys(fila).find(c => !ESQUEMA[tabla].includes(c) && !aparte.includes(c)); if (x) throw new Error(`campo desconocido ${tabla}.${x}`); };
    const ids = {}, cajaId = crypto.randomUUID();
    db.guardadas.push(p_datos);
    revisa('cajas', p_datos.caja);
    db.t.cajas.push({ id: cajaId, ...p_datos.caja, total_productos: p_datos.facturas.reduce((s, f) => s + f.lineas.length, 0) });
    p_datos.productos.forEach(({ clave, ...p }) => { revisa('productos', p); ids[clave] = crypto.randomUUID(); db.t.productos.push({ id: ids[clave], created_at: new Date().toISOString(), ...p }); });
    p_datos.facturas.forEach(({ lineas, proveedor, ...f }) => {
      const facturaId = crypto.randomUUID(); revisa('facturas', f);
      db.t.facturas.push({ id: facturaId, caja_id: cajaId, ...f });
      lineas.forEach(({ producto, ...l }) => { revisa('factura_productos', l); db.t.factura_productos.push({ id: crypto.randomUUID(), factura_id: facturaId, producto_id: ids[producto], ...l }); });
    });
    p_datos.memoria.forEach(m => { revisa('productos_memoria', m); db.t.productos_memoria = db.t.productos_memoria.filter(x => x.codigo !== m.codigo).concat(m); });
    b.estado = 'guardada';
    return responde(200, cajaId);
  }

  // Igual que la funcion SQL eliminar_venta (la de verdad se ensaya aparte, en Postgres)
  function eliminarVenta({ p_venta, p_regresar }, responde) {
    const t = db.t, v = t.ventas.find(x => x.id === p_venta);
    if (!v) return responde(400, { code: 'P0001', message: 'Esta venta ya no existe' });
    let accion = 'eliminada';
    if (p_regresar) {
      let p = t.productos.find(x => x.id === (v.producto_id || (v.producto_copia || {}).id));
      if (p) { p.existencias++; accion = 'sumado'; }
      else {
        accion = v.producto_copia ? 'creado' : 'borrador';
        const [marca, ...talla] = v.descripcion.split(' ');
        p = v.producto_copia ? { ...v.producto_copia, existencias: 1 }
          : { id: crypto.randomUUID(), seccion: v.seccion, marca, talla: talla.join(' '), codigo: v.codigo, descripcion: '', genero: '', precio: String(v.monto_total), precio_interno: v.monto_total, propietario: v.propietario, imagenes: v.imagen ? [v.imagen] : [], disponible: false, pendiente_llegada: false, existencias: 1, created_at: new Date().toISOString() };
        t.productos.push(p);
      }
      t.factura_productos.filter(f => f.id === v.factura_producto_id && !f.producto_id).forEach(f => { f.producto_id = p.id; });
    }
    t.ventas = t.ventas.filter(x => x !== v);
    t.abonos = t.abonos.filter(a => a.venta_id !== p_venta);
    return responde(200, accion);
  }

  // Tiendas: Puma solo tiene algunas vistas, como en la realidad
  await context.route(/https:\/\/(images\.puma\.com|assets\.adidas\.com|nb\.scene7\.com)\//, r => {
    const hay = !/images\.puma\.com/.test(r.request().url()) || /\/(sv0[1-4]|bv|mod01)\//.test(r.request().url());
    return r.fulfill({ status: hay ? 200 : 404, headers: { 'access-control-allow-origin': '*' }, contentType: 'image/png', body: PNG }); // el 404 de Puma trae una imagen de relleno
  });

  await context.route(/https:\/\/\w+\.supabase\.co\//, async route => {
    const req = route.request(), url = new URL(req.url()), metodo = req.method();
    const responde = (status, cuerpo) => route.fulfill({
      status, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' },
      contentType: 'application/json', body: cuerpo === undefined ? '' : JSON.stringify(cuerpo)
    });
    const denegado = () => responde(401, { code: '42501', message: 'permission denied' });
    if (metodo === 'OPTIONS') return responde(200);
    const esAdmin = (req.headers().authorization || '').includes('sesion-de-prueba');

    // ── Auth ──
    if (url.pathname === '/auth/v1/token') {
      const { email, password } = req.postDataJSON();
      if (email !== ADMIN.correo || password !== ADMIN.clave) return responde(400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
      const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
      const exp = 4102444800; // anio 2100
      return responde(200, { access_token: b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ sub: id(99), role: 'authenticated', exp }) + '.sesion-de-prueba', token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'r', user: { id: id(99), email, aud: 'authenticated', role: 'authenticated' } });
    }
    if (url.pathname.startsWith('/auth/v1/')) return responde(200, {});

    // ── Storage ──
    if (url.pathname.startsWith('/storage/v1/object/public/')) return route.fulfill({ status: 200, contentType: 'image/png', body: PNG });
    if (url.pathname.startsWith('/storage/v1/object/')) {
      if (!esAdmin) return denegado();
      const nombre = url.pathname.split('/').pop();
      if (metodo === 'POST') { db.archivos.push(nombre); return responde(200, { Id: crypto.randomUUID(), Key: 'imagenes-productos/' + nombre }); }
      if (metodo === 'DELETE') db.borrados.push(...((req.postDataJSON() || {}).prefixes || []));
      return responde(200, []);
    }

    // ── Funciones (RPC) ──
    const ruta = url.pathname.replace('/rest/v1/', '');
    if (ruta.startsWith('rpc/')) {
      const fn = ruta.slice(4), a = req.postDataJSON() || {};
      if (fn === 'entrar_vendedor') { // el tiempo de bloqueo se ensaya aparte, en Postgres
        const v = db.t.vendedores.find(x => x.usuario === a.p_usuario && x.activo);
        if (!v) return responde(200, { estado: 'incorrecto' });
        v.fallos = v.fallos || 0;
        if (v.fallos < 5 && v.pin !== a.p_pin) v.fallos++;
        if (v.fallos >= 5) return responde(200, { estado: 'bloqueado', minutos: 15 });
        if (v.pin !== a.p_pin) return responde(200, { estado: 'incorrecto' });
        v.fallos = 0;
        const token = crypto.randomUUID(); db.sesiones[token] = v.id;
        return responde(200, { estado: 'ok', token, id: v.id, nombre: v.nombre });
      }
      if (fn === 'productos_vendedor' && !db.t.vendedores.some(v => v.activo && v.id === db.sesiones[a.p_token])) return responde(400, { code: 'P0001', message: 'sesion_vencida' });
      if (fn === 'productos_vendedor') return responde(200, db.t.productos.map(p => ({ id: p.id, codigo: p.codigo, marca: p.marca, descripcion: p.descripcion, talla: p.talla, seccion: p.seccion, genero: p.genero, imagenes: p.imagenes, disponible: p.disponible, pendiente_llegada: p.pendiente_llegada, precio_venta: p.precio_interno })));
      if (!esAdmin) return denegado();
      if (fn === 'crear_vendedor') { const v = { id: crypto.randomUUID(), nombre: a.p_nombre, telefono: a.p_telefono, usuario: a.p_usuario, pin: a.p_pin, activo: true }; db.t.vendedores.push(v); return responde(200, v.id); }
      if (fn === 'guardar_caja_importada') return guardarCaja(a, responde);
      if (fn === 'eliminar_venta') return eliminarVenta(a, responde);
      return responde(404, { message: 'funcion no simulada: ' + fn });
    }

    // ── Tablas ──
    const tabla = ruta, columnas = ESQUEMA[tabla];
    if (!columnas || !db.t[tabla]) return responde(404, { message: 'tabla inexistente: ' + tabla });
    const select = (url.searchParams.get('select') || '*').replace(/\s/g, '');
    let filas = db.t[tabla];
    for (const [col, v] of url.searchParams) {
      if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(col)) continue;
      if (v.startsWith('eq.')) filas = filas.filter(f => String(f[col]) === v.slice(3));
      else if (v.startsWith('in.(')) { const lista = v.slice(4, -1).split(',').map(x => x.replace(/^"|"$/g, '')); filas = filas.filter(f => lista.includes(String(f[col]))); }
      else return responde(400, { message: 'filtro no simulado: ' + col + '=' + v });
    }

    // Permisos del publico, con los tres scripts de seguridad aplicados
    if (!esAdmin) {
      db.lecturasAnon.push({ metodo, tabla, select });
      if (metodo !== 'GET' || !['productos', 'config'].includes(tabla)) return denegado();
      if (tabla === 'productos') {
        if (select.split(',').some(c => !COLUMNAS_PUBLICAS.includes(c))) return denegado();
        filas = filas.filter(f => f.disponible);
      } else filas = filas.filter(f => CLAVES_PUBLICAS.includes(f.clave));
    }

    if (metodo !== 'GET') {
      const cuerpo = metodo === 'DELETE' ? null : req.postDataJSON();
      const datos = Array.isArray(cuerpo) ? cuerpo[0] : cuerpo;
      const ajena = datos && Object.keys(datos).find(c => !columnas.includes(c));
      if (ajena) return responde(400, { code: 'PGRST204', message: `la columna ${tabla}.${ajena} no existe o no se puede escribir` });
      if (tabla === 'productos' && datos && datos.seccion !== undefined && !/^[a-z0-9_]+$/.test(datos.seccion)) return responde(400, { code: '23514', message: 'productos_seccion_check' });
      db.escrituras.push({ metodo, tabla, datos });
      if (metodo === 'POST') {
        const clave = url.searchParams.get('on_conflict'), previa = clave && db.t[tabla].find(f => f[clave] === datos[clave]);
        if (previa) { Object.assign(previa, datos); filas = [previa]; }
        else { const f = { ...(columnas.includes('id') ? { id: crypto.randomUUID() } : {}), created_at: new Date().toISOString(), ...(tabla === 'importaciones' ? { version: 1, estado: 'borrador' } : {}), ...datos }; db.t[tabla].push(f); filas = [f]; }
      } else if (metodo === 'PATCH') filas.forEach(f => Object.assign(f, datos));
      else if (metodo === 'DELETE') {
        db.t[tabla] = db.t[tabla].filter(f => !filas.includes(f));
        // ON DELETE SET NULL: la venta y la compra quedan sin producto
        if (tabla === 'productos') for (const o of [...db.t.ventas, ...db.t.factura_productos]) if (filas.some(f => f.id === o.producto_id)) o.producto_id = null;
      }
      if (!(req.headers().prefer || '').includes('return=representation')) return responde(metodo === 'POST' ? 201 : 204);
    }

    // order=col.desc,otra.asc como PostgREST (sin orden, las filas salen en el orden en que se crearon)
    const orden = url.searchParams.get('order');
    if (orden && metodo === 'GET') {
      const claves = orden.split(',').map(o => { const [c, dir] = o.split('.'); return [c, dir === 'desc' ? -1 : 1]; });
      filas = [...filas].sort((a, b) => { for (const [c, d] of claves) { if (a[c] < b[c]) return -d; if (a[c] > b[c]) return d; } return 0; });
    }
    const limite = url.searchParams.get('limit');
    if (limite) filas = filas.slice(0, +limite);
    const salida = filas.map(f => select === '*' || select.includes('(') ? embeber(tabla, f) : Object.fromEntries(select.split(',').map(c => [c, f[c]])));
    if ((req.headers().accept || '').includes('vnd.pgrst.object')) return salida.length === 1 ? responde(200, salida[0]) : responde(406, { code: 'PGRST116', message: 'se esperaba 1 fila' });
    return responde(200, salida);
  });
  await context.route('https://placehold.co/**', r => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));

  db.ultima = (tabla, metodo) => db.escrituras.filter(e => e.tabla === tabla && e.metodo === metodo).map(e => e.datos).pop();
  return db;
}

// `db` = base simulada. Ademas, toda prueba falla si la pagina lanza un error de JavaScript.
const test = base.test.extend({
  db: [async ({ context, page }, use) => {
    const errores = [];
    page.on('pageerror', e => errores.push(e.message));
    const db = await simular(context);
    await use(db);
    base.expect(errores, 'errores de JavaScript en la pagina').toEqual([]);
  }, { auto: true }]
});

module.exports = { test, expect: base.expect, ADMIN, PNG, COLUMNAS_PUBLICAS };
