'use strict';
const card = document.getElementById('card'); const img = document.getElementById('img'); const cap = document.getElementById('cap');
window.api.onMemeShow(({ dataUrl, name, text }) => {
  card.className = ''; cap.textContent = name || '';
  if (text) {                       // a joke / tip card instead of a picture
    img.style.display = 'none'; cap.textContent = text; cap.className = 'txt';
    // report at once: the window is hidden until it knows the size, and a hidden window gets no animation frames (reading offsetWidth lays it out)
    window.api.memeReady({ w: card.offsetWidth + 10, h: card.offsetHeight + 10 });
    requestAnimationFrame(() => requestAnimationFrame(() => card.classList.add('in')));
    return;
  }
  img.style.display = ''; cap.className = '';
  img.onload = () => {
    // report the window size we need (image + padding + border + caption + shadow room)
    window.api.memeReady({ w: img.clientWidth + 10 + 6 + 8, h: img.clientHeight + 10 + 6 + 22 + 8 });
    requestAnimationFrame(() => requestAnimationFrame(() => card.classList.add('in')));
  };
  img.src = dataUrl;
});
window.api.onMemeOut(() => { card.classList.remove('in'); card.classList.add('out'); });
document.body.addEventListener('click', () => window.api.memeDismiss());
