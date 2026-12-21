const { test, expect, ADMIN, PNG } = require('./supabase-simulado');

// ── Archivos inventados, con la misma forma que los reales ──
// El correo de Adidas trae cada producto dos veces (version celular y computadora)
function correoAdidas({ productos, total, pedido = 'AD00000001', de = 'adidas@us-info.adidas.com' }) {
  const lista = productos.map(p => `<td><img src="https://assets.adidas.com/images/w_500,f_auto,q_auto/${p.hash}_9366/${p.foto}" alt="Cart Image"></td>
    <td><p>${p.nombre}</p>${p.antes ? `<s>$${p.antes}</s>` : ''}<b>$${p.precio}</b><p>Size: ${p.talla} / Quantity: ${p.cantidad || 1}</p><p>Color: ${p.color}</p></td>`).join('');
  const html = `<html><head><style>.x{color:red}</style></head><body><p>Order number</p><p>${pedido}</p>${lista}${lista}
    <p>Totals</p><p>Items</p><p>$ 999.00</p><p>Shipping</p><p>Total discount</p><p>- $ 1.00</p><p>Total</p><p>$ ${total}</p><p>(inclusive of tax)</p></body></html>`;
  const qp = html.replace(/[=\u0080-\uffff]/g, c => [...Buffer.from(c)].map(b => '=' + b.toString(16).toUpperCase().padStart(2, '0')).join(''))
    .replace(/(.{70})/g, '$1=\r\n');
  return { name: 'compra.eml', mimeType: 'message/rfc822', buffer: Buffer.from(
    `From: adidas <${de}>\r\nSubject: Thanks for your order\r\nDate: Fri, 13 Nov 2026 22:21:14 -0600\r\nContent-Type: multipart/alternative;\r\n boundary="LIM"\r\n\r\n` +
    `--LIM\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nhola\r\n--LIM\r\nContent-Type: text/html; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n${qp}\r\n--LIM--\r\n`, 'binary') };
}
const ADIDAS = correoAdidas({ total: '106.00', productos: [
  { hash: 'a1', foto: 'Galaxy_7_Running_Shoes_JR4944_HM1.jpg', nombre: 'Galaxy 7 Running Shoes', antes: '50.00', precio: '40.00', talla: '8', color: 'Dark Blue / Silver Metallic / Lucid Red' },
  { hash: 'b2', foto: 'VL_Court_Base_Shoes_JI1777_00_plp_standard.jpg', nombre: 'Vl Court Base Shoes', precio: '60.00', talla: '8', color: 'Core Black / Cloud White' }] });
const archivo = (datos, nombre = 'ticket.json') => ({ name: nombre, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ formato: 'compra-caja', version: 1, ...datos })) });
const TICKET = archivo({ proveedor: 'Burlington', tienda: 'Burlington', numero: '555', fecha: '2026-11-21', impuesto: 4.8, total: 84.8, productos: [
  { codigo: '32173', nombre: 'Guess Seductive Homme Red', seccion: 'perfumes', genero: 'Caballero', talla: '100ml', precio: 30, cantidad: 2 },
  { codigo: 'XW1', nombre: 'Bolsa baguette', seccion: 'otras', genero: 'Dama', precio: 20, dudas: ['Confirmar el color'] }] });
const PUMA = archivo({ proveedor: 'Puma', tienda: 'Puma', numero: '777', fecha: '2026-11-21', impuesto: 0, total: 40, productos: [
  { codigo: '311728_05', nombre: 'Softride', color: 'Azul', seccion: 'caballero', marca: 'Puma', tallaUS: '8', precio: 40 }] }, 'puma.json');

async function abrir(page) {
  await page.clock.setFixedTime(new Date('2026-12-20T02:55:00Z'));
  await page.goto('/admin.html');
  await page.locator('#emailInput').fill(ADMIN.correo);
  await page.locator('#passwordInput').fill(ADMIN.clave);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.locator('.home-card', { hasText: 'Subir una caja' }).click();
}
async function empezar(page, ...archivos) {
  await abrir(page);
  await page.getByRole('button', { name: 'Empezar' }).click();
  await expect(page.locator('#crNombre')).toHaveValue('Caja #2'); // sigue a la ultima numerada, la #1
  await pie(page, 'Siguiente: las compras').click();
  if (archivos.length) await page.locator('#crArchivos').setInputFiles(archivos);
}
const pie = (page, texto) => page.locator('#crPie').getByRole('button', { name: texto });
const compra = (page, tienda) => page.locator('.cr-compra', { has: page.locator('h3', { hasText: tienda }) });
const chip = (page, grupo, texto) => page.locator(grupo).getByRole('button', { name: texto, exact: true });
const guardado = page => expect(page.locator('#crGuardado')).toHaveText('Guardado');

