const { test, expect, ADMIN, PNG } = require('./supabase-simulado');

// 20:55 en Guatemala = 02:55 del dia siguiente en UTC: la hora en que fallaba la fecha
const HOY = '2026-12-19';
const AHORA = '2026-12-20T02:55:00Z';

async function entrar(page, seccion) {
  await page.clock.setFixedTime(new Date(AHORA));
  await page.goto('/admin.html');
  await page.locator('#emailInput').fill(ADMIN.correo);
  await page.locator('#passwordInput').fill(ADMIN.clave);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.locator('.home-card', { has: page.locator('.home-card-title', { hasText: new RegExp('^' + seccion + '$') }) }).click();
}
const tarjeta = (page, codigo) => page.locator('.admin-card', { hasText: 'Cod: ' + codigo });
const venta = (page, codigo) => page.locator('#ventasList .compras-card', { hasText: 'Cod: ' + codigo });
const boton = (page, modal, texto) => page.locator(modal).getByRole('button', { name: texto });

async function vender(page, codigo) {
  await tarjeta(page, codigo).getByRole('button', { name: 'Vendido' }).click();
  await expect(page.locator('#ventaModal')).toHaveClass(/open/);
}
async function editarVenta(page, codigo) {
  await venta(page, codigo).locator('.compras-card-head').click();
  await venta(page, codigo).getByRole('button', { name: 'Editar' }).click();
  await expect(page.locator('#ventaModal')).toHaveClass(/open/);
}

test('inicio de sesion: rechaza clave incorrecta y acepta la correcta', async ({ page }) => {
  await page.goto('/admin.html');
  await page.locator('#emailInput').fill(ADMIN.correo);
  await page.locator('#passwordInput').fill('incorrecta');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.locator('#loginError')).toBeVisible();
  await page.locator('#passwordInput').fill(ADMIN.clave);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.locator('#loginScreen')).toBeHidden();
  await expect(page.locator('.home-card')).toHaveCount(8);
});

test('venta con cliente nuevo, comision cambiada a mano, abono y fecha local', async ({ page, db }) => {
  await entrar(page, 'Mis productos');
  await vender(page, 'D1');
  await expect(page.locator('#vtFecha')).toHaveValue(HOY);
  await expect(page.locator('#vtGananciaVendedor')).toBeHidden();

  await page.locator('#vtClienteId').selectOption('__nuevo__');
  await page.locator('#vtCliente').fill('Clienta Nueva');
  await page.locator('#vtVendedorId').selectOption({ label: 'Ana' });
  await expect(page.locator('#vtGananciaVendedor')).toHaveValue('120'); // monto fijo de la configuracion
  await page.locator('#vtGananciaVendedor').fill('130');
  await page.locator('#vtAbonoInicial').fill('150');
  await boton(page, '#ventaModal', 'Registrar venta').click();
  await expect(page.locator('#ventaModal')).not.toHaveClass(/open/);

  expect(db.ultima('ventas', 'POST')).toMatchObject({ cliente_nombre: 'Clienta Nueva', vendedora: 'Ana', ganancia_vendedor: 130, ganancia_mia: 100, monto_total: 400, fecha_venta: HOY });
  expect(db.ultima('abonos', 'POST')).toMatchObject({ monto: 150, fecha: HOY });
  expect(db.t.productos.find(p => p.codigo === 'D1').existencias).toBe(1);
});

test('producto de Compras sugiere su comision y la ultima unidad sale del catalogo', async ({ page, db }) => {
  await entrar(page, 'Mis productos');
  await vender(page, 'C1');
  await page.locator('#vtClienteId').selectOption({ label: 'Cliente Uno (5555)' });
  await page.locator('#vtVendedorId').selectOption({ label: 'Ana' });
  await expect(page.locator('#vtGananciaVendedor')).toHaveValue('90'); // 590 - 500
  await page.locator('#vtMontoTotal').fill('500');
  await boton(page, '#ventaModal', 'Registrar venta').click();
  await expect(tarjeta(page, 'C1')).toHaveCount(0);
  expect(db.ultima('ventas', 'POST')).toMatchObject({ ganancia_vendedor: 90, propietario: 'Miriam' });
  expect(db.t.productos.some(p => p.codigo === 'C1')).toBe(false);
});

