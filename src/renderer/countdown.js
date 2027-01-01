(() => {
  'use strict';
  const params = new URLSearchParams(window.location.search);
  document.documentElement.dataset.theme = params.get('theme') === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.style = params.get('style') || 'pinloom';
  const initial = Math.max(1, Number(params.get('seconds')) || 3);
  const countEl = document.getElementById('count');
  const countTextEl = document.getElementById('countText');
  function show(value) {
    const text = String(Math.max(0, value));
    countEl.textContent = text;
    countTextEl.textContent = text;
  }
  show(initial);
  if (window.pinloomUI && typeof window.pinloomUI.onCountdown === 'function') {
    window.pinloomUI.onCountdown(show);
  }
  document.getElementById('cancelBtn').addEventListener('click', () => {
    if (window.pinloomUI) window.pinloomUI.cancelCountdown();
  });
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && window.pinloomUI) window.pinloomUI.cancelCountdown();
  });
})();
