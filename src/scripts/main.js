  // Ponts appeles depuis le menu natif Electron (≡ Deezer > Themes)
  window.__CUX_SET_THEME__ = (themeName) => {
    setTheme(themeName);
  };

  window.__CUX_OPEN_CUSTOMIZER__ = () => {
    openCustomizer();
  };

  function bootstrap() {
    ensureBaseStyles();
    applyTheme();
    initShortcuts();
    startDomCleaner();
    console.log('[Deezer Custom UX] Charge (theme=' + cuxState.theme + ').');
  }

  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', bootstrap, { once: true });
  } else {
    bootstrap();
  }
