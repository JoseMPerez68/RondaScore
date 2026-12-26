// Textos en singular y plural, traducciones completas y avisos
const { test, expect } = require('@playwright/test');
const { loadApp } = require('./helpers');

test('singular y plural de los puntos en los tres idiomas', async ({ page }) => {
  await loadApp(page);
  const out = await page.evaluate(() => {
    const v = window.cartaVm, r = {};
    for (const l of ['es', 'ca', 'en']) {
      v.setLang(l);
      r[l] = [v.t('a_puntos', { a: 1 }), v.t('a_puntos', { a: 0 }), v.t('winner_meta', { n: 1, pts: 1 }), v.t('winner_meta', { n: 2, pts: 5 })];
    }
    return r;
  });
  expect(out).toEqual({
    es: ['1 punto', '0 puntos', '1 ronda · 1 punto', '2 rondas · 5 puntos'],
    ca: ['1 punt', '0 punts', '1 ronda · 1 punt', '2 rondes · 5 punts'],
    en: ['1 point', '0 points', '1 round · 1 point', '2 rounds · 5 points'],
  });
});

test('los tres idiomas tienen las mismas claves y las mismas variables', async ({ page }) => {
  await loadApp(page);
  const diff = await page.evaluate(() => {
    const vars = s => [...new Set([...s.matchAll(/\{(\w+)/g)].map(m => m[1]))].sort().join();
    const out = [];
    for (const l of ['ca', 'en']) {
      for (const k of new Set([...Object.keys(I18N.es), ...Object.keys(I18N[l])])) {
        if (I18N.es[k] == null || I18N[l][k] == null) out.push(l + ' falta ' + k);
        else if (vars(I18N.es[k]) !== vars(I18N[l][k])) out.push(l + ' variables ' + k);
      }
    }
    return out;
  });
  expect(diff).toEqual([]);
});

test('sin jugadores, el texto nombra el botón que se ve', async ({ page }) => {
  await loadApp(page);
  for (const l of ['es', 'ca', 'en']) {
    await page.evaluate(x => { const v = window.cartaVm; v.cookieConsent = 'rejected'; v.setLang(x); v.openSetup(); v.setupNext(); }, l);
    const label = await page.evaluate(() => window.cartaVm.t('nuevo_2'));
    await expect(page.getByRole('button', { name: label, exact: true })).toBeVisible();
    await expect(page.getByRole('dialog')).toContainText('"' + label + '"');
    await page.evaluate(() => window.cartaVm.closeSetup());
  }
});

test('si no se puede copiar o instalar, la app lo dice', async ({ page }) => {
  await loadApp(page);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('no')) } });
    return window.cartaVm.mesaCopyCode();
  });
  await expect(page.locator('.toast')).toHaveText(await page.evaluate(() => window.cartaVm.t('toast_copy_failed')));
  await page.evaluate(() => { window._pwaInstallPrompt = null; window.cartaVm.installApp(); });
  await expect(page.locator('.toast')).toContainText('menú del navegador');
});