test('caja completa: correo + ticket, tallas, fotos, no llegó y guardar todo', async ({ page, db }) => {
  await empezar(page, ADIDAS, TICKET);
  await expect(compra(page, 'Adidas')).toContainText('2 productos • $100.00 + impuesto $6.00 = $106.00');
  await expect(compra(page, 'Adidas')).toContainText('Cuadra');
  await expect(compra(page, 'Burlington')).toContainText('3 productos • $80.00 + impuesto $4.80 = $84.80');
  await compra(page, 'Adidas').getByRole('button', { name: 'Miriam' }).click();
  await compra(page, 'Burlington').getByRole('button', { name: 'Raúl' }).click();
  await pie(page, 'Siguiente: revisar').click();
  await expect(page.locator('#crAvance')).toHaveText('0 de 5 revisados');
  await pie(page, 'Revisar el siguiente').click();

  // 1) Zapato Adidas: JR4944 ya se vendio antes como caballero, asi que la seccion sale llena
  await expect(page.locator('#crNombreProd')).toHaveValue('Galaxy 7');
  await expect(page.locator('#crColorProd')).toHaveValue('Azul con plateado');
  await expect(chip(page, '#crSecciones', 'Caballero')).toHaveClass(/activo/);
  await expect(page.locator('#crFotosCuenta')).toContainText('1 de 5 elegidas');
  await expect(page.locator('#crTalla')).toHaveValue('8');
  await pie(page, 'Confirmado').click();
  await expect(page.locator('#confirmMsg')).toContainText('La talla 8 es de Estados Unidos'); // avisa, no se cuela
  await page.locator('.confirm-cancel').click();
  await page.locator('#crTalla').fill('41');
  await page.locator('#crVendedor').fill('1000');
  await pie(page, 'Confirmado').click();

  // 2) Otro Adidas: falta la seccion; al ponerla, propone la misma talla
  await expect(page.locator('#crNombreProd')).toHaveValue('Vl Court Base');
  await pie(page, 'Confirmado').click();
  await expect(page.locator('#toast')).toContainText('Falta la sección');
  await chip(page, '#crSecciones', 'Caballero').click();
  await expect(page.locator('#crTalla')).toHaveValue('41');
  await expect(page.locator('#crTallaNota')).toContainText('Puse 41');
  await pie(page, 'Confirmado').click();

  // 3 y 4) Dos perfumes iguales, con foto tomada por ella
  for (let i = 0; i < 2; i++) {
    await expect(page.locator('#crNombreProd')).toHaveValue('Guess Seductive Homme Red');
    await page.locator('#crFotoInput').setInputFiles({ name: 'f.png', mimeType: 'image/png', buffer: PNG });
    await expect(page.locator('#crFotosCuenta')).toContainText('1 de 5 elegidas');
    await pie(page, 'Confirmado').click();
  }
  // 5) La bolsa no venia
  await expect(page.locator('#crDudas')).toContainText('Confirmar el color');
  await pie(page, 'No llegó').click();
  await expect(page.locator('#crAvance')).toHaveText('5 de 5 revisados');

  await pie(page, 'Siguiente: guardar').click();
  await expect(page.locator('#crResumen')).toContainText('4 productos confirmados');
  await expect(page.locator('#crResumen')).toContainText('1 no llegaron');
  await guardado(page);
  await pie(page, 'Guardar todo').click();
  await expect(page.locator('#toast')).toContainText('Caja guardada');
  await expect(page.locator('#crPantalla')).not.toHaveClass(/open/);

  const d = db.guardadas[0];
  expect(d.caja).toMatchObject({ nombre: 'Caja #2', fecha: '2026-12-19', flete_dolares: 175, tipo_cambio: 7.92 });
  expect(d.facturas.map(f => [f.numero, f.propietario, f.lineas.length, f.total_impuesto, f.total_factura]))
    .toEqual([['Adidas AD00000001', 'Miriam', 2, 6, 106], ['Burlington 555', 'Raul', 2, 3.6, 63.6]]);
  expect(d.facturas[1].notas).toBe('No llegaron 1: XW1');
  // El flete se reparte entre los 4 que llegaron: 175 x 7.92 / 4 = 346.50
  const [l1] = d.facturas[0].lineas;
  expect(l1.costo_quetzales).toBeCloseTo((40 + 2.4) * 7.92 + 346.5, 2);
  expect(l1.precio_vendedor).toBe(1000);
  expect(l1.nombre).toBe('ZAPATO PARA CABALLERO MARCA ADIDAS GALAXY 7 COLOR AZUL CON PLATEADO TALLA 41');
  const r = d.facturas[1].lineas[0]; // Raul: su ganancia es el 40% y lo demas es de Miriam
  expect(r.ganancia_raul).toBeCloseTo(r.costo_quetzales * 0.4, 1);
  expect(r.costo_quetzales + r.ganancia_raul + r.ganancia_miriam).toBeCloseTo(r.precio_venta, 1);
  expect(r.ganancia_vendedor).toBe(r.precio_vendedor - r.precio_venta);

  const enCatalogo = c => db.t.productos.filter(p => p.codigo === c && p.imagenes.length);
  expect(enCatalogo('JI1777')[0]).toMatchObject({ seccion: 'caballero', genero: 'Caballero', talla: '41', marca: 'Adidas', disponible: true, pendiente_llegada: false, propietario: 'Miriam' });
  expect(enCatalogo('32173')).toHaveLength(1); // dos iguales = un producto con 2 existencias
  expect(enCatalogo('32173')[0]).toMatchObject({ existencias: 2, propietario: 'Raul', genero: 'Caballero', talla: '100ml' });
  expect(enCatalogo('JI1777')[0].imagenes[0]).toContain('/imagenes-productos/'); // copia propia, no el enlace de la tienda
  expect(db.t.productos.some(p => p.codigo === 'XW1')).toBe(false);
});

