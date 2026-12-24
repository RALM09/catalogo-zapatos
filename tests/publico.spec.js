const { test, expect, COLUMNAS_PUBLICAS } = require('./supabase-simulado');

// En celular los filtros estan plegados detras del boton "Filtros"
async function abrirFiltros(page) {
  const b = page.locator('#filterToggleBtn');
  if (await b.isVisible() && !(await b.getAttribute('class')).split(' ').includes('open')) await b.click();
}
const marcas = page => page.locator('#marcaFilters .filter-btn');

test('catalogo: carga lo publicado sin pedir costos ni ganancias', async ({ page, db }) => {
  const respuestas = [];
  page.on('response', async r => { if (r.url().includes('/rest/v1/')) respuestas.push(await r.text().catch(() => '')); });
  await page.goto('/');
  await expect(page.locator('.product-card')).toHaveCount(3);
  await expect(page.locator('#heroTitle')).toHaveText('Tienda de Prueba');
  await expect(page.locator('#productsGrid')).not.toContainText('OCULTO');

  const pedidas = db.lecturasAnon.filter(l => l.tabla === 'productos').map(l => l.select.split(','));
  expect(pedidas).toEqual([COLUMNAS_PUBLICAS]);
  expect(respuestas.join()).not.toMatch(/precio_interno|costo_directo|ganancia|propietario|tipo_cambio/);
  expect(db.escrituras).toEqual([]);
});

test('catalogo: ninguna marca con productos se queda sin filtro', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.product-card')).toHaveCount(3);
  await abrirFiltros(page);
  await expect(marcas(page)).toHaveText(['Todas las Marcas', 'Adidas', 'Puma']); // Puma no esta en config.marcas
  await marcas(page).filter({ hasText: 'Puma' }).click();
  await expect(page.locator('.product-card')).toHaveCount(1);
  await expect(page.locator('#statsBar')).toHaveText('Mostrando 1 producto');
});

test('catalogo: perfumes cambia marcas por genero', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.product-card')).toHaveCount(3);
  await abrirFiltros(page);
  await page.locator('#sectionFilters .filter-btn', { hasText: 'Perfumes' }).click();
  await expect(page.locator('.product-card')).toHaveCount(1);
  await abrirFiltros(page);
  await expect(page.locator('#marcaFilters')).toBeHidden();
  await expect(page.locator('#generoFilters .filter-btn')).toHaveText(['Todos', 'Mujer', 'Hombre', 'Unisex']);
});

test('catalogo: buscar, abrir el detalle y enlace de WhatsApp', async ({ page }) => {
  await page.goto('/');
  await page.locator('#searchInput').fill('C1');
  await expect(page.locator('.product-card')).toHaveCount(1);
  await expect(page.locator('.card-badge')).toHaveText('Caballero'); // tiene precio, pero no es de Ofertas
  await expect(page.locator('.card-precio')).toHaveText('Q350');
  await page.locator('.product-card .card-marca').click();
  await expect(page.locator('#modalOverlay')).toHaveClass(/open/);
  await expect(page.locator('#modalPrecio')).toHaveText('Q350');
  expect(decodeURIComponent(await page.locator('#modalWaBtn').getAttribute('href'))).toContain('Codigo: C1');
  expect(decodeURIComponent(await page.locator('#modalWaBtn').getAttribute('href'))).toContain('Precio: Q350');
});

test('catalogo: la etiqueta OFERTA solo sale en la seccion Ofertas', async ({ page, db }) => {
  db.t.productos.push({ ...db.t.productos[1], id: '00000000-0000-4000-8000-0000000000f2', seccion: 'ofertas', codigo: 'OF1', precio: 'Q. 250.00' });
  await page.goto('/');
  await expect(page.locator('.product-card')).toHaveCount(4);
  await expect(page.locator('.card-badge', { hasText: 'OFERTA' })).toHaveCount(1);
  await expect(page.locator('.product-card', { hasText: 'OF1' }).locator('.card-badge')).toHaveText('OFERTA');
  await expect(page.locator('.product-card', { hasText: 'C1' }).locator('.card-badge')).toHaveText('Caballero');
});