test('costo en la tarjeta: el de la compra, el escrito a mano o sin registrar', async ({ page, db }) => {
  await entrar(page, 'Mis productos');
  const costo = codigo => tarjeta(page, codigo).locator('.admin-card-costo');
  await expect(costo('C1')).toHaveText('Costo: Q360.00');
  await expect(costo('D1')).toHaveText('Costo: Q300.00');
  await expect(costo('P1')).toHaveText('Costo: sin registrar');
  db.t.factura_productos[0].costo_quetzales = 345.5; // se corrigio en Compras: al volver sale el nuevo
  await page.locator('.tab', { hasText: 'Cobros' }).click();
  await page.locator('.tab', { hasText: 'Productos' }).click();
  await expect(costo('C1')).toHaveText('Costo: Q345.50');
});

test('vender a costo: pone el costo como monto, sin comision y con ganancia 0', async ({ page, db }) => {
  await entrar(page, 'Mis productos');
  await vender(page, 'C1');
  await page.locator('#vtClienteId').selectOption({ index: 1 });
  await page.locator('#vtMontoTotal').fill('500');
  await page.locator('#vtVendedorId').selectOption({ label: 'Ana' });
  await page.locator('#vtCostoBtn').click();
  await expect(page.locator('#vtMontoTotal')).toHaveValue('360.00');
  await expect(page.locator('#vtVendedorId')).toHaveValue('');
  await page.locator('#vtCostoBtn').click(); // se arrepiente: vuelve lo que habia
  await expect(page.locator('#vtMontoTotal')).toHaveValue('500');
  await page.locator('#vtCostoBtn').click();
  await expect(page.locator('#ventaCalcInfo')).toContainText('ganancia: Q0.00');
  await boton(page, '#ventaModal', 'Registrar venta').click();
  await expect(page.locator('#ventaModal')).not.toHaveClass(/open/);
  expect(db.ultima('ventas', 'POST')).toMatchObject({ monto_total: 360, ganancia_mia: 0, ganancia_vendedor: 0, vendedora: '' });
});

test('vender a costo: redondear el monto deja solo esa diferencia de ganancia, y la siguiente venta es normal', async ({ page, db }) => {
  await entrar(page, 'Mis productos');
  await vender(page, 'D1');
  await page.locator('#vtClienteId').selectOption({ index: 1 });
  await page.locator('#vtCostoBtn').click();
  await page.locator('#vtMontoTotal').fill('305');
  await boton(page, '#ventaModal', 'Registrar venta').click();
  await expect(page.locator('#ventaModal')).not.toHaveClass(/open/);
  expect(db.ultima('ventas', 'POST')).toMatchObject({ monto_total: 305, ganancia_mia: 5 });
  await vender(page, 'D1');
  await expect(page.locator('#vtMontoTotal')).toHaveValue('400');
  await page.locator('#vtClienteId').selectOption({ index: 1 });
  await boton(page, '#ventaModal', 'Registrar venta').click();
  await expect(page.locator('#ventaModal')).not.toHaveClass(/open/);
  expect(db.ultima('ventas', 'POST')).toMatchObject({ monto_total: 400, ganancia_mia: 100 });
});

test('vender a costo no sale si no hay costo ni al editar una venta', async ({ page }) => {
  await entrar(page, 'Mis productos');
  await vender(page, 'P1');
  await expect(page.locator('#vtCostoBtn')).toBeHidden();
  await boton(page, '#ventaModal', 'Cancelar').click();
  await page.locator('.tab', { hasText: 'Cobros' }).click();
  await editarVenta(page, 'EN-CERO');
  await expect(page.locator('#vtCostoBtn')).toBeHidden();
});

test('editar una venta muestra su costo: el de la compra, el escrito a mano o sin registrar', async ({ page }) => {
  await entrar(page, 'Mis productos');
  for (const codigo of ['C1', 'D1']) {
    await vender(page, codigo);
    await expect(page.locator('#vtCostoInfo')).toBeHidden();
    await page.locator('#vtClienteId').selectOption({ index: 1 });
    await page.locator('#vtMontoTotal').fill('500');
    await boton(page, '#ventaModal', 'Registrar venta').click();
    await expect(page.locator('#ventaModal')).not.toHaveClass(/open/);
  }
  await page.locator('.tab', { hasText: 'Cobros' }).click();
  for (const [codigo, texto] of [['C1', 'Costo: Q360.00'], ['D1', 'Costo: Q300.00'], ['EN-CERO', 'Costo: sin registrar']]) {
    await editarVenta(page, codigo);
    await expect(page.locator('#vtCostoInfo')).toBeVisible();
    await expect(page.locator('#vtCostoInfo')).toHaveText(texto);
    await boton(page, '#ventaModal', 'Cancelar').click();
  }
});