test('elegir fotos: opciones por código, máximo 5 y portada', async ({ page, db }) => {
  await empezar(page, PUMA);
  await compra(page, 'Puma').getByRole('button', { name: 'Miriam' }).click();
  await pie(page, 'Siguiente: revisar').click();
  await pie(page, 'Revisar el siguiente').click();
  const fotos = page.locator('#crFotos .cr-foto');
  await expect(fotos).toHaveCount(6); // las vistas que la tienda no tiene desaparecen solas
  await expect(page.locator('#crFotosCuenta')).toContainText('Toca las 4 o 5');
  for (const i of [2, 0, 1, 3, 4]) await fotos.nth(i).click();
  await expect(fotos.nth(2)).toContainText('Portada');
  await fotos.nth(5).click();
  await expect(page.locator('#toast')).toContainText('Ya elegiste 5');
  await fotos.nth(2).click(); // quitar la portada: la segunda toma su lugar
  await expect(fotos.nth(0)).toContainText('Portada');
  await page.locator('#crTalla').fill('41');
  await pie(page, 'Confirmado').click();
  await pie(page, 'Siguiente: guardar').click();
  await pie(page, 'Guardar todo').click();
  await expect(page.locator('#toast')).toContainText('Caja guardada');
  expect(db.archivos).toHaveLength(4);
  const p = db.t.productos.find(x => x.codigo === '311728_05');
  expect(p.imagenes).toHaveLength(4);
  expect(db.t.productos_memoria[0].imagenes[0]).toContain('https://images.puma.com/'); // recuerda el enlace de la tienda
});

test('el avance se guarda solo y se puede seguir después', async ({ page, db }) => {
  await empezar(page, TICKET);
  await compra(page, 'Burlington').getByRole('button', { name: 'Miriam' }).click();
  await pie(page, 'Siguiente: revisar').click();
  await pie(page, 'Revisar el siguiente').click();
  await pie(page, 'Confirmado').click();
  await guardado(page);
  await page.reload();
  await page.locator('.home-card', { hasText: 'Subir una caja' }).click();
  await expect(page.locator('.cr-fila')).toContainText('1 de 3 productos revisados');
  await page.locator('.cr-fila').click();
  await expect(page.locator('#crAvance')).toHaveText('1 de 3 revisados');
  expect(db.t.productos).toHaveLength(4); // nada llega al catalogo antes de "Guardar todo"
});

test('dos dispositivos a la vez: no se pisa el avance del otro', async ({ page, db }) => {
  await empezar(page, TICKET);
  await guardado(page);
  const b = db.t.importaciones[0];
  b.version++; b.datos = { ...b.datos, caja: { ...b.datos.caja, nombre: 'Cambiada en el celular' } };
  await compra(page, 'Burlington').getByRole('button', { name: 'Miriam' }).click();
  await expect(page.locator('#confirmTitle')).toHaveText('La caja cambió en otro dispositivo');
  expect(b.datos.caja.nombre).toBe('Cambiada en el celular');
  await page.locator('#confirmOkBtn').click();
  await expect(page.locator('#crTitulo')).toHaveText('Cambiada en el celular');
});

test('no deja subir dos veces la misma compra', async ({ page, db }) => {
  db.t.facturas.push({ id: 'f-vieja', caja_id: null, numero: 'Adidas AD00000001', propietario: 'Miriam' });
  await empezar(page, TICKET);
  await expect(page.locator('.cr-compra')).toHaveCount(1);
  await page.locator('#crArchivos').setInputFiles([TICKET]);
  await expect(page.locator('#confirmMsg')).toContainText('ya está en la caja');
  await page.locator('#confirmOkBtn').click();
  await page.locator('#crArchivos').setInputFiles([ADIDAS]);
  await expect(page.locator('#confirmMsg')).toContainText('ya se guardó antes en el sistema');
  await page.locator('#confirmOkBtn').click();
  await expect(page.locator('.cr-compra')).toHaveCount(1);
});

test('correo de otra tienda o archivo dañado: avisa y no agrega nada', async ({ page }) => {
  await empezar(page);
  await page.locator('#crArchivos').setInputFiles([
    { ...correoAdidas({ productos: [], total: '1.00', de: 'ventas@otratienda.com' }), name: 'otra.eml' },
    { name: 'roto.json', mimeType: 'application/json', buffer: Buffer.from('{mal') }]);
  await expect(page.locator('#confirmMsg')).toContainText('todavía no sé leer correos de otratienda.com');
  await expect(page.locator('#confirmMsg')).toContainText('el archivo está dañado');
  await page.locator('#confirmOkBtn').click();
  await expect(page.locator('.cr-compra')).toHaveCount(0);
});

test('un archivo con código malicioso no ejecuta nada', async ({ page, db }) => {
  const malo = '<img src=x onerror="window.hackeado=1">';
  await empezar(page, archivo({ proveedor: malo, tienda: 'T' + malo, numero: '1', impuesto: 0, total: 10, productos: [
    { codigo: "x');window.hackeado=1;('", nombre: malo, color: '"><script>window.hackeado=1</script>', seccion: 'otras', marca: malo, precio: 10, imagenes: ['javascript:window.hackeado=1', 'https://x.test/a.jpg" onerror="window.hackeado=1'], dudas: [malo] }] }));
  await expect(page.locator('.cr-compra')).toHaveCount(1);
  await page.locator('.cr-compra').getByRole('button', { name: 'Miriam' }).click();
  await pie(page, 'Siguiente: revisar').click();
  await page.locator('.cr-fila').click();
  await expect(page.locator('#crDudas')).toBeVisible();
  expect(await page.evaluate(() => window.hackeado)).toBeUndefined();
  await expect.poll(() => (db.t.importaciones[0].datos.productos[0] || {}).extras).toEqual([]);
});

