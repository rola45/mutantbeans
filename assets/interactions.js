const es = document.documentElement.lang === 'es';
const dialog = document.querySelector('#photo-preview');
const photo = dialog.querySelector('img');
const thumbs = [...document.querySelectorAll('.gallery-tile img')];
function move(step) {
  const current = thumbs.findIndex(t => (t.currentSrc || t.src) === photo.src);
  const next = thumbs[(current + step + thumbs.length) % thumbs.length];
  next.closest('a,button').click();
}
dialog.addEventListener('keydown', e => {
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault();
    move(e.key === 'ArrowLeft' ? -1 : 1);
  }
});
let start;
dialog.addEventListener('touchstart', e => {
  start = e.touches.length === 1 ? e.touches[0] : null;
}, {passive:true});
dialog.addEventListener('touchend', e => {
  if (!start) return;
  const end = e.changedTouches[0];
  const dx = end.clientX - start.clientX;
  if (Math.abs(dx) > Math.max(45, Math.abs(end.clientY - start.clientY) * 1.5)) move(dx < 0 ? 1 : -1);
  start = null;
});
for (const step of [-1,1]) {
  const control = document.createElement('button');
  control.className = 'photo-step';
  control.ariaLabel = document.querySelector(step < 0 ? '[data-gallery-prev]' : '[data-gallery-next]').ariaLabel;
  control.textContent = step < 0 ? '‹' : '›';
  control.onclick = () => move(step);
  dialog.append(control);
}

const tracks = [['Funk the System','/song.mp3'],['Don Veneno','/song2.mp3'],['¿Who Gives a F**k? · Ensenasty','/song3.mp3']];
const list = document.createElement('div');
list.className = 'track-list';
document.querySelector('#musica .section-head').after(list);
const player = document.createElement('aside');
player.className = 'mini-player';
player.hidden = true;
player.innerHTML = '<strong></strong><audio controls preload="none"></audio><button class="player-close">×</button>';
document.body.append(player);
const audio = player.querySelector('audio');
const close = player.querySelector('button');
const video = document.querySelector('#warped video');
close.ariaLabel = es ? 'Cerrar reproductor' : 'Close player';
let trigger;
close.onclick = () => {
  audio.pause();
  player.hidden = true;
  trigger.focus({preventScroll:true});
};
for (const [name,url] of tracks) {
  const button = document.createElement('button');
  button.className = 'listen-track';
  button.textContent = name;
  button.onclick = () => {
    if (trigger !== button) audio.src = url;
    trigger = button;
    player.hidden = false;
    player.querySelector('strong').textContent = name;
    audio.ariaLabel = name;
    audio.play().catch(() => {
      if (audio.error) player.querySelector('strong').textContent = es ? 'Audio no disponible' : 'Audio unavailable';
    });
  };
  list.append(button);
}
audio.onplay = () => { if (video) video.muted = true; };
function avoidMixing() {
  if (!video.paused && !video.muted) audio.pause();
}
video?.addEventListener('volumechange', avoidMixing);
video?.addEventListener('play', avoidMixing);
