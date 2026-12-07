  const FONT_CHOICES = [
    { label: 'Systeme (sans-serif)', value: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' },
    { label: 'Cascadia / JetBrains Mono', value: '"Cascadia Code", "JetBrains Mono", Consolas, "Courier New", monospace' },
    { label: 'Consolas / Monospace', value: 'Consolas, "Courier New", monospace' },
    { label: 'Segoe UI', value: '"Segoe UI", Tahoma, sans-serif' }
  ];

  function openCustomizer() {
    ensureCustomizerMounted();
    renderCustomizerBody();
    document.getElementById('cux-drawer-backdrop')?.classList.add('is-open');
    document.getElementById('cux-drawer')?.classList.add('is-open');
  }

  function closeCustomizer() {
    document.getElementById('cux-drawer-backdrop')?.classList.remove('is-open');
    document.getElementById('cux-drawer')?.classList.remove('is-open');
  }

  function toggleCustomizer() {
    const drawer = document.getElementById('cux-drawer');
    if (drawer && drawer.classList.contains('is-open')) {
      closeCustomizer();
    } else {
      openCustomizer();
    }
  }

  function createSection(title) {
    const sec = document.createElement('div');
    sec.className = 'cux-section';
    const h = document.createElement('div');
    h.className = 'cux-section-title';
    h.textContent = title;
    sec.appendChild(h);
    return sec;
  }

  function addColorField(parent, labelText, value, onChange) {
    const row = document.createElement('div');
    row.className = 'cux-field-row';
    const lbl = document.createElement('label');
    lbl.textContent = labelText;
    const input = document.createElement('input');
    input.type = 'color';
    input.value = value;
    input.addEventListener('input', () => onChange(input.value));
    row.appendChild(lbl);
    row.appendChild(input);
    parent.appendChild(row);
  }

  function addCheckboxField(parent, labelText, checked, onChange) {
    const row = document.createElement('div');
    row.className = 'cux-field-row';
    const id = 'cux-chk-' + Math.random().toString(36).slice(2, 8);
    const lbl = document.createElement('label');
    lbl.htmlFor = id;
    lbl.textContent = labelText;
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.id = id;
    input.checked = Boolean(checked);
    input.addEventListener('change', () => onChange(input.checked));
    row.appendChild(lbl);
    row.appendChild(input);
    parent.appendChild(row);
  }

  function addRangeField(parent, labelText, value, min, max, unit, onChange) {
    const row = document.createElement('div');
    row.className = 'cux-field-row';
    const lbl = document.createElement('label');
    lbl.textContent = `${labelText} (${value}${unit})`;
    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.value = String(value);
    input.addEventListener('input', () => {
      lbl.textContent = `${labelText} (${input.value}${unit})`;
      onChange(Number(input.value));
    });
    row.appendChild(lbl);
    row.appendChild(input);
    parent.appendChild(row);
  }

  function renderCustomizerBody() {
    const body = document.getElementById('cux-drawer-body');
    if (!body) return;
    body.innerHTML = '';

    const theme = cuxState.theme || 'normal';

    // 1. Selecteur de theme
    const themeSec = createSection('Mode actif');
    const tabs = document.createElement('div');
    tabs.className = 'cux-theme-tabs';
    [
      { id: 'normal', label: 'Normal' },
      { id: 'hyper-light', label: 'Hyper Light' },
      { id: 'terminal', label: 'Terminal' }
    ].forEach((t) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cux-theme-tab' + (theme === t.id ? ' is-active' : '');
      btn.textContent = t.label;
      btn.addEventListener('click', () => setTheme(t.id));
      tabs.appendChild(btn);
    });
    themeSec.appendChild(tabs);
    body.appendChild(themeSec);

    if (theme === 'normal') {
      const info = createSection('Mode Normal');
      const p = document.createElement('div');
      p.className = 'cux-hint';
      p.textContent = '100 % Deezer d origine : aucune modification appliquee. Choisis Hyper Light ou Terminal pour activer tes themes et filtres.';
      info.appendChild(p);
      body.appendChild(info);
      return;
    }

    // 2. Options communes aux themes personnalises (Hyper Light & Terminal)
    const globalSec = createSection('Commun (Hyper Light & Terminal)');
    addCheckboxField(globalSec, 'Masquer les fleches < > en haut a gauche', cuxState.global.hideNavArrows, (v) => {
      cuxState.global.hideNavArrows = v;
      saveState(cuxState);
      applyGlobalFlags();
      tagDomElements();
    });
    addCheckboxField(globalSec, 'Masquer les notifications', cuxState.global.hideNotifications, (v) => {
      cuxState.global.hideNotifications = v;
      saveState(cuxState);
      applyGlobalFlags();
      tagDomElements();
    });
    addCheckboxField(globalSec, 'Accueil : uniquement Recents, Flow et Mixes', cuxState.global.minimalHome, (v) => {
      cuxState.global.minimalHome = v;
      saveState(cuxState);
      applyGlobalFlags();
      tagDomElements();
    });
    body.appendChild(globalSec);

    const cfg = cuxState[theme];
    const updateCfg = (patch) => {
      Object.assign(cfg, patch);
      saveState(cuxState);
      applyTheme();
    };

    // 3. Presets rapides
    const presetMap = theme === 'terminal' ? TERMINAL_PRESETS : HYPER_LIGHT_PRESETS;
    const presetSec = createSection('Palettes rapides');
    const presetsWrap = document.createElement('div');
    presetsWrap.className = 'cux-presets';
    Object.values(presetMap).forEach((preset) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cux-preset-btn';
      btn.textContent = preset.label;
      btn.addEventListener('click', () => {
        updateCfg({
          bg: preset.bg,
          surface: preset.surface,
          border: preset.border,
          text: preset.text,
          textMuted: preset.textMuted,
          accent: preset.accent
        });
        renderCustomizerBody();
      });
      presetsWrap.appendChild(btn);
    });
    presetSec.appendChild(presetsWrap);
    body.appendChild(presetSec);

    // 4. Options specifiques au theme
    if (theme === 'hyper-light') {
      const hlSec = createSection('Reduction maximale (Hyper Light)');
      addCheckboxField(hlSec, 'Masquer liens secondaires (Explorer, Podcasts...)', cfg.minimalNav, (v) => updateCfg({ minimalNav: v }));
      addCheckboxField(hlSec, 'Lecteur minimal (garder uniquement l essentiel)', cfg.minimalPlayer, (v) => updateCfg({ minimalPlayer: v }));
      addCheckboxField(hlSec, 'Masquer completement la sidebar (Ultra Zen)', cfg.hideSidebar, (v) => updateCfg({ hideSidebar: v }));
      addCheckboxField(hlSec, 'Masquer les pochettes (texte pur)', cfg.minimalCovers, (v) => updateCfg({ minimalCovers: v }));
      addCheckboxField(hlSec, 'Masquer bannieres et promos', cfg.hideClutter, (v) => updateCfg({ hideClutter: v }));
      body.appendChild(hlSec);
    } else if (theme === 'terminal') {
      const termSec = createSection('Options Terminal');
      addCheckboxField(termSec, 'Effet scanlines CRT', cfg.scanlines, (v) => updateCfg({ scanlines: v }));
      addCheckboxField(termSec, 'Lueur phosphore sur les titres', cfg.glow, (v) => updateCfg({ glow: v }));
      addCheckboxField(termSec, 'Prefixes CLI "> " dans le menu', cfg.prefixes, (v) => updateCfg({ prefixes: v }));
      addCheckboxField(termSec, 'Pochettes monochromes', cfg.monoCovers, (v) => updateCfg({ monoCovers: v }));
      addCheckboxField(termSec, 'Masquer la sidebar', cfg.hideSidebar, (v) => updateCfg({ hideSidebar: v }));
      addCheckboxField(termSec, 'Masquer bannieres et promos', cfg.hideClutter, (v) => updateCfg({ hideClutter: v }));
      body.appendChild(termSec);
    }

    // 5. Couleurs personnalisees
    const colorSec = createSection('Couleurs');
    addColorField(colorSec, 'Fond principal', cfg.bg, (v) => updateCfg({ bg: v }));
    addColorField(colorSec, 'Surface (sidebar / lecteur)', cfg.surface, (v) => updateCfg({ surface: v }));
    addColorField(colorSec, 'Bordures', cfg.border, (v) => updateCfg({ border: v }));
    addColorField(colorSec, 'Texte principal', cfg.text, (v) => updateCfg({ text: v }));
    addColorField(colorSec, 'Couleur d accent', cfg.accent, (v) => updateCfg({ accent: v }));
    body.appendChild(colorSec);

    // 6. Typographie & Geometrie
    const geoSec = createSection('Typographie et mise en page');
    const fontRow = document.createElement('div');
    fontRow.className = 'cux-field-row';
    const fontLbl = document.createElement('label');
    fontLbl.textContent = 'Police';
    const fontSel = document.createElement('select');
    FONT_CHOICES.forEach((f) => {
      const opt = document.createElement('option');
      opt.value = f.value;
      opt.textContent = f.label;
      if (cfg.font === f.value) opt.selected = true;
      fontSel.appendChild(opt);
    });
    fontSel.addEventListener('change', () => updateCfg({ font: fontSel.value }));
    fontRow.appendChild(fontLbl);
    fontRow.appendChild(fontSel);
    geoSec.appendChild(fontRow);

    addRangeField(geoSec, 'Arrondis', cfg.radius, 0, 20, 'px', (v) => updateCfg({ radius: v }));
    addRangeField(geoSec, 'Largeur sidebar', cfg.sidebarWidth, 150, 260, 'px', (v) => updateCfg({ sidebarWidth: v }));
    body.appendChild(geoSec);

    // 7. CSS libre
    const cssSec = createSection('CSS personnalise libre');
    const ta = document.createElement('textarea');
    ta.className = 'cux-textarea';
    ta.placeholder = '/* Ajoute ici tes propres regles CSS... */';
    ta.value = cfg.customCss || '';
    ta.addEventListener('input', () => updateCfg({ customCss: ta.value }));
    cssSec.appendChild(ta);
    body.appendChild(cssSec);
  }

  function ensureCustomizerMounted() {
    if (document.getElementById('cux-drawer')) return;

    const backdrop = document.createElement('div');
    backdrop.id = 'cux-drawer-backdrop';
    backdrop.addEventListener('click', closeCustomizer);

    const drawer = document.createElement('div');
    drawer.id = 'cux-drawer';

    const header = document.createElement('div');
    header.className = 'cux-d-header';
    const title = document.createElement('h2');
    title.textContent = 'Personnalisation Deezer';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'cux-d-close';
    closeBtn.textContent = 'Fermer';
    closeBtn.addEventListener('click', closeCustomizer);
    header.appendChild(title);
    header.appendChild(closeBtn);

    const body = document.createElement('div');
    body.id = 'cux-drawer-body';
    body.className = 'cux-d-body';

    const footer = document.createElement('div');
    footer.className = 'cux-d-footer';
    const hint = document.createElement('span');
    hint.className = 'cux-hint';
    hint.textContent = 'Raccourcis: Alt+C, Alt+1/2/3';
    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'cux-btn-secondary';
    resetBtn.textContent = 'Reinitialiser';
    resetBtn.addEventListener('click', () => {
      const t = cuxState.theme;
      if (t && DEFAULT_STATE[t]) {
        cuxState[t] = JSON.parse(JSON.stringify(DEFAULT_STATE[t]));
        saveState(cuxState);
        applyTheme();
        renderCustomizerBody();
      }
    });
    footer.appendChild(hint);
    footer.appendChild(resetBtn);

    drawer.appendChild(header);
    drawer.appendChild(body);
    drawer.appendChild(footer);

    document.body.appendChild(backdrop);
    document.body.appendChild(drawer);
  }
