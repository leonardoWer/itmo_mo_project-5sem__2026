const slides = [...document.querySelectorAll('section')];
const get = id => document.getElementById(id);
const game = document.querySelector('iframe');
let index = 0;
const tabs = slides.map((slide, i) => {
  const button = document.createElement('button');
  button.textContent = i + 1;
  button.title = slide.querySelector('h1,h2,header b').textContent;
  button.onclick = () => show(i);
  document.querySelector('nav').append(button);
  return button;
});
function show(i) {
  if (!slides[i]) return;
  index = i;
  document.querySelector('nav').style.setProperty('--stop', i);
  slides.forEach((slide, n) => {
    slide.hidden = i !== n;
    tabs[n].setAttribute('aria-current', i === n);
  });
  get('prev').disabled = i === 0;
  get('next').disabled = i === slides.length - 1;
  document.querySelector('output').value = (i + 1) + ' / ' + slides.length;
  history.replaceState(null, '', '#' + (i + 1));
  window.scrollTo(0, 0);
}
get('prev').onclick = () => show(index - 1);
get('next').onclick = () => show(index + 1);
get('restart').onclick = () => { game.src = game.src; };
get('full').onclick = () => document.fullscreenElement ?
  document.exitFullscreen() : document.documentElement.requestFullscreen();
document.onfullscreenchange = () => {
  get('full').textContent = document.fullscreenElement ? 'Свернуть' : 'На весь экран';
};
function keys(event) {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key === 'ArrowRight') show(index + 1);
  if (event.key === 'ArrowLeft') show(index - 1);
}
document.addEventListener('keydown', keys);
game.onload = () => game.contentDocument?.addEventListener('keydown', keys);
function fromHash() {
  const n = Number(location.hash.slice(1)) - 1;
  show(slides[n] ? n : 0);
}
window.onhashchange = fromHash;
fromHash();