async function venderYAbrirEliminar(page, codigo) {
  await entrar(page, 'Mis productos');
  await vender(page, codigo);
  await page.locator('#vtClienteId').selectOption({ index: 1 });
  await page.locator('#vtMontoTotal').fill('500');
  await page.locator('#vtAbonoInicial').fill('50');
  await boton(page, '#ventaModal', 'Registrar venta').click();
  await expect(page.locator('#ventaModal')).not.toHaveClass(/open/);
  await page.locator('.tab', { hasText: 'Cobros' }).click();
  await abrirEliminar(page, codigo);
  await expect(page.locator('#confirmMsg')).toContainText('Q50.00');
}
async function abrirEliminar(page, codigo) {
  await venta(page, codigo).locator('.compras-card-head').click();
  await venta(page, codigo).getByRole('button', { name: 'Eliminar venta' }).click();
}

test('eliminar venta: la ultima unidad regresa igual al catalogo y ligada a su compra', async ({ page, db }) => {
  const antes = { ...db.t.productos.find(p => p.codigo === 'C1') };
  await venderYAbrirEliminar(page, 'C1');
  expect(db.t.productos.some(p => p.codigo === 'C1')).toBe(false);
  await page.locator('#confirmOkBtn').click();
  await expect(page.locator('#toast')).toContainText('regresó al catálogo');
  await expect(venta(page, 'C1')).toHaveCount(0);
  expect(db.t.productos.find(p => p.codigo === 'C1')).toEqual(antes);
  expect(db.t.factura_productos[0].producto_id).toBe(antes.id);
  expect(db.t.abonos).toEqual([]);
  await page.locator('.tab', { hasText: 'Productos' }).click();
  await expect(tarjeta(page, 'C1')).toBeVisible();
});

test('eliminar venta: si quedaban unidades, solo suma una', async ({ page, db }) => {
  await venderYAbrirEliminar(page, 'D1');
  await page.locator('#confirmOkBtn').click();
  await expect(page.locator('#toast')).toContainText('regresó al catálogo');
  expect(db.t.productos.filter(p => p.codigo === 'D1').map(p => p.existencias)).toEqual([2]);
});

test('eliminar venta: "solo eliminar" no toca el catalogo y cancelar no hace nada', async ({ page, db }) => {
  await venderYAbrirEliminar(page, 'C1');
  await page.locator('#confirmOverlay').getByRole('button', { name: 'Cancelar' }).click();
  expect(db.t.ventas.some(v => v.codigo === 'C1')).toBe(true);
  await venta(page, 'C1').getByRole('button', { name: 'Eliminar venta' }).click();
  await page.locator('#confirmOtraBtn').click();
  await expect(venta(page, 'C1')).toHaveCount(0);
  expect(db.t.productos.some(p => p.codigo === 'C1')).toBe(false);
});

test('eliminar venta antigua sin copia: el producto regresa oculto para revisarlo', async ({ page, db }) => {
  await entrar(page, 'Cobros');
  await abrirEliminar(page, 'EN-CERO');
  await page.locator('#confirmOkBtn').click();
  await expect(page.locator('#toast')).toContainText('oculto');
  expect(db.t.productos.find(p => p.codigo === 'EN-CERO')).toMatchObject({ marca: 'Puma', talla: '38', disponible: false, existencias: 1 });
});

test('venta sin vendedora guarda comision 0', async ({ page, db }) => {
  await entrar(page, 'Mis productos');
  await vender(page, 'D1');
  await page.locator('#vtClienteId').selectOption({ index: 1 });
  await boton(page, '#ventaModal', 'Registrar venta').click();
  await expect(page.locator('#ventaModal')).not.toHaveClass(/open/);
  expect(db.ultima('ventas', 'POST')).toMatchObject({ ganancia_vendedor: 0, vendedor_id: null, vendedora: '' });
});

