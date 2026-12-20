const { defineConfig } = require('@playwright/test');

// Usa el Chrome instalado (no descarga navegadores) y sirve public/ tal cual.
// Todas las llamadas a Supabase se interceptan en supabase-simulado.js:
// estas pruebas NUNCA leen ni escriben en la base de produccion.
module.exports = defineConfig({
  testDir: '.',
  timeout: 45000,
  expect: { timeout: 8000 },
  fullyParallel: true,
  workers: 4,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://127.0.0.1:8090',
    channel: 'chrome',
    locale: 'es-GT',
    timezoneId: 'America/Guatemala',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure'
  },
  projects: [
    { name: 'celular', use: { viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true } },
    { name: 'computadora', use: { viewport: { width: 1280, height: 900 } } }
  ],
  webServer: {
    command: 'python -m http.server 8090 --bind 127.0.0.1 --directory ../public',
    url: 'http://127.0.0.1:8090/index.html',
    reuseExistingServer: true
  }
});
