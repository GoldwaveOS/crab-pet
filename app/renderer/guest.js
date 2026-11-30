'use strict';
(async function () {
  const A = await window.api.assets(); const engine = new PetEngine(document.getElementById('g'), A.sprite, A.anims, { scale: A.config.scale, initial: 'walk' });
  engine.setCosmetics(A.cosmetics);
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const mine = (A.config.skin || {}).color; const colors = Object.keys(A.cosmetics.colors).filter((c) => c !== mine);
  engine.setSkin({ color: pick(colors), hat: Math.random() < 0.75 ? pick(Object.keys(A.cosmetics.hats)) : 'none', glasses: Math.random() < 0.4 ? pick(Object.keys(A.cosmetics.glasses)) : 'none', extra: Math.random() < 0.3 ? pick(Object.keys(A.cosmetics.extras)) : 'none' });
  window.api.onGuestLoco(({ anim, dir }) => { engine.setDir(dir); if (engine.has(anim)) engine.setAnimation(anim); });
  setInterval(() => engine.draw(), 33);
})();
