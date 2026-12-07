  const NAV_ARROW_RE = /retour|pr[eé]c[eé]dent|suivant|avancer|back|forward|history/i;
  const NOTIF_RE = /notif|cloche|bell|alerte/i;
  const NONESSENTIAL_NAV_RE = /^(explorer|podcasts?|radios?|livres?\s*audio|audiobooks?|concerts?|offres?|abonnement|famille|cadeau|gift|blind\s*test|shaker|club|t[eé]l[eé]charger)/i;
  const NONESSENTIAL_HREF_RE = /\/(channels\/explore|podcasts|shows|audiobooks|radios|concerts|offers|channels\/module)/i;
  const PLAYER_EXTRA_RE = /paroles|lyrics|cast|chromecast|connect|qualit[eé]|audio.?setting|equalizer|[eé]galiseur|partager|share/i;
  const HOME_KEEP_RE = /[eé]cout[eé]s?\s+r[eé]cemment|r[eé]cemment\s+[eé]cout|recently\s+played|\bflow\b|mixe?s?\s+inspir[eé]s?\s+par|mixes?\s+inspired\s+by/i;
  const NON_HOME_URL_RE = /\/(playlist|album|artist|track|search|profile|loved|favorites|show|episode|podcast|explore|radio|channels\/explore|channels\/podcasts)/i;

  function isHomePage() {
    const fullUrl = (location.pathname || '') + (location.hash || '');
    if (NON_HOME_URL_RE.test(fullUrl)) return false;

    // Verifier si le lien Accueil / Home est actif dans la sidebar
    const activeNav = document.querySelector('#page_sidebar [aria-current="page"], aside [aria-current="page"], nav [aria-current="page"]');
    if (activeNav) {
      const txt = (activeNav.textContent || '').trim().toLowerCase();
      if (txt === 'accueil' || txt === 'home' || txt === 'musique' || txt === 'music') {
        return true;
      }
    }

    const cleanPath = (location.pathname || '').replace(/\/+$/, '');
    const cleanHash = (location.hash || '').replace(/^#\/?/, '').replace(/\/+$/, '');
    const isLocaleOnlyPath = cleanPath === '' || /^\/[a-z]{2}(-[a-z]{2})?(\/home)?$/i.test(cleanPath);
    const isHomeHash = cleanHash === '' || cleanHash === 'home';
    return isLocaleOnlyPath && isHomeHash;
  }

  function clearHomeFilterMarks() {
    document.querySelectorAll('[data-cux-home-hide]').forEach((el) => {
      el.removeAttribute('data-cux-home-hide');
    });
  }

  function isVerticalFeedContainer(parent, childSet) {
    if (childSet.size < 2) return false;
    const items = Array.from(childSet);
    const rects = items
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 350 && r.height > 40);
    if (rects.length < 2) return false;

    // Verifier que les blocs sont empiles verticalement (pas des cartes cote a cote)
    rects.sort((a, b) => a.top - b.top);
    let verticalSteps = 0;
    for (let i = 1; i < rects.length; i++) {
      if (rects[i].top - rects[i - 1].top > 40) {
        verticalSteps++;
      }
    }
    return verticalSteps >= 1;
  }

  function findHomeFeedContainer(rootContainer) {
    // Cibler uniquement les titres de sections (h2) et ignorer les titres de cartes (h3)
    const sectionHeadings = Array.from(
      rootContainer.querySelectorAll('h2, [role="heading"][aria-level="2"]')
    ).filter((h) => !isInsidePlayerOrDrawer(h) && (h.textContent || '').trim().length > 0);

    if (sectionHeadings.length < 2) return null;

    const parentToChildren = new Map();

    for (const h of sectionHeadings) {
      let node = h;
      while (node && node !== rootContainer && node.parentElement && node.parentElement !== document.body) {
        const parent = node.parentElement;
        if (!parentToChildren.has(parent)) {
          parentToChildren.set(parent, new Set());
        }
        parentToChildren.get(parent).add(node);
        node = parent;
      }
    }

    // Choisir le conteneur vertical le plus proche qui regroupe le plus de sections h2
    let bestParent = null;
    let bestScore = -1;

    for (const [parent, childSet] of parentToChildren.entries()) {
      if (!isVerticalFeedContainer(parent, childSet)) continue;
      let depth = 0;
      let cur = parent;
      while (cur && cur !== rootContainer) { depth++; cur = cur.parentElement; }
      const score = childSet.size * 1000 + depth;
      if (score > bestScore) {
        bestScore = score;
        bestParent = parent;
      }
    }

    return bestParent;
  }

  function filterHomeSections() {
    if ((cuxState.theme || 'normal') === 'normal' || !cuxState.global.minimalHome || !isHomePage()) {
      clearHomeFilterMarks();
      return;
    }

    const container =
      document.querySelector('#page_content') ||
      document.querySelector('main') ||
      document.querySelector('#dzr-app') ||
      document.body;
    if (!container) return;

    const feed = findHomeFeedContainer(container);
    if (!feed) return;

    const blocks = Array.from(feed.children);
    for (const block of blocks) {
      if (isInsidePlayerOrDrawer(block)) continue;

      const h2List = Array.from(block.querySelectorAll('h2, [role="heading"][aria-level="2"]'));
      const h2Text = h2List.map((h) => (h.textContent || '').trim()).join(' ');
      const hasFlowWidget =
        h2List.length === 0 &&
        Boolean(block.querySelector('[data-testid*="flow" i], a[href*="/flow"]'));

      if (HOME_KEEP_RE.test(h2Text) || hasFlowWidget) {
        block.removeAttribute('data-cux-home-hide');
      } else {
        block.setAttribute('data-cux-home-hide', 'true');
      }
    }
  }

  function isInsidePlayerOrDrawer(el) {
    return Boolean(
      el.closest('#page_player, [data-testid="player"], footer, #cux-drawer')
    );
  }

  function tagDomElements() {
    // 1. Fleches de navigation (< >) en haut a gauche + cloche de notifications
    const buttons = document.querySelectorAll('button, [role="button"]');
    for (const btn of buttons) {
      if (isInsidePlayerOrDrawer(btn)) continue;

      const meta = [
        btn.getAttribute('aria-label') || '',
        btn.getAttribute('title') || '',
        btn.getAttribute('data-testid') || '',
        btn.id || ''
      ].join(' ');

      const rect = btn.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;

      // Notifications (partout dans la zone superieure)
      if (rect.top < 110 && NOTIF_RE.test(meta)) {
        btn.setAttribute('data-cux-hidden-notif', 'true');
        continue;
      }

      // Fleches retour / suivant en haut a gauche
      if (rect.top < 110 && rect.left < 420 && NAV_ARROW_RE.test(meta)) {
        btn.setAttribute('data-cux-hidden-nav', 'true');
        continue;
      }
    }

    // Secours pour les 2 fleches < > si Deezer n'a pas d'aria-label texte
    const topLeftContainers = document.querySelectorAll('#page_sidebar div, aside div, header div, #page_topbar div');
    for (const box of topLeftContainers) {
      if (isInsidePlayerOrDrawer(box)) continue;
      if (box.children.length !== 2) continue;
      const c0 = box.children[0];
      const c1 = box.children[1];
      if (c0.tagName !== 'BUTTON' || c1.tagName !== 'BUTTON') continue;
      if (c0.textContent.trim() !== '' || c1.textContent.trim() !== '') continue;
      if (!c0.querySelector('svg') || !c1.querySelector('svg')) continue;
      const rect = box.getBoundingClientRect();
      if (rect.top < 110 && rect.left < 380 && rect.width > 20 && rect.width < 130) {
        box.setAttribute('data-cux-hidden-nav', 'true');
      }
    }

    // 2. Liens secondaires de la sidebar (pour Hyper Light)
    const navLinks = document.querySelectorAll('#page_sidebar a, aside a, nav a, #page_sidebar li, aside li');
    for (const el of navLinks) {
      if (isInsidePlayerOrDrawer(el)) continue;
      const text = (el.textContent || '').trim();
      const href = el.getAttribute('href') || '';
      if (NONESSENTIAL_NAV_RE.test(text) || NONESSENTIAL_HREF_RE.test(href)) {
        const item = el.closest('li') || el;
        item.setAttribute('data-cux-nonessential-nav', 'true');
      }
    }

    // 3. Boutons secondaires du lecteur (pour Hyper Light minimalPlayer)
    const playerButtons = document.querySelectorAll('#page_player button, [data-testid="player"] button, footer button');
    for (const btn of playerButtons) {
      const meta = [
        btn.getAttribute('aria-label') || '',
        btn.getAttribute('title') || '',
        btn.getAttribute('data-testid') || ''
      ].join(' ');
      if (PLAYER_EXTRA_RE.test(meta)) {
        btn.setAttribute('data-cux-player-extra', 'true');
      }
    }

    // 4. Filtrage de la page Accueil (Ecoutes recemment, Flow, Mixes inspires par)
    filterHomeSections();
  }

  let cleanerTimer = null;
  function scheduleDomCleanup() {
    if (cleanerTimer) return;
    cleanerTimer = setTimeout(() => {
      cleanerTimer = null;
      tagDomElements();
    }, 250);
  }

  function startDomCleaner() {
    tagDomElements();
    window.addEventListener('popstate', scheduleDomCleanup);
    window.addEventListener('hashchange', scheduleDomCleanup);
    const observer = new MutationObserver(scheduleDomCleanup);
    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
  }