test('catalogo: busca por el nombre aunque no tenga marca, sin tildes y con varias palabras', async ({ page, db }) => {
  db.t.productos.push({ ...db.t.productos[2], id: '00000000-0000-4000-8000-0000000000f3', marca: '', descripcion: 'Dolce & Gabbana Q', codigo: 'DG1', talla: '50ml', genero: 'Caballero', precio: '850' });
  db.t.productos.push({ ...db.t.productos[2], id: '00000000-0000-4000-8000-0000000000f4', marca: '', descripcion: 'Eau Fraîche', codigo: 'EF1', talla: '100ml', precio: '1150' });
  await page.goto('/');
  await expect(page.locator('.product-card')).toHaveCount(5);
  const buscar = async (texto, codigos) => {
    await page.locator('#searchInput').fill(texto);
    await expect(page.locator('.card-codigo')).toHaveText(codigos.map(c => 'Cod: ' + c));
  };
  await buscar('Dolce', ['DG1']);
  await buscar('dolce 50', ['DG1']);
  await buscar('dolce 100', []);
  await buscar('fraiche', ['EF1']); // sin tilde encuentra "Fraîche"
  await buscar('hombre', ['DG1']);
  await page.locator('#searchInput').fill('');
  await expect(page.locator('.product-card')).toHaveCount(5);
  await expect(page.locator('.product-card', { hasText: 'EF1' }).locator('.card-precio')).toHaveText('Q1,150');
  await expect(page.locator('.product-card', { hasText: 'DG1' }).locator('.card-precio')).toHaveText('Q850');
});

const ID_C1 = '00000000-0000-4000-8000-000000000002';

test('catalogo: el mensaje de WhatsApp lleva nombre y enlace, y el enlace abre el producto', async ({ page, db }) => {
  const id = '00000000-0000-4000-8000-0000000000f5';
  db.t.productos.push({ ...db.t.productos[2], id, marca: '', descripcion: 'Dolce & Gabbana Q', codigo: 'DG1', talla: '50ml', genero: 'Dama', precio: '850' });
  await page.goto('/');
  const tarjeta = page.locator('.product-card', { hasText: 'DG1' });
  await expect(tarjeta.locator('.card-nombre')).toHaveText('Dolce & Gabbana Q'); // sin marca, el nombre es el titulo
  await expect(tarjeta.locator('.card-marca')).toHaveCount(0);
  const mensaje = decodeURIComponent(await tarjeta.locator('.wa-btn').getAttribute('href'));
  expect(mensaje).toContain('*Dolce & Gabbana Q*');
  expect(mensaje).toContain('Precio: Q850');
  const enlace = mensaje.match(/Verlo aqui: (\S+)/)[1];
  expect(enlace).toBe(new URL('/?s=perfumes&p=' + id, page.url()).href);

  await page.goto(enlace);
  await expect(page.locator('#modalOverlay')).toHaveClass(/open/);
  await expect(page.locator('#modalDescripcion')).toHaveText('Dolce & Gabbana Q');
  await expect(page.locator('#modalMarca')).toBeHidden();
  await page.locator('.modal-close').click();
  await expect(page.locator('#modalOverlay')).not.toHaveClass(/open/);
  expect(page.url()).not.toContain('p=');
});

test('catalogo: el boton Atras cierra el producto sin salir del catalogo', async ({ page }) => {
  await page.goto('/');
  await page.locator('.product-card', { hasText: 'C1' }).locator('.card-marca').click();
  await expect(page.locator('#modalOverlay')).toHaveClass(/open/);
  expect(page.url()).toContain('p=' + ID_C1);
  await page.goBack();
  await expect(page.locator('#modalOverlay')).not.toHaveClass(/open/);
  await expect(page.locator('.product-card')).toHaveCount(3);
  expect(page.url()).not.toContain('p=');
  await page.goForward(); // y Adelante lo vuelve a abrir
  await expect(page.locator('#modalOverlay')).toHaveClass(/open/);
  await expect(page.locator('#modalCodigo')).toHaveText('Codigo: C1');
});