test('no deja guardar una comision vacia, negativa o mayor al monto', async ({ page, db }) => {
  await entrar(page, 'Mis productos');
  await vender(page, 'D1');
  await page.locator('#vtClienteId').selectOption({ index: 1 });
  await page.locator('#vtVendedorId').selectOption({ label: 'Ana' });
  for (const malo of ['', '-5', '401']) {
    await page.locator('#vtGananciaVendedor').fill(malo);
    await boton(page, '#ventaModal', 'Registrar venta').click();
    await expect(page.locator('#toast')).toContainText('comision');
  }
  expect(db.ultima('ventas', 'POST')).toBeUndefined();
  await page.locator('#vtGananciaVendedor').fill('0'); // cero a proposito si se permite
  await boton(page, '#ventaModal', 'Registrar venta').click();
  await expect(page.locator('#ventaModal')).not.toHaveClass(/open/);
  expect(db.ultima('ventas', 'POST').ganancia_vendedor).toBe(0);
});

test('venta antigua en Q0: corregir, cobrar, pagar comision y quedar bloqueada', async ({ page, db }) => {
  await entrar(page, 'Cobros');
  await editarVenta(page, 'EN-CERO');
  await expect(page.locator('#vtGananciaVendedor')).toHaveValue('0');
  await expect(page.locator('#vtComisionHint')).toContainText('Sugerida: Q120.00');
  await page.locator('#vtGananciaVendedor').fill('100');
  await boton(page, '#ventaModal', 'Guardar cambios').click();
  await expect(page.locator('#ventaModal')).not.toHaveClass(/open/);
  expect(db.ultima('ventas', 'PATCH').ganancia_vendedor).toBe(100);

  const fila = venta(page, 'EN-CERO');
  await fila.locator('.compras-card-head').click();
  await expect(fila.locator('input[type=date]')).toHaveValue(HOY);
  await fila.locator('input[type=number]').fill('400');
  await fila.getByRole('button', { name: 'Abono' }).click();
  await expect(fila.locator('.estado-badge').first()).toHaveText('Pagado');

  await page.locator('.tab', { hasText: 'Comisiones' }).click();
  const ana = page.locator('#comisionesList .compras-card', { hasText: 'Ana' });
  await ana.locator('.compras-card-head').click();
  await ana.getByRole('button', { name: 'Pagar' }).click();
  await page.locator('#confirmOkBtn').click();
  await expect(page.locator('#statComisionPagada')).toHaveText('Q100');
  expect(db.ultima('ventas', 'PATCH')).toEqual({ comision_pagada: true, comision_pagada_fecha: HOY });

  await page.locator('.tab', { hasText: 'Cobros' }).click();
  await editarVenta(page, 'EN-CERO');
  await expect(page.locator('#vtGananciaVendedor')).toBeDisabled();
  await expect(page.locator('#vtVendedorId')).toBeDisabled();
});

test('editar la venta de una vendedora inactiva conserva su nombre', async ({ page, db }) => {
  await entrar(page, 'Cobros');
  await editarVenta(page, 'INACTIVA');
  await expect(page.locator('#vtVendedorId option:checked')).toHaveText('Bea (inactiva)');
  await page.locator('#vtNotas').fill('nota');
  await boton(page, '#ventaModal', 'Guardar cambios').click();
  await expect(page.locator('#ventaModal')).not.toHaveClass(/open/);
  expect(db.t.ventas.find(v => v.codigo === 'INACTIVA')).toMatchObject({ vendedora: 'Bea', ganancia_vendedor: 70, notas: 'nota' });
});