test('si falla el guardado no queda nada a medias y se puede reintentar', async ({ page, db }) => {
  await empezar(page, PUMA);
  await compra(page, 'Puma').getByRole('button', { name: 'Raúl' }).click();
  await pie(page, 'Siguiente: revisar').click();
  await pie(page, 'Revisar el siguiente').click();
  await page.locator('#crFotos .cr-foto').first().click();
  await page.locator('#crTalla').fill('41');
  await pie(page, 'Confirmado').click();
  await pie(page, 'Siguiente: guardar').click();
  db.fallarGuardado = true;
  await pie(page, 'Guardar todo').click();
  await expect(page.locator('#toast')).toContainText('No se guardó la caja');
  expect(db.t.productos).toHaveLength(4);
  await expect(page.locator('#crPantalla')).toHaveClass(/open/);
  db.fallarGuardado = false;
  await pie(page, 'Guardar todo').click();
  await expect(page.locator('#toast')).toContainText('Caja guardada');
  expect(db.archivos).toHaveLength(1); // la foto ya copiada no se repite
});

test('memoria: un código ya confirmado sale lleno la siguiente vez', async ({ page, db }) => {
  db.t.productos_memoria.push({ codigo: 'XW1', nombre: 'Bolsa Celeste', color: 'Azul', seccion: 'otras', marca: 'Tommy Hilfiger', genero: 'Dama', imagenes: ['https://images.puma.com/x/w_1100,h_1100/sv01/x'] });
  await empezar(page, TICKET);
  await pie(page, 'Siguiente: revisar').click();
  await page.locator('.cr-fila', { hasText: 'Bolsa Celeste' }).click();
  await expect(page.locator('#crColorProd')).toHaveValue('Azul');
  await expect(page.locator('#crMarca')).toHaveValue('Tommy Hilfiger');
  await expect(page.locator('#crDudas')).toHaveCount(0);
  await expect(page.locator('#crFotos .cr-foto')).toHaveCount(1);
});

test('ver los productos de una sola compra y revisarlos', async ({ page }) => {
  await empezar(page, ADIDAS, TICKET);
  for (const t of ['Adidas', 'Burlington']) await compra(page, t).getByRole('button', { name: 'Miriam' }).click();
  await compra(page, 'Burlington').getByRole('button', { name: 'Revisar sus 3 pendientes' }).click();
  const filas = page.locator('#crFilas .cr-fila');
  await expect(filas).toHaveCount(3);
  await expect(filas.last()).toContainText('Bolsa baguette');
  await expect(filas.last()).toContainText('$20.00'); // para comparar con el ticket
  await expect(page.locator('#crTotalCompra')).toContainText('Suma $80.00 + impuesto $4.80 = $84.80');
  await expect(page.locator('#crAvance')).toHaveText('0 de 3 revisados');

  await pie(page, 'Revisar el siguiente').click(); // se queda dentro de la compra
  await expect(page.locator('#crPosicion')).toContainText('Producto 1 de 3');
  for (let i = 0; i < 3; i++) await pie(page, 'Confirmado').click();
  await expect(page.locator('#toast')).toContainText('Terminaste esta compra. Faltan 2');
  await expect(page.locator('#crVerDe')).toHaveValue('');
  await expect(filas).toHaveCount(2);

  await page.locator('#crVerDe').selectOption({ label: 'Adidas AD00000001 (2)' });
  await expect(page.locator('#crAvance')).toHaveText('0 de 2 revisados');
});

test('borrar una foto subida y quitar o recuperar una de la tienda', async ({ page, db }) => {
  await empezar(page, PUMA);
  await compra(page, 'Puma').getByRole('button', { name: 'Miriam' }).click();
  await pie(page, 'Siguiente: revisar').click();
  await pie(page, 'Revisar el siguiente').click();
  const fotos = page.locator('#crFotos .cr-foto');
  await expect(fotos).toHaveCount(6);
  await fotos.nth(0).click();
  await page.locator('#crFotoInput').setInputFiles({ name: 'f.png', mimeType: 'image/png', buffer: PNG });
  await expect(fotos).toHaveCount(7);
  await expect(page.locator('#crFotosCuenta')).toContainText('2 de 5 elegidas');

  // La de la tienda solo se quita (sin preguntar) y se puede recuperar
  await page.getByRole('button', { name: 'Quitar esta foto de las opciones' }).first().click();
  await expect(fotos).toHaveCount(6);
  await expect(page.locator('#crFotosCuenta')).toContainText('1 de 5 elegidas');
  await page.locator('#crVolverFotos').click();
  await expect(fotos).toHaveCount(7);
  await expect(page.locator('#crVolverFotos')).toBeHidden();

  // La que subio ella se borra de verdad, despues de confirmar
  await page.getByRole('button', { name: 'Borrar esta foto' }).click();
  await expect(page.locator('#confirmMsg')).toContainText('no se puede recuperar');
  await page.locator('.confirm-cancel').click();
  await expect(fotos).toHaveCount(7);
  await page.getByRole('button', { name: 'Borrar esta foto' }).click();
  await page.locator('#confirmOkBtn').click();
  await expect(page.locator('#toast')).toContainText('Foto borrada');
  await expect(fotos).toHaveCount(6);
  await expect(page.locator('#crFotosCuenta')).toContainText('Toca las 4 o 5');
  expect(db.borrados).toEqual(db.archivos);
  await guardado(page);
  const p = db.t.importaciones[0].datos.productos[0];
  expect([p.fotos, p.propias, p.extras.filter(u => u.includes('imagenes-productos'))]).toEqual([[], [], []]);
});

