  function hexToRgba(hex, alpha) {
    const clean = (hex || '').replace('#', '').trim();
    if (clean.length !== 6) return `rgba(255, 255, 255, ${alpha})`;
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function ensureBaseStyles() {
    let globalEl = document.getElementById('cux-global-cleanup-style');
    if (!globalEl) {
      globalEl = document.createElement('style');
      globalEl.id = 'cux-global-cleanup-style';
      (document.head || document.documentElement).appendChild(globalEl);
    }
    globalEl.textContent = GLOBAL_CLEANUP_CSS;

    let customizerEl = document.getElementById('cux-customizer-style');
    if (!customizerEl) {
      customizerEl = document.createElement('style');
      customizerEl.id = 'cux-customizer-style';
      (document.head || document.documentElement).appendChild(customizerEl);
    }
    customizerEl.textContent = CUSTOMIZER_CSS;
  }

  function applyGlobalFlags() {
    const root = document.documentElement;
    root.dataset.cuxHideNavArrows = String(Boolean(cuxState.global.hideNavArrows));
    root.dataset.cuxHideNotifications = String(Boolean(cuxState.global.hideNotifications));
    root.dataset.cuxMinimalHome = String(Boolean(cuxState.global.minimalHome));
  }

  function clearThemeStyles() {
    const root = document.documentElement;
    delete root.dataset.cuxTheme;
    delete root.dataset.cuxHideNavArrows;
    delete root.dataset.cuxHideNotifications;
    delete root.dataset.cuxMinimalHome;
    delete root.dataset.cuxHideSidebar;
    delete root.dataset.cuxMinimalNav;
    delete root.dataset.cuxMinimalPlayer;
    delete root.dataset.cuxMinimalCovers;
    delete root.dataset.cuxHideClutter;
    delete root.dataset.cuxTermScanlines;
    delete root.dataset.cuxTermGlow;
    delete root.dataset.cuxTermPrefixes;
    delete root.dataset.cuxTermMonoCovers;

    const globalEl = document.getElementById('cux-global-cleanup-style');
    if (globalEl) globalEl.remove();

    const styleEl = document.getElementById('cux-theme-style');
    if (styleEl) styleEl.remove();

    const userStyleEl = document.getElementById('cux-user-custom-css');
    if (userStyleEl) userStyleEl.remove();
  }

  function applyTheme() {
    const theme = cuxState.theme || 'normal';

    if (theme === 'normal') {
      clearThemeStyles();
      return;
    }

    ensureBaseStyles();
    applyGlobalFlags();

    const cfg = cuxState[theme];
    if (!cfg) {
      clearThemeStyles();
      return;
    }

    const root = document.documentElement;
    root.dataset.cuxTheme = theme;
    root.dataset.cuxHideSidebar = String(Boolean(cfg.hideSidebar));
    root.dataset.cuxHideClutter = String(Boolean(cfg.hideClutter));

    if (theme === 'hyper-light') {
      root.dataset.cuxMinimalNav = String(Boolean(cfg.minimalNav));
      root.dataset.cuxMinimalPlayer = String(Boolean(cfg.minimalPlayer));
      root.dataset.cuxMinimalCovers = String(Boolean(cfg.minimalCovers));
      delete root.dataset.cuxTermScanlines;
      delete root.dataset.cuxTermGlow;
      delete root.dataset.cuxTermPrefixes;
      delete root.dataset.cuxTermMonoCovers;
    } else if (theme === 'terminal') {
      delete root.dataset.cuxMinimalNav;
      delete root.dataset.cuxMinimalPlayer;
      delete root.dataset.cuxMinimalCovers;
      root.dataset.cuxTermScanlines = String(Boolean(cfg.scanlines));
      root.dataset.cuxTermGlow = String(Boolean(cfg.glow));
      root.dataset.cuxTermPrefixes = String(Boolean(cfg.prefixes));
      root.dataset.cuxTermMonoCovers = String(Boolean(cfg.monoCovers));
    }

    const varsCss = `
html[data-cux-theme="${theme}"] {
  --cux-bg: ${cfg.bg};
  --cux-surface: ${cfg.surface};
  --cux-border: ${cfg.border};
  --cux-text: ${cfg.text};
  --cux-text-muted: ${cfg.textMuted};
  --cux-accent: ${cfg.accent};
  --cux-accent-soft: ${hexToRgba(cfg.accent, 0.16)};
  --cux-font: ${cfg.font};
  --cux-radius: ${Number(cfg.radius)}px;
  --cux-sidebar-width: ${Number(cfg.sidebarWidth)}px;
}
`;

    let styleEl = document.getElementById('cux-theme-style');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'cux-theme-style';
      (document.head || document.documentElement).appendChild(styleEl);
    }
    styleEl.textContent = varsCss + '\n' + (THEME_STYLES[theme] || '');

    let userStyleEl = document.getElementById('cux-user-custom-css');
    if (cfg.customCss && cfg.customCss.trim()) {
      if (!userStyleEl) {
        userStyleEl = document.createElement('style');
        userStyleEl.id = 'cux-user-custom-css';
        (document.head || document.documentElement).appendChild(userStyleEl);
      }
      userStyleEl.textContent = cfg.customCss;
    } else if (userStyleEl) {
      userStyleEl.remove();
    }
  }

  function setTheme(themeName) {
    if (THEME_STYLES[themeName] === undefined) return;
    cuxState.theme = themeName;
    saveState(cuxState);
    applyTheme();
    tagDomElements();
    if (typeof renderCustomizerBody === 'function') {
      renderCustomizerBody();
    }
  }