test('filtros de productos: marca, estado y búsqueda por nombre sin tildes', async ({ page, db }) => {
  db.t.productos.push({ ...db.t.productos[2], id: '00000000-0000-4000-8000-0000000000f1', codigo: 'V1', marca: 'Versace', descripcion: 'Versace Eau Fraîche pour homme',
    talla: '100ml', genero: 'Caballero', disponible: false, pendiente_llegada: true });
  await entrar(page, 'Mis productos');
  const cards = page.locator('#adminGrid .admin-card'), marca = page.locator('#filterMarca'), codigos = async () => (await cards.allInnerTexts()).map(x => x.match(/Cod: (\S+)/)[1]).sort();
  await expect(cards).toHaveCount(5);
  // Las de config en su orden (Nike, Adidas), luego las que faltan en config, y los que no tienen marca
  await expect(marca.locator('option')).toHaveText(['Todas las marcas', 'Nike (1)', 'Adidas (1)', 'Puma (1)', 'Versace (1)', 'Sin marca (1)']);

  await page.locator('#filterSeccion').selectOption('dama');
  await expect(marca.locator('option')).toHaveText(['Todas las marcas', 'Nike (1)', 'Puma (1)']);
  await marca.selectOption('Puma');
  await expect(cards).toHaveCount(1);
  expect(await codigos()).toEqual(['D1']);
  await expect(page.locator('#filterCuenta')).toHaveText('1 de 5');
  await page.locator('#filterSeccion').selectOption('caballero'); // Puma no tiene caballero: vuelve a "Todas"
  await expect(marca).toHaveValue('');
  expect(await codigos()).toEqual(['C1']);
  await page.locator('#filterSeccion').selectOption('');
  await marca.selectOption('__sin__');
  expect(await codigos()).toEqual(['P1']);
  await marca.selectOption('');

  await page.locator('#adminSearch').fill('fraiche'); // sin tilde encuentra "Fraîche"
  expect(await codigos()).toEqual(['V1']);
  await page.locator('#adminSearch').fill('versace 100');
  expect(await codigos()).toEqual(['V1']);
  await page.locator('#adminSearch').fill('');
  await expect(page.locator('#filterCuenta')).toHaveText('');

  await page.locator('#filterDisp').selectOption('pendiente');
  expect(await codigos()).toEqual(['V1']);
  await page.locator('#filterDisp').selectOption('agotado');
  expect(await codigos()).toEqual(['OCULTO']);
  await page.locator('#filterDisp').selectOption('disponible');
  expect(await codigos()).toEqual(['C1', 'D1', 'P1']);
});

test('la rueda del mouse no cambia un campo de numero', async ({ page }, info) => {
  test.skip(info.project.name === 'celular', 'en el celular no hay rueda');
  await entrar(page, 'Compras');
  const tc = page.locator('#cfgTC');
  await expect(tc).toHaveValue('7.92');
  await tc.click();
  await expect(tc).toBeFocused();
  await page.mouse.wheel(0, -300);
  await page.mouse.wheel(0, 300);
  await page.mouse.wheel(0, 300);
  await expect(tc).toHaveValue('7.92');
  await expect(tc).not.toBeFocused(); // suelta el foco y la página se desplaza
});