test('el paso 2 muestra el avance de cada compra', async ({ page }) => {
  await empezar(page, ADIDAS, TICKET);
  for (const t of ['Adidas', 'Burlington']) await compra(page, t).getByRole('button', { name: 'Miriam' }).click();
  await expect(compra(page, 'Burlington').locator('.cr-avance-compra')).toContainText('0 de 3 revisados');
  await compra(page, 'Burlington').getByRole('button', { name: 'Revisar sus 3 pendientes' }).click();
  await pie(page, 'Revisar el siguiente').click();
  await pie(page, 'Confirmado').click();
  await pie(page, 'No llegó').click();
  await page.locator('.cr-paso', { hasText: '2. Compras' }).click();
  const b = compra(page, 'Burlington').locator('.cr-avance-compra');
  await expect(b).toContainText('2 de 3 revisados');
  await expect(b).toContainText('1 confirmado • 1 no llegó');
  await expect(b.locator('.cr-barra div')).toHaveAttribute('style', /width:66\.6/);
  await expect(compra(page, 'Adidas').locator('.cr-avance-compra')).toContainText('0 de 2 revisados');
  await expect(page.locator('#crAvanceCaja')).toContainText('2 de 5 revisados');
  await expect(compra(page, 'Burlington').getByRole('button', { name: 'Revisar sus 1 pendientes' })).toBeVisible();
});

test('caja guardada sin publicar y después "Publicar toda la caja"', async ({ page, db }) => {
  await empezar(page, PUMA, TICKET);
  await expect(page.locator('.cr-compra')).toHaveCount(2);
  await page.locator('.cr-paso', { hasText: '1. Caja' }).click();
  // "Ya tenemos la caja" apagado: se revisa primero
  await page.locator('label.toggle-switch', { has: page.locator('#crLlego') }).click();
  await expect(page.locator('#crLlego')).not.toBeChecked();
  await pie(page, 'Siguiente: las compras').click();
  for (const t of ['Puma', 'Burlington']) await compra(page, t).getByRole('button', { name: 'Miriam' }).click();
  await pie(page, 'Siguiente: revisar').click();
  await pie(page, 'Revisar el siguiente').click();
  await page.locator('#crFotos .cr-foto').first().click(); // Puma, con foto
  await page.locator('#crTalla').fill('41');
  await pie(page, 'Confirmado').click();
  await pie(page, 'Confirmado').click(); // perfume, sin foto
  await pie(page, 'Confirmado').click(); // el otro perfume, sin foto
  await pie(page, 'No llegó').click();
  await pie(page, 'Siguiente: guardar').click();
  await expect(page.locator('#crCuerpo')).toContainText('Publicar toda la caja');
  await pie(page, 'Guardar todo').click();
  await expect(page.locator('#toast')).toContainText('Publícalos en Compras');

  const nuevos = () => db.t.productos.filter(p => ['311728_05', '32173'].includes(p.codigo));
  expect(nuevos().map(p => [p.codigo, p.disponible, p.pendiente_llegada])).toEqual([['311728_05', false, true], ['32173', false, true]]);
  const caja = page.locator('#cajasList > .compras-card', { hasText: 'Caja #2' });
  // Los 2 perfumes iguales son un solo producto con 2 existencias
  await expect(caja).toContainText('2 productos pendientes de llegada, sin publicar');
  await expect(page.locator('#cajasList > .compras-card', { hasText: 'Caja 1' }).getByRole('button', { name: 'Publicar toda la caja' })).toHaveCount(0);

  await caja.getByRole('button', { name: 'Publicar toda la caja' }).click();
  await expect(page.locator('#confirmMsg')).toContainText('Se publicará 1 producto de "Caja #2"');
  await expect(page.locator('#confirmMsg')).toContainText('1 producto sin foto queda oculto');
  await page.locator('#confirmOkBtn').click();
  await expect(page.locator('#toast')).toContainText('1 producto publicado');
  expect(nuevos().map(p => [p.codigo, p.disponible, p.pendiente_llegada])).toEqual([['311728_05', true, false], ['32173', false, false]]);
  await expect(caja.getByRole('button', { name: 'Publicar toda la caja' })).toHaveCount(0);
  expect(db.t.productos.filter(p => p.codigo === 'OCULTO')[0].disponible).toBe(false); // no toca productos de otras cajas
});

