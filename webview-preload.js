const { ipcRenderer } = require('electron');

(() => {
  if (!process.isMainFrame) return;

  let lastFillRequest = 0;
  function isPasswordField(node) {
    return node && node.tagName === 'INPUT' && node.type === 'password';
  }
  function requestFill() {
    const now = Date.now();
    if (now - lastFillRequest < 1800) return;
    lastFillRequest = now;
    ipcRenderer.sendToHost('password-fill-request', {});
  }
  function usernameFor(form, passwordInput) {
    const fields = Array.from((form || document).querySelectorAll('input'));
    const explicit = fields.find(x => x.autocomplete === 'username' || x.type === 'email');
    if (explicit) return explicit.value || '';
    const before = fields.filter(x => x !== passwordInput && !['password','hidden','submit','button','checkbox','radio'].includes(x.type));
    const visible = before.filter(x => x.offsetWidth || x.offsetHeight || x.getClientRects().length);
    return visible.length ? visible[visible.length - 1].value || '' : '';
  }
  document.addEventListener('focusin', (event) => {
    if (isPasswordField(event.target)) requestFill();
  }, true);
  document.addEventListener('submit', (event) => {
    const form = event.target;
    if (!form || !form.querySelectorAll) return;
    const passwordInput = form.querySelector('input[type="password"]');
    if (!passwordInput || !passwordInput.value) return;
    ipcRenderer.sendToHost('password-candidate', {
      username: usernameFor(form, passwordInput),
      password: passwordInput.value
    });
  }, true);
  ipcRenderer.on('password-fill', (_event, credentials) => {
    if (!credentials || typeof credentials.password !== 'string') return;
    const fields = Array.from(document.querySelectorAll('input'));
    const passwordInput = document.activeElement && isPasswordField(document.activeElement)
      ? document.activeElement : fields.find(x => x.type === 'password');
    if (!passwordInput) return;
    const form = passwordInput.form || document;
    const usernameInput = Array.from(form.querySelectorAll('input')).find(x =>
      x !== passwordInput && (x.autocomplete === 'username' || x.type === 'email')) ||
      Array.from(form.querySelectorAll('input')).find(x =>
        x !== passwordInput && !['hidden','password','submit','button','checkbox','radio'].includes(x.type));
    const setValue = (input, value) => {
      if (!input) return;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    setValue(usernameInput, credentials.username);
    setValue(passwordInput, credentials.password);
  });
})();