test('crear producto con foto', async ({ page, db }) => {
  await entrar(page, 'Mis productos');
  await page.locator('#headerAddBtn').click();
  await page.locator('#fSeccion').selectOption('dama');
  await page.locator('#fMarca').selectOption('Nike');
  await page.locator('#fCodigo').fill('NUEVO1');
  await page.locator('#fPrecioInterno').fill('550');
  await page.locator('#imgInput').setInputFiles({ name: 'foto.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.locator('#imgPreviews img')).toHaveCount(1);
  await boton(page, '#productModal', 'Guardar').click();
  await expect(tarjeta(page, 'NUEVO1')).toBeVisible();
  expect(db.archivos).toHaveLength(1);
  const p = db.ultima('productos', 'POST');
  expect(p).toMatchObject({ codigo: 'NUEVO1', marca: 'Nike', precio_interno: 550, disponible: true });
  expect(p.imagenes[0]).toContain('/imagenes-productos/' + db.archivos[0]);
});

test('compras: caja con fecha local y calculo de precios', async ({ page, db }) => {
  await entrar(page, 'Compras');
  await page.getByRole('button', { name: 'Nueva caja' }).click();
  await expect(page.locator('#cajaFecha')).toHaveValue(HOY);
  await page.locator('#cajaNombre').fill('Caja 2');
  await boton(page, '#cajaModal', 'Guardar caja').click();
  await expect(page.locator('#cajasList')).toContainText('Caja 2');

  const caja = page.locator('#cajasList > .compras-card', { hasText: 'Caja 1' });
  await caja.getByRole('button', { name: 'Ver facturas' }).click();
  await caja.locator('.factura-card').getByRole('button', { name: 'Producto', exact: true }).click();
  await page.locator('#cpCodigo').fill('ZZ9');
  await page.locator('#cpPrecio').fill('50');
  // 50 x 7.92 + flete 138.60 = 534.60 | +40% = 748 | +120 = 868
  await expect(page.locator('#cpCostoQ')).toHaveText('Q534.60');
  await expect(page.locator('#cpPrecioVenta')).toHaveText('Q748');
  await expect(page.locator('#cpPrecioVendedor')).toHaveText('Q868');
  await boton(page, '#compraProductoModal', 'Guardar producto').click();
  await expect(page.locator('#compraProductoModal')).not.toHaveClass(/open/);
  expect(db.ultima('factura_productos', 'POST')).toMatchObject({ codigo: 'ZZ9', costo_quetzales: 534.6 });
  expect(db.ultima('productos', 'POST')).toMatchObject({ codigo: 'ZZ9', disponible: false, pendiente_llegada: true });
});

test('crear vendedora y que pueda entrar al portal', async ({ page }) => {
  await entrar(page, 'Vendedoras');
  await page.getByRole('button', { name: 'Nuevo vendedor' }).click();
  await page.locator('#vdNombre').fill('Carla');
  await page.locator('#vdUsuario').fill('carla');
  await page.locator('#vdPin').fill('4321');
  await boton(page, '#vendedorModal', 'Guardar vendedor').click();
  await expect(page.locator('#vendedoresList')).toContainText('Carla');
  await page.goto('/vendedor.html');
  await page.locator('#loginUsuario').fill('carla');
  await page.locator('#loginPin').fill('4321');
  await page.getByRole('button', { name: 'Ingresar' }).click();
  await expect(page.locator('#welcomeMsg')).toContainText('Carla');
});

test('seccion nueva: se crea solo con el nombre, acepta productos y sale en las tres paginas', async ({ page, db }) => {
  await entrar(page, 'Secciones y marcas');
  await page.locator('#newSeccionLabel').fill('Ropa de Niño');
  await page.locator('#newSeccionLabel ~ button').click();
  await expect(page.locator('#seccionesList')).toContainText('Ropa de Niño (ropa_de_nino)');
  await page.locator('#newSeccionLabel').fill('ROPA de niño');
  await page.locator('#newSeccionLabel ~ button').click();
  await expect(page.locator('#toast')).toContainText('ya existe');

  await page.locator('.tab', { hasText: 'Productos' }).click();
  await page.evaluate(() => openProductModal());
  await page.locator('#fSeccion').selectOption('ropa_de_nino');
  await page.locator('#fCodigo').fill('NINO1');
  await page.locator('#imgInput').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: PNG });
  await page.evaluate(() => saveProduct());
  await expect(tarjeta(page, 'NINO1')).toBeVisible();
  expect(db.ultima('productos', 'POST').seccion).toBe('ropa_de_nino');

  await page.locator('.tab', { hasText: 'Secciones' }).click();
  const quitar = nombre => page.locator('#seccionesList .tag-item', { hasText: nombre }).locator('button').click();
  await quitar('Ropa de Niño'); // tiene productos: no se puede
  await expect(page.locator('#toast')).toContainText('tiene 1 producto');
  await quitar('Ofertas');
  await page.locator('#confirmOkBtn').click();
  await expect(page.locator('#seccionesList')).not.toContainText('Ofertas');
  expect(JSON.parse(db.t.config.find(c => c.clave === 'secciones').valor).map(s => s.id)).toEqual(['dama', 'caballero', 'perfumes', 'otras', 'ropa_de_nino']);

  db.t.productos.find(p => p.codigo === 'NINO1').disponible = true;
  await page.goto('/');
  await expect(page.locator('#sectionFilters')).toContainText('Ropa de Niño');
  await page.goto('/vendedor.html');
  await page.locator('#loginUsuario').fill('ana');
  await page.locator('#loginPin').fill('1234');
  await page.getByRole('button', { name: 'Ingresar' }).click();
  await expect(page.locator('#sectionFilters')).toContainText('Ropa de Niño (1)');
});

test('guardar la configuracion del negocio', async ({ page, db }) => {
  await entrar(page, 'Configuracion');
  await page.locator('#cfgNombre').fill('Otro Nombre');
  await page.getByRole('button', { name: 'Guardar configuracion' }).click();
  await expect(page.locator('#toast')).toContainText('Configuracion guardada');
  expect(db.t.config.find(c => c.clave === 'nombre').valor).toBe('Otro Nombre');
});