test('dos unidades iguales son un solo producto, con la foto de cualquiera de las dos', async ({ page, db }) => {
  await empezar(page, TICKET);
  await compra(page, 'Burlington').getByRole('button', { name: 'Miriam' }).click();
  await pie(page, 'Siguiente: revisar').click();
  await pie(page, 'Revisar el siguiente').click();
  await expect(page.locator('#crCuerpo').getByText('Producto 1 de 3')).toBeVisible();
  await pie(page, 'Confirmado').click(); // la primera unidad, sin foto
  await expect(page.locator('#crCuerpo').getByText('Producto 2 de 3')).toBeVisible();
  await page.locator('#crFotoInput').setInputFiles({ name: 'f.png', mimeType: 'image/png', buffer: PNG }); // solo la segunda tiene foto
  await pie(page, 'Confirmado').click();
  await pie(page, 'No llegó').click(); // la bolsa
  await pie(page, 'Siguiente: guardar').click();
  await pie(page, 'Guardar todo').click();
  await expect(page.locator('#toast')).toContainText('Caja guardada');
  const p = db.t.productos.filter(x => x.codigo === '32173');
  expect(p.map(x => [x.existencias, x.imagenes.length, x.disponible])).toEqual([[2, 1, true]]);
  expect(db.t.factura_productos.filter(x => x.codigo === '32173').map(x => x.producto_id)).toEqual([p[0].id, p[0].id]);
});

test('ver las fotos en grande, pasarlas y elegir desde ahí', async ({ page, db }) => {
  await empezar(page, PUMA);
  await compra(page, 'Puma').getByRole('button', { name: 'Miriam' }).click();
  await pie(page, 'Siguiente: revisar').click();
  await pie(page, 'Revisar el siguiente').click();
  const fotos = page.locator('#crFotos .cr-foto'), visor = page.locator('#photoViewer');
  const cuenta = page.locator('#photoViewerCuenta'), accion = page.locator('#photoViewerAccion');
  await expect(fotos).toHaveCount(6);

  await page.getByRole('button', { name: 'Ver más grande' }).nth(1).click();
  await expect(visor).toHaveClass(/open/);
  await expect(cuenta).toHaveText('2 de 6');
  await expect(page.locator('#photoViewerImg')).toHaveAttribute('src', /w_1200,h_1200/); // en grande
  await expect(page.locator('#photoViewerThumbs img')).toHaveCount(6);
  await page.getByRole('button', { name: 'Foto siguiente' }).click();
  await expect(cuenta).toHaveText('3 de 6');
  await expect(accion).toHaveText('Elegir esta foto');
  await accion.click();
  await expect(accion).toContainText('Portada');
  await expect(fotos.nth(2)).toHaveClass(/elegida/);
  await expect(visor).toHaveClass(/open/); // elegir no cierra el carrusel

  await page.keyboard.press('ArrowLeft');
  await expect(cuenta).toHaveText('2 de 6');
  await page.getByRole('button', { name: 'Foto anterior' }).click();
  await page.getByRole('button', { name: 'Foto anterior' }).click();
  await expect(cuenta).toHaveText('6 de 6'); // da la vuelta
  await page.locator('#photoViewerImg').evaluate(el => { // deslizar a la izquierda = siguiente
    const t = x => new Touch({ identifier: 1, target: el, clientX: x, clientY: 300 });
    el.dispatchEvent(new TouchEvent('touchstart', { touches: [t(300)], changedTouches: [t(300)], bubbles: true }));
    el.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [t(140)], bubbles: true }));
  });
  await expect(cuenta).toHaveText('1 de 6');
  await page.keyboard.press('Escape');
  await expect(visor).not.toHaveClass(/open/);
  await expect(page.locator('#crPantalla')).toHaveClass(/open/);

  await page.getByRole('button', { name: 'Ver más grande' }).nth(2).click();
  await accion.click(); // quitar la que estaba elegida
  await expect(accion).toHaveText('Elegir esta foto');
  await visor.click({ position: { x: 8, y: 8 } }); // tocar el fondo cierra
  await expect(visor).not.toHaveClass(/open/);
  await expect(page.locator('#crFotos .cr-foto.elegida')).toHaveCount(0);

  // El visor de la pestaña Productos sigue igual: con una sola foto no hay flechas ni botón
  await page.evaluate(() => openPhotoViewer(['https://example.com/a.jpg'], 0));
  await expect(page.locator('#photoViewerAnt')).toBeHidden();
  await expect(accion).toBeHidden();
  await expect(cuenta).toHaveText('');
  await page.getByRole('button', { name: 'Cerrar' }).click();
  await expect(visor).not.toHaveClass(/open/);
});

