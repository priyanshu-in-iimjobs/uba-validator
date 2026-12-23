// Runs in the inspector page's own JavaScript world, before its scripts, so every WebSocket the
// page opens is watched. It only copies incoming messages; the page sees no difference.
(() => {
  const Native = window.WebSocket;
  const forward = (url, data) => {
    if (typeof data === 'string') window.postMessage({ source: 'uba-validator', url, data }, '*');
    else if (data instanceof Blob) data.text().then(t => forward(url, t));
    else if (data instanceof ArrayBuffer) forward(url, new TextDecoder().decode(data));
  };
  window.WebSocket = class extends Native {
    constructor(url, protocols) {
      super(url, protocols);
      this.addEventListener('message', e => forward(String(url), e.data));
    }
  };
})();
