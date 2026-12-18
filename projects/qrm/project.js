const $ = (selector, parent = document) => parent.querySelector(selector);
const $$ = (selector, parent = document) => [...parent.querySelectorAll(selector)];

// Keep the native MathML if the renderer is unavailable or a formula fails to parse.
if (window.katex) {
  const output = document.createElement('span');
  for (const formula of $$('math[data-tex]')) {
    try {
      katex.render(formula.dataset.tex, output, {
        displayMode: formula.getAttribute('display') === 'block'
      });
      formula.replaceWith(output.firstElementChild);
    } catch (error) {
      console.warn('Using MathML for', formula.dataset.tex, error);
    }
  }
}

const theme = $('.theme');
const root = document.documentElement;
function updateThemeLabel() {
  theme.setAttribute('aria-label', root.dataset.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
}
theme.hidden = false;
updateThemeLabel();
theme.addEventListener('click', () => {
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  updateThemeLabel();
  try { localStorage.setItem('qrm-theme', root.dataset.theme); } catch {}
});

const menu = $('.menu');
const links = $$('.sections a');
menu.hidden = false;
function setMenu(open) {
  $('.sections').classList.toggle('open', open);
  menu.setAttribute('aria-expanded', open);
}
menu.addEventListener('click', event => {
  const opening = menu.getAttribute('aria-expanded') !== 'true';
  setMenu(opening);
  if (opening && event.detail === 0) links[0].focus();
});
$('.site-header').addEventListener('focusout', event => {
  if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setMenu(false);
});
document.addEventListener('click', event => {
  if (!menu.contains(event.target)) setMenu(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
    setMenu(false);
    menu.focus();
  }
});

let activeLink;
function markSection() {
  const atBottom = window.innerHeight + window.scrollY >= root.scrollHeight - 3;
  const current = atBottom ? links.at(-1) : links.filter(link => $(link.hash).getBoundingClientRect().top <= 120).pop();
  if (activeLink === current) return;
  activeLink?.removeAttribute('aria-current');
  current?.setAttribute('aria-current', 'location');
  activeLink = current;
}
markSection();
window.addEventListener('scroll', markSection, { passive: true });
window.addEventListener('resize', markSection);

// Keep the paper title in the native link tooltip when JavaScript is disabled.
const preview = document.createElement('div');
preview.id = 'paper-preview';
preview.className = 'paper-preview';
preview.hidden = true;
preview.setAttribute('role', 'tooltip');
document.body.append(preview);
let activeCitation;
let hideTimer;

function hidePreview() {
  clearTimeout(hideTimer);
  activeCitation?.removeAttribute('aria-describedby');
  activeCitation = null;
  preview.hidden = true;
}

function leavePreview() {
  if (!activeCitation?.matches(':focus-visible')) hideTimer = setTimeout(hidePreview, 150);
}

function positionPreview() {
  if (!activeCitation) return;
  const bounds = activeCitation.getBoundingClientRect();
  const header = $('.site-header').offsetHeight;
  if (bounds.bottom <= header || bounds.top >= innerHeight) {
    preview.hidden = true;
    return;
  }
  preview.hidden = false;
  const center = bounds.left + (bounds.width - preview.offsetWidth) / 2;
  const above = bounds.top - preview.offsetHeight - 9;
  preview.style.left = Math.max(14, Math.min(center, root.clientWidth - preview.offsetWidth - 14)) + 'px';
  preview.style.top = (above > header ? above : bounds.bottom + 9) + 'px';
}

function showPreview(link, title) {
  hidePreview();
  activeCitation = link;
  const venue = document.createElement('small');
  venue.textContent = link.dataset.venue;
  preview.replaceChildren(title, venue);
  link.setAttribute('aria-describedby', preview.id);
  positionPreview();
}

$$('a.cite').forEach(link => {
  const title = link.title;
  link.removeAttribute('title');
  link.addEventListener('pointerenter', event => {
    if (event.pointerType !== 'touch') showPreview(link, title);
  });
  link.addEventListener('pointerleave', leavePreview);
  link.addEventListener('focus', () => {
    if (link.matches(':focus-visible')) showPreview(link, title);
  });
  link.addEventListener('blur', hidePreview);
});
preview.addEventListener('pointerenter', () => clearTimeout(hideTimer));
preview.addEventListener('pointerleave', leavePreview);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') hidePreview();
});
window.addEventListener('scroll', positionPreview, { passive: true });
window.addEventListener('resize', positionPreview);

