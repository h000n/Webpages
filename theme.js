try {
  if (localStorage.getItem('webpages-theme') === 'dark') document.documentElement.dataset.theme = 'dark';
} catch {}

document.addEventListener("DOMContentLoaded", () => {
  const theme = document.getElementById('theme');
  theme.setAttribute('aria-pressed', document.documentElement.dataset.theme === 'dark');
  theme.addEventListener('click', () => {
    const value = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = value;
    theme.setAttribute('aria-pressed', value === 'dark');
    try { localStorage.setItem('webpages-theme', value); } catch {}
  });
});
