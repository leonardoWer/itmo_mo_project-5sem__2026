(() => {
  const script = document.currentScript;
  const root = new URL('./', script.src);
  const versions = [
    { id: 'mini-game', label: 'Последний рейс', entry: 'mini-game/index.html' },
    { id: 'prototype', label: 'Прототип депо', entry: 'prototype/index.html' },
    { id: 'prototype-v2', label: 'Ночная смена V2', entry: 'prototype-v2/index.html' },
    { id: 'release', label: 'Релиз · позже' },
    { id: 'presentation', label: 'Презентация', entry: 'presentation/index.html' },
  ];
  const menu = document.createElement('div');
  menu.className = 'version-switch';
  const nav = document.createElement('nav');
  nav.id = 'game-versions';
  nav.setAttribute('aria-label', 'Версии игры');
  for (const version of versions) {
    const item = document.createElement(version.entry ? 'a' : 'span');
    item.textContent = version.label;
    if (version.entry) {
      const entry = root.protocol === 'file:' ? version.entry : version.entry.replace('index.html', '');
      item.href = new URL(entry, root);
    }
    if (version.id === script.dataset.version) item.setAttribute('aria-current', 'page');
    nav.append(item);
  }
  const button = document.createElement('button');
  button.type = 'button';
  button.innerHTML = '<span aria-hidden="true">▦</span><span>Версии</span>';
  button.setAttribute('aria-label', 'Версии игры');
  button.setAttribute('aria-controls', nav.id);
  let timer;
  function show(open) {
    clearTimeout(timer);
    nav.hidden = !open;
    menu.toggleAttribute('data-open', open);
    button.setAttribute('aria-expanded', String(open));
  }
  function closeLater() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!menu.matches(':hover') && !menu.contains(document.activeElement)) show(false);
    }, 350);
  }
  menu.append(button, nav);
  document.body.append(menu);
  show(false);
  if (!sessionStorageSeen()) {
    menu.setAttribute('data-intro', '');
    setTimeout(() => menu.removeAttribute('data-intro'), 2200);
  }
  function sessionStorageSeen() {
    try {
      const key = 'night-shift-versions-seen';
      const seen = sessionStorage.getItem(key);
      sessionStorage.setItem(key, '1');
      return seen;
    } catch { return false; }
  }
  menu.addEventListener('pointerenter', event => {
    if (event.pointerType === 'mouse') show(true);
  });
  menu.addEventListener('pointerleave', closeLater);
  menu.addEventListener('focusout', closeLater);
  button.addEventListener('click', event => {
    if (event.pointerType === 'mouse' && menu.matches(':hover')) show(true);
    else show(nav.hidden);
  });
  menu.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !nav.hidden) {
      show(false);
      button.focus();
    }
  });
  document.addEventListener('pointerdown', event => {
    if (!menu.contains(event.target)) show(false);
  });
})();
