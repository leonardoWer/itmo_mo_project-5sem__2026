(() => {
  const routes = [18, 24, 37, 52, 61];
  const duration = 60_000;
  const scene = document.querySelector('#scene');
  const start = document.querySelector('#start');
  const score = document.querySelector('#score');
  const time = document.querySelector('#time');
  const status = document.querySelector('#status');
  const sound = document.querySelector('#sound');
  const sprites = window.transitSprites;
  let mode = 'practice';
  let selected = null;
  let drag = null;
  let suppressClickUntil = 0;
  let deadline = 0;
  let points = 0;
  const audio = window.transitAudio;
  let soundOn = false;
  let togglingSound = false;

  let highScore = 0;
  try {
    highScore = parseInt(localStorage.getItem('lastFlightHighScore') || '0', 10);
  } catch (e) {
    console.warn('localStorage недоступен');
  }
  const highScoreEl = document.querySelector('#high-score');
  if (highScoreEl) {
    highScoreEl.textContent = String(highScore).padStart(2, '0');
  }

  const stops = ['Парк', 'Площадь', 'Депо'].map((name, index) => {
    const row = document.createElement('section');
    row.className = 'stop';
    row.innerHTML = `<div class="place"><i class="landmark" aria-hidden="true"></i><h2>${name}</h2></div>
      <div class="platform" role="group" aria-label="Пассажиры, ${name}"></div>
      <div class="road" role="group" aria-label="Транспорт, ${name}">
        <span class="road-label">Ждём рейс</span>
      </div>`;
    scene.append(row);
    return {
      platform: row.querySelector('.platform'), road: row.querySelector('.road'),
      roadLabel: row.querySelector('.road-label'), queue: [], vehicle: null, next: Infinity, firstKind: index,
    };
  });

  function pick(items) {
    return items[Math.floor(Math.random() * items.length)];
  }

  function say(text, tone = '') {
    status.dataset.tone = tone;
    status.textContent = text;
  }

  function addPassenger(stop, route, kind) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'passenger';
    button.setAttribute('aria-label', `Пассажир, билет ${route}`);
    button.setAttribute('aria-pressed', 'false');
    button.innerHTML = `<span class="ticket">${route}</span><img src="${sprites.people[kind]}" alt="" draggable="false">`;
    const item = { route, button, stop };
    button.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || drag || (mode !== 'practice' && mode !== 'playing')) return;
      drag = { passenger: item, id: event.pointerId, x: event.clientX, y: event.clientY, ghost: null };
      scene.setPointerCapture(event.pointerId);
    });
    button.addEventListener('click', () => select(item));
    stop.queue.push(item);
    stop.platform.append(button);
  }

  function addVehicle(stop, route, kind, now, practice = false) {
    const { name, src } = sprites.vehicles[kind];
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'vehicle';
    button.disabled = !practice;
    button.setAttribute('aria-label', `${name}, маршрут ${route}`);
    button.innerHTML = `<img src="${src}" alt="" draggable="false"><span class="route">${route}</span>`;
    const vehicle = { route, kind, button, phase: practice ? 'stopped' : 'arriving' };
    button.addEventListener('click', () => {
      if (selected) board(selected, vehicle);
      else say(`Сначала выбери пассажира с билетом ${route}`);
    });
    if (!practice) {
      button.classList.add('arriving');
      audio?.traffic(kind, false);
    }
    stop.vehicle = vehicle;
    stop.next = practice ? Infinity : now + 360;
    stop.roadLabel.hidden = true;
    stop.road.append(button);
    refreshTargets();
  }

  function refreshTargets(target) {
    for (const stop of stops) {
      const vehicle = stop.vehicle;
      if (!vehicle) continue;
      const match = selected && vehicle.phase === 'stopped' && vehicle.route === selected.route;
      vehicle.button.classList.toggle('can-board', Boolean(match));
      vehicle.button.classList.toggle('is-target', Boolean(match && vehicle === target));
      vehicle.button.classList.toggle('is-wrong', Boolean(vehicle === target && selected && !match));
    }
  }

  function select(passenger, announce = true) {
    selected?.button.setAttribute('aria-pressed', 'false');
    selected = passenger;
    selected?.button.setAttribute('aria-pressed', 'true');
    refreshTargets();
    if (announce && selected) say(`Билет ${selected.route}. Найди такой же номер на транспорте`);
  }

  function updateScore(delta) {
    points += delta;
    score.textContent = points < 0 ? `−${-points}` : String(points).padStart(2, '0');
    audio?.boarding(delta > 0);
  }

  function board(passenger, vehicle) {
    if (!vehicle || vehicle.phase !== 'stopped' || mode === 'finished') return;
    if (mode === 'playing' && performance.now() >= deadline) return;
    if (passenger.route !== vehicle.route) {
      if (mode === 'playing') updateScore(-1);
      say(`Билет ${passenger.route}, а маршрут ${vehicle.route} · −1`, 'bad');
      return;
    }
    const restoreFocus = document.activeElement === passenger.button;
    const stop = passenger.stop;
    stop.queue = stop.queue.filter((item) => item !== passenger);
    select(null, false);
    passenger.button.remove();
    if (mode === 'practice') {
      mode = 'ready';
      say('Верно! Теперь начни рейс и рассади пассажиров за 60 секунд', 'good');
      start.focus({ preventScroll: true });
      return;
    }
    updateScore(1);
    say(`Пассажир сел на маршрут ${vehicle.route} · +1`, 'good');
    const ticketChoices = routes.filter((route) => !stop.queue.some((item) => item.route === route));
    addPassenger(stop, pick(ticketChoices), pick([0, 1, 2, 3, 4]));
    if (restoreFocus) stop.queue[0]?.button.focus({ preventScroll: true });
  }

  function vehicleAt(x, y) {
    const node = document.elementFromPoint(x, y)?.closest('.vehicle');
    return stops.map((stop) => stop.vehicle).find((item) => item && item.button === node && item.phase === 'stopped');
  }

  scene.addEventListener('pointermove', (event) => {
    if (!drag || drag.id !== event.pointerId) return;
    if (!drag.ghost && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 7) return;
    event.preventDefault();
    if (!drag.ghost) {
      select(drag.passenger, false);
      const ghost = drag.passenger.button.cloneNode(true);
      ghost.classList.add('ghost');
      ghost.setAttribute('aria-hidden', 'true');
      ghost.tabIndex = -1;
      document.body.append(ghost);
      drag.ghost = ghost;
      drag.passenger.button.classList.add('is-dragging');
    }
    drag.ghost.style.transform = `translate(${event.clientX - 25}px, ${event.clientY - 43}px)`;
    refreshTargets(vehicleAt(event.clientX, event.clientY));
  });

  function finishDrag(event, cancelled) {
    if (!drag || drag.id !== event.pointerId) return;
    const { passenger, ghost } = drag;
    drag = null;
    if (scene.hasPointerCapture(event.pointerId)) scene.releasePointerCapture(event.pointerId);
    if (!ghost) {
      if (!cancelled) select(passenger);
      return;
    }
    suppressClickUntil = performance.now() + 220;
    ghost.remove();
    passenger.button.classList.remove('is-dragging');
    const vehicle = cancelled ? null : vehicleAt(event.clientX, event.clientY);
    refreshTargets();
    if (vehicle) board(passenger, vehicle);
    else if (!cancelled) say(`Пассажир ждёт транспорт с номером ${passenger.route}`);
  }

  scene.addEventListener('pointerup', (event) => finishDrag(event, false));
  scene.addEventListener('pointercancel', (event) => finishDrag(event, true));
  scene.addEventListener('lostpointercapture', (event) => finishDrag(event, true));
  scene.addEventListener('click', (event) => {
    if (event.detail && performance.now() < suppressClickUntil) event.stopImmediatePropagation();
  }, true);

  function tick(now) {
    if (mode !== 'playing') return;
    const left = Math.max(0, deadline - now);
    const seconds = String(Math.ceil(left / 1000)).padStart(2, '0');
    if (time.textContent !== seconds) time.textContent = seconds;
    if (left === 0) {
      if (drag) finishDrag({ pointerId: drag.id }, true);
      select(null, false);
      mode = 'finished';
      stops.forEach((stop) => {
        stop.queue.forEach((passenger) => { passenger.button.disabled = true; });
        if (stop.vehicle) stop.vehicle.button.disabled = true;
      });
      start.hidden = false;
      start.textContent = 'Сыграть ещё ▶';
      if (points > highScore) {
        highScore = points;
        try {
          localStorage.setItem('lastFlightHighScore', String(highScore));
        } catch (e) {
          console.warn('Не удалось сохранить рекорд');
        }
        if (highScoreEl) {
          highScoreEl.textContent = String(highScore).padStart(2, '0');
        }
        say(`🏆 Новый рекорд! Счёт: ${points}`, 'good');
      } else {
        say(`Смена окончена · счёт: ${points}`);
      }
      
      return; 
    }
    for (const stop of stops) {
      if (now < stop.next) continue;
      const vehicle = stop.vehicle;
      if (!vehicle) {
        const waiting = stop.queue.map((passenger) => passenger.route);
        const route = Math.random() < 0.82 ? pick(waiting) : pick(routes);
        addVehicle(stop, route, stop.firstKind ?? pick([0, 1, 2]), now);
        stop.firstKind = null;
      } else if (vehicle.phase === 'arriving') {
        vehicle.phase = 'stopped';
        vehicle.button.disabled = false;
        vehicle.button.classList.remove('arriving');
        stop.next = now + 3250 + 1450 * left / duration;
        refreshTargets();
      } else if (vehicle.phase === 'stopped') {
        vehicle.phase = 'leaving';
        vehicle.button.disabled = true;
        vehicle.button.classList.add('leaving');
        audio?.traffic(vehicle.kind, true);
        stop.next = now + 310;
        refreshTargets();
      } else {
        vehicle.button.remove();
        stop.vehicle = null;
        stop.roadLabel.hidden = false;
        stop.next = now + 450 + Math.random() * 450;
      }
    }
    requestAnimationFrame(tick);
  }

  start.addEventListener('click', () => {
    if (mode === 'playing') return;
    select(null, false);
    const now = performance.now();
    mode = 'playing';
    deadline = now + duration;
    points = 0;
    score.textContent = '00';
    time.textContent = '60';
    start.hidden = true;
    stops.forEach((stop, index) => {
      stop.queue.forEach((item) => item.button.remove());
      stop.queue = [];
      stop.vehicle?.button.remove();
      stop.vehicle = null;
      stop.roadLabel.hidden = false;
      stop.next = now + 360 + 500 * index;
      stop.firstKind = index;
      const first = pick(routes);
      addPassenger(stop, first, index);
      addPassenger(stop, pick(routes.filter((route) => route !== first)), (index + 2) % sprites.people.length);
    });
    if (window.matchMedia('(max-width: 610px)').matches) {
      document.querySelector('.cabinet').scrollIntoView({ block: 'start' });
    }
    // Move focus out of the hidden start control for keyboard play.
    if (document.activeElement === start || document.activeElement === document.body) {
      stops[0].queue[0].button.focus({ preventScroll: true });
    }
    say('Выбирай пассажира. Такой же номер на транспорте означает посадку');
    requestAnimationFrame(tick);
  });

  sound.addEventListener('click', async () => {
    if (togglingSound) return;
    if (!audio) {
      say('Звук недоступен в этом браузере');
      return;
    }
    togglingSound = true;
    try {
      await audio.setEnabled(!soundOn);
      soundOn = !soundOn;
    } catch {
      say('Звук недоступен в этом браузере');
    } finally {
      togglingSound = false;
    }
    const label = soundOn ? 'Выключить звук' : 'Включить звук';
    sound.setAttribute('aria-pressed', String(soundOn));
    sound.setAttribute('aria-label', label);
    sound.title = label;
  });

  addPassenger(stops[0], 24, 0);
  addVehicle(stops[0], 24, 0, 0, true);

  const resetBtn = document.querySelector('#reset-record');
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      if (confirm('Вы уверены, что хотите сбросить рекорд?')) {
        try {
          localStorage.removeItem('lastFlightHighScore');
          highScore = 0;
          if (highScoreEl) {
            highScoreEl.textContent = '00';
          }
          say('Рекорд сброшен');
        } catch (e) {
          console.warn('Не удалось сбросить рекорд');
        }
      }
    });
  }
})();
