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
});
