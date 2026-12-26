const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './specs',
  timeout: 30000,
  webServer: { command: 'node server.js', url: 'http://localhost:7777/', reuseExistingServer: true },
  use: {
    headless: true,
    locale: 'es-ES',
    // Chromium de Playwright, o el que indique CHROMIUM_PATH
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
    // Limpiar localStorage entre tests
    storageState: { cookies: [], origins: [] },
  },
  reporter: [['list'], ['json', { outputFile: 'results.json' }]],
});
