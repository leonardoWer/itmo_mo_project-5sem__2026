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

  const mode = document.querySelector('#mode');
  const stopNames = ['Парк', 'Площадь', 'Депо'];
  let practicing = true;

  const lanes = stopNames.map((name, index) => {
    const card = document.createElement('article');
    card.className = 'stop';
    card.innerHTML = `<h3><span>${index + 1}</span> ${name}</h3>
      <div class="ticket">Билет пассажира <strong>–</strong></div>
      <div><div class="track"><div class="bus" hidden aria-hidden="true"><strong>–</strong></div></div><p class="notice">Ожидает старта</p></div>
      <button class="door" type="button" aria-label="Открыть двери на остановке ${index + 1}, ${name}" disabled>Открыть двери</button>`;
    stops.append(card);
    const button = card.querySelector('button');
    button.addEventListener('click', () => openDoor(index));
    return {
      card,
      button,
      ticket: card.querySelector('.ticket strong'),
      track: card.querySelector('.track'),
      bus: card.querySelector('.bus'),
      number: card.querySelector('.bus strong'),
      notice: card.querySelector('.notice'),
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

  function showLane(lane, trip, idleNotice = 'Ждём автобус') {
    lane.ticket.textContent = trip.target ?? '–';
    lane.track.dataset.phase = trip.phase;
    lane.number.textContent = trip.route ?? '–';
    lane.bus.hidden = trip.route === null;
    lane.button.disabled = trip.phase !== 'stopped';
    lane.card.dataset.tone = '';

    switch (trip.phase) {
      case 'arriving':
        lane.notice.textContent = `Подъезжает автобус № ${trip.route}`;
        break;
      case 'stopped': {
        const match = trip.route === trip.target;
        lane.card.dataset.tone = match ? 'good' : 'bad';
        lane.notice.textContent = match ? `№ ${trip.route} · открой двери` : `№ ${trip.route} · подожди`;
        break;
      }
      case 'departing':
        lane.notice.textContent = `Автобус № ${trip.route} уезжает`;
        break;
      default:
        lane.notice.textContent = idleNotice;
    }
  }

  function depart(trip, at) {
    trip.phase = 'departing';
    trip.next = at + 270;
  }

  function openDoor(index) {
    if (practicing) {
      if (index !== 0) return;
      practicing = false;
      showLane(lanes[0], { target: null, route: null, phase: 'waiting' }, 'Тренировка пройдена');
      mode.textContent = 'Готовность к старту';
      message('Верно: билет и автобус № 24. Нажми «Начать игру», чтобы запустить таймер', 'good');
      start.focus();
      return;
    }
    const at = performance.now();
    const trip = shift?.trips[index];
    if (!trip || at >= shift.end || trip.phase !== 'stopped' || at >= trip.next) return;
    const match = trip.route === trip.target;
    mark(match ? 1 : -1, match
      ? `№ ${index + 1}: пассажир сел в автобус № ${trip.route} · +1`
      : `№ ${index + 1}: нужен автобус № ${trip.target}, приехал № ${trip.route} · −1`);
    trip.boarded = match;
    depart(trip, at);
    showLane(lanes[index], trip);
  }

  function tick(at) {
    if (!shift) return;
    const left = Math.max(0, shift.end - at);
    time.textContent = Math.ceil(left / 1000);
    if (left === 0) {
      lanes.forEach((lane) => showLane(lane, { target: null, route: null, phase: 'waiting' }, 'Смена окончена'));
      start.disabled = false;
      start.textContent = 'Сыграть ещё';
      mode.textContent = 'Смена окончена';
      message(`Смена окончена. Твой счёт: ${shift.points}`);
      shift = null;
      return;
    }

    shift.trips.forEach((trip, index) => {
      if (at < trip.next) return;
      switch (trip.phase) {
        case 'waiting':
          trip.route = Math.random() < 0.62 ? trip.target : pick(routes.filter((route) => route !== trip.target));
          trip.phase = 'arriving';
          trip.next = at + 310;
          break;
        case 'arriving':
          trip.phase = 'stopped';
          trip.next = at + 1400 + (left / duration) * 1450;
          break;
        case 'stopped':
          if (trip.route === trip.target) mark(-1, `№ ${index + 1}: нужный автобус № ${trip.route} ушёл · −1`);
          depart(trip, at);
          break;
        case 'departing':
          if (trip.boarded) trip.target = pick(routes);
          trip.route = null;
          trip.boarded = false;
          trip.phase = 'waiting';
          trip.next = at + 520 + Math.random() * 480;
          break;
      }
      showLane(lanes[index], trip);
    });

    requestAnimationFrame(tick);
  }

  start.addEventListener('click', () => {
    if (shift) return;
    practicing = false;
    const at = performance.now();
    shift = {
      end: at + duration,
      points: 0,
      trips: lanes.map((_, index) => ({
        target: pick(routes), route: null, phase: 'waiting', next: at + 320 + index * 510,
      })),
    };
    time.textContent = '60';
    score.textContent = '0';
    start.textContent = 'Игра идёт';
    start.disabled = true;
    mode.textContent = 'Смена идёт';
    message('Сравни билет и номер остановившегося автобуса');
    shift.trips.forEach((trip, index) => showLane(lanes[index], trip));
    if (window.matchMedia('(max-width: 680px)').matches) {
      document.querySelector('.console').scrollIntoView({ block: 'start' });
    }
    requestAnimationFrame(tick);
  });

  showLane(lanes[0], { target: 24, route: 24, phase: 'stopped' });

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
