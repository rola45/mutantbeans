import { readFileSync, writeFileSync } from 'node:fs';

const theme = readFileSync(new URL('../src/theme.js', import.meta.url), 'utf8');
const release = JSON.parse(readFileSync(new URL('../data/latest-release.json', import.meta.url), 'utf8'));
const escapeHtml = value => value.replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));
const services = [
  ['Spotify', release.spotify, 'open.spotify.com'],
  ['Apple Music', release.appleMusic, 'music.apple.com'],
].filter(([, href]) => href).map(([name, href, host]) => {
  const url = new URL(href);
  if (url.origin !== 'https://' + host || url.username || url.password) {
    throw new Error('Invalid release link for ' + name);
  }
  return [name, escapeHtml(url.href)];
});
const releaseDate = new Date(release.date + 'T12:00:00Z');
if (typeof release.title !== 'string' || !release.title.trim() || !services.length ||
    !Number.isFinite(releaseDate.valueOf()) || releaseDate.toISOString().slice(0, 10) !== release.date) {
  throw new Error('Latest release requires a title, date and verified streaming link.');
}

for (const [language, output] of [['en', 'index.html'], ['es', 'es/index.html']]) {
  const directory = new URL(`../src/homepage/${language}/`, import.meta.url);
  const read = name => readFileSync(new URL(name, directory), 'utf8');
  const title = escapeHtml(release.title);
  const label = language === 'es' ? 'Último lanzamiento' : 'Latest release';
  const date = new Intl.DateTimeFormat(language === 'es' ? 'es-MX' : 'en-US', {
    dateStyle: 'long', timeZone: 'UTC',
  }).format(releaseDate);
  const links = services.map(([service, href]) =>
    `<a class="button" href="${href}" target="_blank" rel="noopener noreferrer" aria-label="${title} · ${service}">${service} ↗︎</a>`).join('');
  const hero = `<a class="latest-release-jump" href="#latest-release"><span class="latest-release-copy"><span class="eyebrow">${label}</span> <strong>${title}</strong></span> <span class="latest-release-arrow" aria-hidden="true">↓</span></a>`;
  const music = `<article class="latest-release" id="latest-release" aria-labelledby="latest-release-title"><div><p class="eyebrow"><span class="release-label">${label}</span> · <time datetime="${release.date}">${date}</time></p><h3 id="latest-release-title">${title}</h3></div><div class="latest-release-links">${links}</div></article>`;
  const html = read('layout.html').replace('<!-- theme -->', () => '<script>' + theme + '</script>').replace(/<!-- section:([\w-]+) -->/g,
    (_, name) => read(`${name}.html`).replace(/\n$/, ''))
    .replace('<!-- release-cover -->', () => release.cover?.startsWith('/images/') ? '<img src="' + escapeHtml(release.cover) + '" width="78" height="78" alt="">' : '')
    .replace('<!-- latest-release:hero -->', () => hero)
    .replace('<div class="services"></div>', () => '<div class="services">' + links + '</div>')
    .replace('<!-- latest-release:music -->', () => music);
  writeFileSync(new URL(`../${output}`, import.meta.url), html);
}