// A group of mutually exclusive buttons, with a persistent visual and spoken selection.
function choice(selector, onChange) {
  const buttons = $$(selector);
  buttons.forEach(button => button.addEventListener('click', () => {
    buttons.forEach(item => item.setAttribute('aria-pressed', item === button));
    onChange(button.dataset);
  }));
}

const viewer = $('.viewer');
const drawing = $('.paths');
const playback = $('.playback');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
function setPaused(paused) {
  if (paused) drawing.pauseAnimations();
  else drawing.unpauseAnimations();
  playback.classList.toggle('paused', paused);
  playback.setAttribute('aria-label', paused ? 'Play animation' : 'Pause animation');
}
playback.hidden = false;
setPaused(reducedMotion.matches);
reducedMotion.addEventListener('change', event => setPaused(event.matches));
playback.addEventListener('click', () => setPaused(!drawing.animationsPaused()));
choice('[data-route]', ({ route }) => {
  viewer.dataset.path = route;
  drawing.setCurrentTime(0);
  $$('.teaser figcaption p').forEach(p => { p.hidden = p.id !== route; });
});

if (document.fullscreenEnabled && viewer.requestFullscreen) {
  const expand = $('.expand');
  expand.hidden = false;
  expand.addEventListener('click', async () => {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await viewer.requestFullscreen();
  });
  document.addEventListener('fullscreenchange', () => {
    expand.setAttribute('aria-label', document.fullscreenElement ? 'Exit fullscreen' : 'Expand illustration');
  });
}

// Keep each illustration, caption and calculation on the same step.
function walkthrough(figure) {
  const caption = $('figcaption', figure);
  const explanation = $('.beats', caption);
  const beats = $$('.beat', caption);
  caption.append($('#walkthrough-controls').content.cloneNode(true));
  const play = $('[data-play]', figure);
  const speed = $('select', figure);
  let index = 0;
  let paused = reducedMotion.matches;
  let visible = false;
  let timer;

  function render() {
    clearTimeout(timer);
    const active = visible && !document.hidden && !paused;
    const interval = 5400 / Number(speed.value);
    figure.style.setProperty('--interval', interval + 'ms');
    figure.classList.toggle('running', active);
    figure.dataset.current = beats[index].dataset.beat;
    play.textContent = paused ? 'Play' : 'Pause';
    explanation.setAttribute('aria-live', paused ? 'polite' : 'off');
    beats.forEach((beat, i) => beat.setAttribute('aria-hidden', i !== index));
    if (active) timer = setTimeout(next, interval);
  }

  function next() {
    index = (index + 1) % beats.length;
    render();
  }

  play.addEventListener('click', () => {
    paused = !paused;
    render();
  });
  $('[data-step]', figure).addEventListener('click', () => {
    paused = true;
    next();
  });
  $('[data-restart]', figure).addEventListener('click', () => {
    index = 0;
    render();
    for (const animation of figure.getAnimations({ subtree: true })) {
      if (animation.animationName) animation.currentTime = 0;
    }
  });
  speed.addEventListener('change', render);
  reducedMotion.addEventListener('change', event => {
    if (event.matches) paused = true;
    render();
  });
  document.addEventListener('visibilitychange', render);
  new IntersectionObserver(([entry]) => {
    visible = entry.intersectionRatio >= 0.45;
    render();
  }, { threshold: 0.45 }).observe(figure);
  render();
}
$$('.walkthrough').forEach(walkthrough);

// Four frames from each row of the paper's goal-bank retrieval figure.
const examples = {
  bread: {
    frames: ['Bread on a board beside a blue plate.', 'The gripper reaches for the bread.',
      'The bread is above the pot.', 'In another video the bread rests on the plate.'],
    caption: 'The video ends with the bread over a pot. A different video shows it on the plate.'
  },
  cup: {
    frames: ['A dark cup on the table.', 'The robot approaches the dark cup.',
      'The dark cup remains empty.', 'A yellow cup is stacked in the dark cup.'],
    caption: 'The yellow cup is missing from the final frame. The selected goal shows the two cups stacked.'
  },
  door: {
    frames: ['A closed cabinet door.', 'The gripper reaches the handle.',
      'The door is partly open.', 'The gripper has pulled the door farther open.'],
    caption: 'The robot only opens the door partway. A successful recording shows a wider opening.'
  }
};
choice('[data-task]', ({ task }) => {
  const example = examples[task];
  $$('.frames img').forEach((img, i) => {
    const frame = ['start', 'query', 'end', 'goal'][i];
    img.src = 'assets/' + task + '-' + frame + '.webp';
    img.alt = example.frames[i];
  });
  $('.retrieval figcaption').textContent = example.caption;
});

