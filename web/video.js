const film = document.querySelector('#demo');
const buttons = Array.from(document.querySelectorAll('[data-frame]'));
const caption = document.querySelector('#translation');
const ru = new URL(location.href).searchParams.get('lang') === 'ru';
const lang = ru ? 'ru' : 'en';
const language = document.querySelector('#language');
const transcript = document.querySelector('#transcript');
const chapterTime = (btn) => Number(btn.dataset.frame) / 30;
const current = () => buttons.findLast((btn) => chapterTime(btn) <= film.currentTime + 0.001) ?? buttons[0];

function seek(time) {
  if (film.getBoundingClientRect().top < 0) film.scrollIntoView({ block: 'center' });
  film.currentTime = time + 0.015;
  film.play().catch(() => {
    /* Native controls remain available. */
  });
}
function showChapter() {
  const match = current();
  for (const btn of buttons) {
    if (btn === match) btn.setAttribute('aria-current', 'true');
    else btn.removeAttribute('aria-current');
  }
}
if (ru) {
  document.documentElement.lang = 'ru';
  document.title = 'BenchRescue в Jira · 2 мин 58 с';
  language.lang = 'en';
  language.href = '/video';
  language.textContent = 'English';
  document.querySelector('.study').href = '/study-ru';
  for (const el of document.querySelectorAll('[data-ru]')) el.textContent = el.dataset.ru;
  caption.hidden = false;
}
for (const button of buttons) button.addEventListener('click', () => seek(chapterTime(button)));
film.addEventListener('timeupdate', showChapter);
film.addEventListener('seeked', showChapter);

const trackEl = film.querySelector('track[srclang="' + lang + '"]');
const track = trackEl.track;
const updateCaption = () => {
  if (ru)
    caption.textContent =
      track.activeCues?.[0]?.text ?? (film.currentTime === 0 ? 'Русский перевод включён' : '');
};
function renderTranscript() {
  if (!track.cues?.length || transcript.childElementCount) return;
  for (const cue of track.cues) {
    const btn = document.createElement('button');
    const clock = document.createElement('time');
    clock.textContent = new Date(cue.startTime * 1000).toISOString().slice(14, 19);
    const line = document.createElement('span');
    line.textContent = cue.text;
    btn.append(clock, line);
    btn.addEventListener('click', () => {
      seek(cue.startTime);
      film.focus({ preventScroll: true });
      film.scrollIntoView({ block: 'center' });
    });
    transcript.append(btn);
  }
  document.querySelector('details').hidden = false;
  updateCaption();
}
trackEl.addEventListener('load', renderTranscript);
track.addEventListener('cuechange', updateCaption);
track.mode = 'hidden';
renderTranscript();
