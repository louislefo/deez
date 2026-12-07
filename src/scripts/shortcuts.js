  function isTypingTarget(el) {
    if (!el) return false;
    const tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
  }

  function initShortcuts() {
    window.addEventListener('keydown', (e) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const k = e.key.toLowerCase();
        if (k === 'c') {
          e.preventDefault();
          toggleCustomizer();
          return;
        }
        if (k === '1') {
          e.preventDefault();
          setTheme('normal');
          return;
        }
        if (k === '2') {
          e.preventDefault();
          setTheme('hyper-light');
          return;
        }
        if (k === '3') {
          e.preventDefault();
          setTheme('terminal');
          return;
        }
      }

      if (e.key === 'Escape') {
        closeCustomizer();
        return;
      }

      if (isTypingTarget(document.activeElement)) return;

      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const searchInput =
          document.querySelector('input[type="search"]') ||
          document.querySelector('[data-testid="search-input"] input') ||
          document.querySelector('input[placeholder*="Rechercher"], input[placeholder*="Search"]');
        if (searchInput) {
          e.preventDefault();
          searchInput.focus();
          searchInput.select();
        }
      }
    });
  }