// Table 11. Successes in 20 trials each, ordered by cube, stapler and towel.
const counts = { lora: [11, 6, 7], robometer: [8, 6, 6], rewind: [7, 4, 5], bc: [5, 3, 3], expert: [10, 13, 12] };
const baseline = $('#baseline');
function comparePolicies() {
  const trials = counts[baseline.value];
  const name = baseline.selectedOptions[0].text;
  $$('.robot-grid article').forEach((card, i) => {
    const score = trials[i] * 5 + '%';
    $('.other', card).style.setProperty('--score', score);
    $('.comparison', card).firstChild.textContent = name + ' ';
    $('.comparison b', card).textContent = score;
  });
  const total = trials.reduce((a, b) => a + b, 0);
  const percent = Number((100 * total / 60).toFixed(1));
  $('#robot-summary').lastChild.textContent = '. ' + name + ' succeeded in ' + total + ' of 60 (' + percent + '%).';
}
baseline.addEventListener('change', comparePolicies);
comparePolicies();

// Tables 9 and 10. Policy success IQM in percent.
const benchmarks = {
  meta: [
    ['QRM (full)', 92.7],
    ['QRM (expert)', 85.3],
    ['RoboDopamine', 85.3],
    ['RynnValue', 76.7],
    ['TOPReward', 75.0],
    ['ReWiND (DINOv3)', 72.3],
    ['RoboMeter (LoRA)', 65.3],
    ['ReWiND', 61.0],
    ['ReWiND (full)', 58.7],
    ['RoboMeter', 58.3],
    ['VLC', 44.0],
    ['LIV', 21.0]
  ],
  libero: [
    ['QRM (full)', 91.0],
    ['QRM (expert)', 86.8],
    ['RoboMeter (LoRA)', 50.7],
    ['ReWiND (DINOv3)', 41.0],
    ['RoboMeter', 12.0]
  ]
};
const more = $('.more');
const metaSummary = $('#suite-summary').innerHTML;
let suite = 'meta';
function renderChart(expanded) {
  const meta = suite === 'meta';
  const models = benchmarks[suite];
  const rows = expanded ? models : models.slice(0, 6);
  const body = rows.map(([name, score]) => {
    const highlight = name === 'QRM (full)' ? 'ours' : name === 'QRM (expert)' ? 'expert' : '';
    return `<tr class="${highlight}">
      <th scope="row">${name}</th>
      <td aria-hidden="true"><div class="plot" style="--score:${score}%"></div></td>
      <td>${score.toFixed(1)}%</td>
    </tr>`;
  }).join('');
  $('#chart').innerHTML = `<table aria-label="${meta ? 'MetaWorld' : 'LIBERO-90'} policy success">
    <thead><tr>
      <th scope="col">Reward model</th>
      <th aria-hidden="true"><div class="axis"><span>0%</span><span>50%</span><span>100%</span></div></th>
      <th scope="col">IQM</th>
    </tr></thead>
    <tbody>${body}</tbody></table>`;
  more.hidden = models.length <= 6;
  more.setAttribute('aria-expanded', expanded);
  more.textContent = expanded ? 'Show fewer models' : 'Show all ' + models.length + ' models';
}
more.addEventListener('click', () => renderChart(more.getAttribute('aria-expanded') !== 'true'));
choice('[data-suite]', data => {
  suite = data.suite;
  $('#suite-summary').innerHTML = suite === 'meta' ? metaSummary :
    'After 300,000 steps of fine-tuning GR00T, QRM (full) reached <b>91.0%</b> success IQM. That’s 1.8 times the 50.7% achieved with RoboMeter (LoRA).';
  renderChart(false);
});
renderChart(false);

const copy = $('.copy');
let resetCopy;
copy.hidden = false;
copy.addEventListener('click', async () => {
  const code = $('#bibtex code');
  const label = $('span', copy);
  clearTimeout(resetCopy);
  try {
    await navigator.clipboard.writeText(code.textContent);
    label.textContent = 'Copied';
  } catch {
    const selection = window.getSelection();
    selection.selectAllChildren(code);
    label.textContent = document.execCommand('copy') ? 'Copied' : 'Select and copy';
  }
  resetCopy = setTimeout(() => { label.textContent = 'Copy'; }, 2300);
});
