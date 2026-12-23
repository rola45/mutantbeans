const clip = document.querySelector('#warped video');
const motion = matchMedia('(prefers-reduced-motion: reduce)');
let started = false;
let resume = false;
let visible = false;

function syncPlayback() {
  if (!visible || document.hidden) {
    if (!clip.paused) {
      resume = true;
      clip.pause();
    }
    return;
  }
  if (!clip.src) {
    clip.src = clip.dataset.src;
    clip.poster = 'https://cdn.jwplayer.com/v2/media/bCROELEP/poster.jpg';
  }
  if (motion.matches || navigator.connection?.saveData || (started && !resume)) return;
  started = true;
  resume = false;
  clip.muted = true;
  clip.play().catch(() => { /* Native controls remain available. */ });
}

clip.addEventListener('play', () => { started = true; });
clip.addEventListener('error', () => {
  clip.closest('figure').classList.remove('winner');
  clip.remove();
  observer.disconnect();
  document.removeEventListener('visibilitychange', syncPlayback);
});
const observer = new IntersectionObserver(([entry]) => {
  visible = entry.intersectionRatio >= .45;
  syncPlayback();
}, {threshold: .45});
observer.observe(clip);
document.addEventListener('visibilitychange', syncPlayback);