test('catalogo: el enlace de un producto que ya se vendio avisa y muestra su seccion', async ({ page }) => {
  await page.goto('/?s=perfumes&p=00000000-0000-4000-8000-000000000999');
  await expect(page.locator('#aviso')).toHaveText('Ese producto ya no está disponible. Mira otros parecidos.');
  await expect(page.locator('#modalOverlay')).not.toHaveClass(/open/);
  await expect(page.locator('.product-card')).toHaveCount(1); // solo los perfumes
  expect(page.url()).not.toContain('p=');
});

test('catalogo: vista previa al compartir, zoom permitido y busqueda de 16px', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', 'Collection Fe & Style');
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', 'https://collection-fe-and-style.netlify.app/compartir.jpg');
  expect(await page.locator('meta[name="viewport"]').getAttribute('content')).not.toMatch(/maximum-scale|user-scalable/);
  const img = await page.request.get('/compartir.jpg');
  expect(img.status()).toBe(200);
  expect(img.headers()['content-type']).toBe('image/jpeg');
  expect((await img.body()).length).toBeLessThan(300 * 1024); // WhatsApp ignora las vistas previas pesadas
  expect(await page.locator('#searchInput').evaluate(e => getComputedStyle(e).fontSize)).toBe('16px');
});

// Productos con tallas escritas de distintas formas, como estan en la base real
function tallasVarias(db) {
  const base = db.t.productos[1];
  [['T1', 'dama', 'Adidas', '36 1/2', '650'], ['T2', 'dama', 'Puma', '36.5', 'Q. 400.00'], ['T3', 'dama', 'Puma', '40 y 41', '1150'],
   ['T4', 'dama', 'Puma', 'M', '300'], ['T5', 'caballero', 'Nike', 'UNISEX 37', ''], ['T6', 'otras', '', '40 - Sin Caja', '500']]
    .forEach(([codigo, seccion, marca, talla, precio], i) => db.t.productos.push({ ...base, id: '00000000-0000-4000-8000-0000000001' + i + '0',
      codigo, seccion, marca, talla, precio, descripcion: 'Producto ' + codigo, created_at: '2026-12-1' + (i + 1) + 'T12:00:00Z' }));
}
const tallas = page => page.locator('#tallaFilters .filter-btn');
const codigos = async page => (await page.locator('.card-codigo').allTextContents()).map(c => c.replace('Cod: ', ''));

test('catalogo: filtro por talla', async ({ page, db }) => {
  tallasVarias(db);
  await page.goto('/');
  await expect(page.locator('.product-card')).toHaveCount(9);
  await abrirFiltros(page);
  // "36 1/2" y "36.5" son la misma; "40 y 41" cuenta en las dos; "UNISEX 37" y "40 - Sin Caja" cuentan; "100ml" no
  await expect(tallas(page)).toHaveText(['Todas las tallas', '36.5 (2)', '37 (2)', '40 (2)', '41 (2)', 'M (1)']);

  await page.locator('#sectionFilters .filter-btn', { hasText: 'Dama' }).click();
  await abrirFiltros(page);
  await expect(tallas(page)).toHaveText(['Todas las tallas', '36.5 (2)', '37 (1)', '40 (1)', '41 (1)', 'M (1)']);
  await tallas(page).filter({ hasText: '36.5' }).click();
  await expect(page.locator('.product-card')).toHaveCount(2);
  expect((await codigos(page)).sort()).toEqual(['T1', 'T2']);
  await expect(page.locator('#filterToggleBtn')).toHaveClass(/has-filter/);

  await abrirFiltros(page); // talla y marca juntas: las tallas se ajustan a la marca
  await marcas(page).filter({ hasText: 'Adidas' }).click();
  await abrirFiltros(page);
  await expect(tallas(page)).toHaveText(['Todas las tallas', '36.5 (1)']);
  expect(await codigos(page)).toEqual(['T1']);

  await page.locator('#sectionFilters .filter-btn', { hasText: 'Perfumes' }).click(); // en Perfumes no hay tallas
  await abrirFiltros(page);
  await expect(page.locator('#tallaFilters')).toBeHidden();
  await page.locator('#sectionFilters .filter-btn', { hasText: 'Todos' }).click(); // al cambiar de seccion vuelve a Todas
  await abrirFiltros(page);
  await expect(tallas(page).first()).toHaveClass(/active/);
  await expect(page.locator('.product-card')).toHaveCount(9);
});