test('el mismo producto en dos facturas es una sola línea del catálogo con 2 existencias', async ({ page, db }) => {
  const noir = { codigo: '34956', nombre: 'Set Guess Seductive Noir', seccion: 'perfumes', genero: 'Caballero', talla: '75ml', precio: 19.99 };
  const oct = archivo({ proveedor: 'Burlington', tienda: 'Burlington', numero: '53334', fecha: '2026-10-25', impuesto: 1.2, total: 21.19, productos: [noir] }, 'oct.json');
  const nov = archivo({ proveedor: 'Burlington', tienda: 'Burlington', numero: '70593', fecha: '2026-11-21', impuesto: 1.2, total: 21.19, productos: [noir] }, 'nov.json');
  await empezar(page, oct, nov);
  await expect(page.locator('.cr-compra')).toHaveCount(2);
  for (const c of await page.locator('.cr-compra').all()) await c.getByRole('button', { name: 'Raúl' }).click();
  await pie(page, 'Siguiente: revisar').click();
  await pie(page, 'Revisar el siguiente').click();
  for (let i = 0; i < 2; i++) {
    await page.locator('#crFotoInput').setInputFiles({ name: 'f.png', mimeType: 'image/png', buffer: PNG });
    await pie(page, 'Confirmado').click();
  }
  await pie(page, 'Siguiente: guardar').click();
  await pie(page, 'Guardar todo').click();
  await expect(page.locator('#toast')).toContainText('Caja guardada');
  const p = db.t.productos.filter(x => x.codigo === '34956');
  expect(p.map(x => [x.existencias, x.propietario])).toEqual([[2, 'Raul']]);
  const lineas = db.t.factura_productos.filter(x => x.codigo === '34956');
  expect(lineas.map(x => x.producto_id)).toEqual([p[0].id, p[0].id]); // cada factura con su línea y su costo
  expect(new Set(lineas.map(x => x.factura_id)).size).toBe(2);
});

test('compra y producto a mano', async ({ page, db }) => {
  await empezar(page);
  await page.getByRole('button', { name: 'Agregar una compra a mano' }).click();
  await page.locator('.cr-compra').getByRole('button', { name: 'Miriam' }).click();
  await page.getByRole('button', { name: 'Agregar un producto' }).click();
  await chip(page, '#crSecciones', 'Otras Marcas').click();
  await page.locator('#crNombreProd').fill('Gorra');
  await page.locator('#crCodigo').fill('G1');
  await page.locator('#crDolares').fill('10');
  // 10 x 7.92 + todo el flete (1 solo producto): 79.20 + 0 + 1386 = 1465.20
  await expect(page.locator('#crCosto .cr-costo-fila').filter({ hasText: /^(Producto|Impuesto|Flete|Costo total)/ }))
    .toHaveText(['Producto ($10.00)Q79.20', 'Impuesto ($0.00)Q0.00', 'FleteQ1386.00', 'Costo totalQ1465.20']);
  await pie(page, 'Confirmado').click();
  await pie(page, 'Siguiente: guardar').click();
  await expect(page.locator('#crSinFoto')).toContainText('1 sin foto');
  await pie(page, 'Guardar todo').click();
  await expect(page.locator('#toast')).toContainText('Caja guardada');
  expect(db.t.productos.find(p => p.codigo === 'G1')).toMatchObject({ disponible: false, pendiente_llegada: false }); // sin foto = oculto
});

