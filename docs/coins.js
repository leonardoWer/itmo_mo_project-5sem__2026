/* Суммы в модели остаются текстом, в интерфейсе подставляем монету */
(() => {
  const src = new URL('coin.svg', document.currentScript.src).href;
  function decorate(node) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      if (node.matches('script,style,svg,.wallet b')) return;
      for (const child of [...node.childNodes]) decorate(child);
      return;
    }
    if (node.nodeType !== Node.TEXT_NODE || !node.data.includes('ϟ')) return;
    if (node.parentElement?.closest('script,style,svg,.wallet b')) return;
    if (node.parentElement?.closest('option')) {
      node.data = node.data.replaceAll('ϟ', '🪙');
      return;
    }
    const parts = node.data.split('ϟ');
    const fragment = document.createDocumentFragment();
    parts.forEach((text, i) => {
      if (i) {
        const coin = document.createElement('span');
        coin.className = 'depot-coin';
        coin.setAttribute('role', 'img');
        coin.setAttribute('aria-label', 'Игровая валюта');
        coin.style.cssText = 'display:inline-block;width:1.28em;height:1.34em;vertical-align:-.31em;flex:none;pointer-events:none;background:url("'+src+'") center/contain no-repeat';
        fragment.append(coin);
      }
      fragment.append(text);
    });
    node.replaceWith(fragment);
  }
  decorate(document.body);
  new MutationObserver(records => {
    for (const record of records) {
      for (const node of record.addedNodes) if (node.isConnected) decorate(node);
    }
  }).observe(document.body,{childList:true,subtree:true});
})();
