  const CUX_STORAGE_KEY = 'cux_studio_v3';

  const TERMINAL_PRESETS = {
    'phosphor-green': {
      label: 'Vert Phosphore',
      bg: '#070a08',
      surface: '#0c110e',
      border: '#1c3d28',
      text: '#ccffda',
      textMuted: '#6aa37c',
      accent: '#22ff66'
    },
    'amber-crt': {
      label: 'Ambre CRT',
      bg: '#0c0905',
      surface: '#140f08',
      border: '#473210',
      text: '#ffe4b3',
      textMuted: '#b88940',
      accent: '#ffb000'
    },
    'cyber-cyan': {
      label: 'Cyber Cyan',
      bg: '#060a0e',
      surface: '#0b1219',
      border: '#123b4d',
      text: '#d6f7ff',
      textMuted: '#5d9fb3',
      accent: '#00e5ff'
    },
    'dracula-mono': {
      label: 'Dracula Mono',
      bg: '#0f1016',
      surface: '#161822',
      border: '#322c4d',
      text: '#f0eeff',
      textMuted: '#8f88b8',
      accent: '#bd93f9'
    },
    'monochrome': {
      label: 'Monochrome',
      bg: '#050505',
      surface: '#0e0e0e',
      border: '#333333',
      text: '#f2f2f2',
      textMuted: '#8c8c8c',
      accent: '#ffffff'
    }
  };

  const HYPER_LIGHT_PRESETS = {
    'minimal-dark': {
      label: 'Sombre Minimal',
      bg: '#0b0b0d',
      surface: '#111115',
      border: '#1f1f26',
      text: '#ededf0',
      textMuted: '#80808c',
      accent: '#ffffff'
    },
    'pure-light': {
      label: 'Clair Pur',
      bg: '#fafafa',
      surface: '#ffffff',
      border: '#e6e6eb',
      text: '#141418',
      textMuted: '#6f6f7a',
      accent: '#141418'
    },
    'warm-paper': {
      label: 'Papier Chaud',
      bg: '#f6f3ee',
      surface: '#fcfaf7',
      border: '#e4ddd2',
      text: '#1e1b18',
      textMuted: '#78716c',
      accent: '#292524'
    }
  };

  const DEFAULT_STATE = {
    theme: 'normal',
    global: {
      hideNavArrows: true,
      hideNotifications: true,
      minimalHome: true
    },
    'hyper-light': {
      ...HYPER_LIGHT_PRESETS['minimal-dark'],
      font: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      radius: 6,
      sidebarWidth: 175,
      hideSidebar: false,
      minimalNav: true,
      minimalPlayer: true,
      minimalCovers: false,
      hideClutter: true,
      customCss: ''
    },
    'terminal': {
      ...TERMINAL_PRESETS['phosphor-green'],
      font: '"Cascadia Code", "JetBrains Mono", Consolas, "Courier New", monospace',
      radius: 0,
      sidebarWidth: 205,
      hideSidebar: false,
      hideClutter: true,
      scanlines: true,
      glow: true,
      prefixes: true,
      monoCovers: false,
      customCss: ''
    }
  };

  function cloneDefaults() {
    return JSON.parse(JSON.stringify(DEFAULT_STATE));
  }

  function loadState() {
    const base = cloneDefaults();
    try {
      const raw = localStorage.getItem(CUX_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.theme) base.theme = parsed.theme;
        if (parsed.global) base.global = { ...base.global, ...parsed.global };
        if (parsed['hyper-light']) base['hyper-light'] = { ...base['hyper-light'], ...parsed['hyper-light'] };
        if (parsed['terminal']) base['terminal'] = { ...base['terminal'], ...parsed['terminal'] };
      }
    } catch {}
    if (typeof window.__CUX_INITIAL_THEME__ === 'string' && THEME_STYLES[window.__CUX_INITIAL_THEME__] !== undefined) {
      base.theme = window.__CUX_INITIAL_THEME__;
    }
    return base;
  }

  function saveState(state) {
    try {
      localStorage.setItem(CUX_STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      console.warn('[Deezer Custom UX] Sauvegarde impossible:', err);
    }
  }

  const cuxState = loadState();