test('un producto agregado a mano se puede eliminar; los del ticket no', async ({ page, db }) => {
  await empezar(page, PUMA);
  await compra(page, 'Puma').getByRole('button', { name: 'Miriam' }).click();
  await compra(page, 'Puma').getByRole('button', { name: 'Agregar un producto' }).click();
  await page.locator('#crFotoInput').setInputFiles({ name: 'f.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.locator('#crFotosCuenta')).toContainText('1 de 5');
  await expect(pie(page, 'No llegó')).toHaveCount(0);
  await pie(page, 'Eliminar').click();
  await expect(page.locator('#confirmMsg')).toContainText('Se quita "Sin nombre" de la caja');
  await page.locator('.confirm-cancel').click();
  await expect(pie(page, 'Eliminar')).toBeVisible();
  await pie(page, 'Eliminar').click();
  await page.locator('#confirmOkBtn').click();
  await expect(page.locator('#toast')).toContainText('Producto eliminado');
  await expect(page.locator('.cr-fila')).toHaveCount(1); // queda solo el del ticket
  expect(db.borrados).toEqual(db.archivos); // su foto se borró del Storage
  await guardado(page);
  expect(db.t.importaciones[0].datos.productos).toHaveLength(1);

  await page.locator('.cr-fila').first().click(); // el del ticket no se elimina: se marca "No llegó"
  await expect(pie(page, 'No llegó')).toBeVisible();
  await expect(pie(page, 'Eliminar')).toHaveCount(0);
  await page.locator('.cr-paso', { hasText: '4. Guardar' }).click();
  await expect(page.locator('#crProblemas')).toContainText('Faltan 1 productos por revisar');
});

test('un producto agregado a mano puede costar $0 si se escribe (vino sin cobrarse)', async ({ page, db }) => {
  await empezar(page, PUMA);
  await compra(page, 'Puma').getByRole('button', { name: 'Miriam' }).click();
  await compra(page, 'Puma').getByRole('button', { name: 'Agregar un producto' }).click();
  await chip(page, '#crSecciones', 'Otras Marcas').click();
  await page.locator('#crNombreProd').fill('Regalo');
  await page.locator('#crCodigo').fill('R1');
  await pie(page, 'Confirmado').click();
  await expect(page.locator('#toast')).toContainText('Falta lo que costó'); // vacío no vale
  await page.locator('#crDolares').fill('0');
  await chip(page, '#crSecciones', 'Dama').click(); // se vuelve a pintar: el 0 se queda escrito
  await chip(page, '#crSecciones', 'Otras Marcas').click();
  await expect(page.locator('#crDolares')).toHaveValue('0');
  await expect(page.locator('#crCosto')).toContainText('Producto ($0.00)Q0.00');
  await pie(page, 'Confirmado').click();
  await expect(page.locator('#confirmMsg')).toContainText('solo su parte del flete');
  await page.locator('.confirm-cancel').click();
  await expect(page.locator('#crNombreProd')).toBeVisible(); // sigue en el producto, sin confirmar
  await pie(page, 'Confirmado').click();
  await page.locator('#confirmOkBtn').click();
  await page.locator('.cr-paso', { hasText: '2. Compras' }).click();
  await expect(compra(page, 'Puma')).toContainText('Cuadra'); // el ticket no cambia
  await expect(compra(page, 'Puma').locator('.cr-avance-compra')).toContainText('1 confirmado');
  await guardado(page);
  const x = db.t.importaciones[0].datos.productos.find(p => p.codigo === 'R1');
  expect([x.estado, x.precio]).toEqual(['ok', 0]);

  await compra(page, 'Puma').getByRole('button', { name: 'Revisar sus 1 pendientes' }).click();
  await pie(page, 'Revisar el siguiente').click();
  await page.locator('#crTalla').fill('41');
  await pie(page, 'Confirmado').click();
  await pie(page, 'Siguiente: guardar').click();
  await pie(page, 'Guardar todo').click();
  await expect(page.locator('#toast')).toContainText('Caja guardada');
  const linea = db.t.factura_productos.find(l => l.codigo === 'R1');
  expect([linea.precio_dolares, linea.impuesto_dolares]).toEqual([0, 0]);
  expect(db.t.facturas.find(f => f.id === linea.factura_id).total_factura).toBe(40); // lo mismo que el ticket
});

test('archivo de fotos: agrega opciones por código sin repetir ni tocar las elegidas', async ({ page, db }) => {
  const img = (h, f) => `https://assets.adidas.com/images/w_500,f_auto,q_auto/${h}_9366/${f}`;
  const fotosJson = (fotos, nombre = 'fotos.json') => ({ name: nombre, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ formato: 'fotos-caja', version: 1, tienda: 'Adidas', fotos })) });
  const FOTOS = fotosJson({
    JR4944: [img('a1', 'Galaxy_7_Running_Shoes_Blue_JR4944_HM1.jpg'), // la misma del correo, con otro nombre
      img('c3', 'Galaxy_7_Running_Shoes_Blue_JR4944_HM3_hover.jpg'), img('d4', 'Galaxy_7_Running_Shoes_Blue_JR4944_HM4.jpg'),
      'javascript:alert(1)', 'http://inseguro.com/x.jpg'],
    ZZ999: [img('e5', 'Otro_ZZ999_HM1.jpg')] });
  await empezar(page, ADIDAS);
  await expect(page.locator('.cr-compra')).toHaveCount(1);
  await page.locator('#crArchivos').setInputFiles(FOTOS);
  await expect(page.locator('#toast')).toContainText('2 fotos nuevas para 1 producto');
  await expect(page.locator('.cr-compra')).toHaveCount(1); // no es una compra
  await page.locator('#crArchivos').setInputFiles(fotosJson({ JR4944: [img('c3', 'x_JR4944_HM3.jpg')] }, 'otra-vez.json'));
  await expect(page.locator('#toast')).toContainText('Esas fotos ya estaban');
  await page.locator('#crArchivos').setInputFiles(fotosJson({ NADA1: [img('f6', 'x.jpg')] }, 'ajeno.json'));
  await expect(page.locator('#confirmMsg')).toContainText('ajeno.json: ninguno de sus códigos está en esta caja');
  await page.locator('#confirmOkBtn').click();

  await pie(page, 'Siguiente: revisar').click();
  await page.locator('.cr-fila', { hasText: 'Galaxy 7' }).click();
  await expect(page.locator('#crFotos .cr-foto')).toHaveCount(3); // la del correo + 2 nuevas
  await expect(page.locator('#crFotos .cr-foto.elegida')).toHaveCount(1); // la portada del correo sigue elegida
  await guardado(page);
  const p = db.t.importaciones[0].datos.productos.find(x => x.codigo === 'JR4944');
  expect(p.extras).toEqual([img('a1', 'Galaxy_7_Running_Shoes_JR4944_HM1.jpg'), img('c3', 'Galaxy_7_Running_Shoes_Blue_JR4944_HM3_hover.jpg'), img('d4', 'Galaxy_7_Running_Shoes_Blue_JR4944_HM4.jpg')]);
});

test('descartar un borrador borra sus fotos', async ({ page, db }) => {
  await empezar(page, TICKET);
  await pie(page, 'Siguiente: revisar').click();
  await page.locator('.cr-fila').first().click();
  await page.locator('#crFotoInput').setInputFiles({ name: 'f.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.locator('#crFotosCuenta')).toContainText('1 de 5');
  await guardado(page);
  await page.locator('#crAtras').click();
  await page.locator('#crAtras').click();
  await page.getByRole('button', { name: 'Descartar borrador' }).click();
  await page.locator('#confirmOkBtn').click();
  await expect(page.locator('#toast')).toContainText('Borrador descartado');
  expect(db.t.importaciones).toHaveLength(0);
  expect(db.borrados).toEqual(db.archivos);
});

test('sin el script de la base: explica qué falta', async ({ page, db }) => {
  delete db.t.importaciones;
  await abrir(page);
  await expect(page.locator('#crCuerpo')).toContainText('04_caja_rapida.sql');
});