test('catalogo: ordenar por precio', async ({ page, db }) => {
  tallasVarias(db);
  await page.goto('/');
  await expect(page.locator('.product-card')).toHaveCount(9);
  expect(await codigos(page)).toEqual(['T6', 'T5', 'T4', 'T3', 'T2', 'T1', 'P1', 'C1', 'D1']); // mas recientes
  await page.locator('#ordenSelect').selectOption('menor');
  // "Q. 400.00" se lee como 400; los sin precio (T5, P1, D1) al final, del mas reciente al mas viejo
  expect(await codigos(page)).toEqual(['T4', 'C1', 'T2', 'T6', 'T1', 'T3', 'T5', 'P1', 'D1']);
  await page.locator('#ordenSelect').selectOption('mayor');
  expect(await codigos(page)).toEqual(['T3', 'T1', 'T6', 'T2', 'C1', 'T4', 'T5', 'P1', 'D1']);
  await page.locator('#searchInput').fill('producto'); // junto con la busqueda
  expect(await codigos(page)).toEqual(['T3', 'T1', 'T6', 'T2', 'T4', 'T5']);
  await page.locator('#ordenSelect').selectOption('recientes');
  expect(await codigos(page)).toEqual(['T6', 'T5', 'T4', 'T3', 'T2', 'T1']);
});

test('portal de vendedoras: PIN incorrecto, vendedora inactiva y acceso correcto', async ({ page, db }) => {
  await page.goto('/vendedor.html');
  for (const [usuario, pin] of [['ana', '0000'], ['bea', '1111']]) { // bea esta inactiva
    await page.locator('#loginUsuario').fill(usuario);
    await page.locator('#loginPin').fill(pin);
    await page.getByRole('button', { name: 'Ingresar' }).click();
    await expect(page.locator('#loginError')).toHaveText('Usuario o PIN incorrecto');
  }
  await page.locator('#loginUsuario').fill('ana');
  await page.locator('#loginPin').fill('1234');
  await page.getByRole('button', { name: 'Ingresar' }).click();
  await expect(page.locator('#welcomeMsg')).toContainText('Hola, Ana');
  await expect(page.locator('.product-card')).toHaveCount(4);
  await expect(page.locator('.product-card').first()).toContainText('Q777');
  expect(db.escrituras).toEqual([]);

  await page.reload(); // la sesion se conserva
  await expect(page.locator('.product-card')).toHaveCount(4);
  db.sesiones = {}; // vencio, o le cambiaron el PIN
  await page.reload();
  await expect(page.locator('#loginError')).toContainText('Tu sesion vencio');
  await expect(page.locator('.product-card')).toHaveCount(0);
});

test('portal de vendedoras: 5 PIN equivocados bloquean, aunque despues sea el correcto', async ({ page }) => {
  await page.goto('/vendedor.html');
  await page.locator('#loginUsuario').fill('ana');
  for (const [pin, aviso] of [...Array(4).fill(['0000', 'Usuario o PIN incorrecto']), ['0000', 'Espera 15 minutos'], ['1234', 'Espera 15 minutos']]) {
    await page.locator('#loginPin').fill(pin);
    await page.getByRole('button', { name: 'Ingresar' }).click();
    await expect(page.locator('#loginBtn')).toBeEnabled();
    await expect(page.locator('#loginError')).toContainText(aviso);
  }
  await expect(page.locator('#mainContent')).toBeHidden();
});

test('portal de vendedoras: una sesion guardada de la version anterior pide entrar de nuevo', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('vendedor', JSON.stringify({ id: 'x', nombre: 'Ana' })));
  await page.goto('/vendedor.html');
  await expect(page.locator('#headerTitle')).toContainText('Tienda de Prueba');
  await expect(page.locator('#loginWrap')).toBeVisible();
});
