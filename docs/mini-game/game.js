(() => {
  const routes = [18, 24, 37, 52, 61];
  const duration = 60_000;
  const time = document.querySelector('#time');
  const score = document.querySelector('#score');
  const start = document.querySelector('#start');
  const sound = document.querySelector('#sound');
  const status = document.querySelector('#status');
  const stops = document.querySelector('#stops');
  let shift = null;
  let audio = null;
  let soundOn = false;

  const lanes = [0, 1, 2].map((index) => {
    const card = document.createElement('article');
    card.className = 'stop';
    card.innerHTML = `<h2>Остановка ${index + 1}</h2>
      <div class="ticket"><span>Билет №</span><strong>–</strong></div>
      <div class="platform"><div class="bus" data-state="empty">–</div><p>Ожидание</p></div>
      <button class="door" type="button" aria-label="Открыть двери на остановке ${index + 1}" disabled><kbd>${index + 1}</kbd> Открыть</button>`;
    stops.append(card);
    const button = card.querySelector('button');
    button.addEventListener('click', () => openDoor(index));
    return {
      button,
      ticket: card.querySelector('strong'),
      bus: card.querySelector('.bus'),
      notice: card.querySelector('.platform p'),
    };
  });

  function pick(items) {
    return items[Math.floor(Math.random() * items.length)];
  }

  function message(text, tone = '') {
    status.dataset.tone = tone;
    status.textContent = text;
  }

  function playTone(good) {
    if (!soundOn || !audio || audio.state !== 'running') return;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    const now = audio.currentTime;
    oscillator.frequency.value = good ? 660 : 240;
    gain.gain.setValueAtTime(0.045, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.11);
  }

  function mark(delta, text) {
    shift.points += delta;
    score.textContent = shift.points;
    message(text, delta > 0 ? 'good' : 'bad');
    playTone(delta > 0);
  }

  function showLane(lane, trip) {
    lane.ticket.textContent = trip.target;
    lane.bus.textContent = trip.route ?? '–';
    lane.bus.dataset.state = trip.route === null ? 'empty' : trip.route === trip.target ? 'match' : 'wrong';
    lane.notice.textContent = trip.route === null ? 'Ожидание' : trip.route === trip.target ? 'Нужный рейс' : 'Другой рейс';
    lane.button.disabled = trip.route === null;
  }

  function removeBus(index, at, boarding) {
    const trip = shift.trips[index];
    if (boarding) trip.target = pick(routes);
    trip.route = null;
    trip.next = at + 470 + Math.random() * 450;
    showLane(lanes[index], trip);
  }

  function openDoor(index) {
    const at = performance.now();
    const trip = shift?.trips[index];
    if (!trip || at >= shift.end || trip.route === null || at >= trip.next) return;
    const match = trip.route === trip.target;
    mark(match ? 1 : -1, match ? 'Пассажир сел в свой автобус · +1' : 'У пассажира другой маршрут · −1');
    removeBus(index, at, match);
  }

  function tick(at) {
    if (!shift) return;
    const left = Math.max(0, shift.end - at);
    time.firstChild.nodeValue = `${Math.ceil(left / 1000)} `;
    if (left === 0) {
      lanes.forEach((lane) => {
        lane.button.disabled = true;
        lane.bus.textContent = '–';
        lane.bus.dataset.state = 'empty';
        lane.notice.textContent = 'Смена окончена';
      });
      start.disabled = false;
      start.textContent = 'Сыграть ещё';
      message(`Смена окончена. Твой счёт: ${shift.points}`);
      shift = null;
      return;
    }

    shift.trips.forEach((trip, index) => {
      if (at < trip.next) return;
      if (trip.route !== null) {
        if (trip.route === trip.target) mark(-1, `Остановка ${index + 1}: нужный рейс ушёл · −1`);
        removeBus(index, at, false);
        return;
      }
      trip.route = Math.random() < 0.58 ? trip.target : pick(routes.filter((route) => route !== trip.target));
      trip.next = at + 1050 + (left / duration) * 1450;
      showLane(lanes[index], trip);
    });

    requestAnimationFrame(tick);
  }

  start.addEventListener('click', () => {
    if (shift) return;
    const at = performance.now();
    shift = {
      end: at + duration,
      points: 0,
      trips: lanes.map((_, index) => ({ target: pick(routes), route: null, next: at + 350 + index * 480 })),
    };
    score.textContent = '0';
    start.textContent = 'Смена идёт';
    start.disabled = true;
    message('Следи за билетами и автобусами на трёх остановках');
    shift.trips.forEach((trip, index) => showLane(lanes[index], trip));
    requestAnimationFrame(tick);
  });

  sound.addEventListener('click', async () => {
    if (soundOn) {
      soundOn = false;
    } else {
      try {
        audio ??= new AudioContext();
        await audio.resume();
        soundOn = true;
      } catch {
        message('Звук недоступен в этом браузере');
      }
    }
    sound.setAttribute('aria-pressed', String(soundOn));
    sound.textContent = soundOn ? 'Звук включён' : 'Звук выключен';
  });

  window.addEventListener('keydown', (event) => {
    if (!event.repeat && ['1', '2', '3'].includes(event.key)) openDoor(Number(event.key) - 1);
  });
})();
