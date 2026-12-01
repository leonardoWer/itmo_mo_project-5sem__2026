(() => {
  const dark = '#252437';
  const cream = '#fff1ca';
  const people = [
    { coat: '#e48b77', shade: '#9e5266', head: '#c7dd9a', feature: 'plant' },
    { coat: '#79b8a8', shade: '#35746f', head: '#f4c38a', feature: 'cat' },
    { coat: '#e3b46b', shade: '#ac6472', head: '#9ea6d9', feature: 'moon' },
    { coat: '#b194ce', shade: '#6e679c', head: '#f2a59c', feature: 'helmet' },
    { coat: '#d3dd9c', shade: '#7b9978', head: '#eec48b', feature: 'umbrella' },
  ];
  const vehicles = [
    { name: 'Электробус', body: '#96d4ad', shade: '#418677', roof: '#d1ebbb' },
    { name: 'Маршрутка', body: '#efb96c', shade: '#b57952', roof: '#ffe2a1' },
    { name: 'Троллейбус', body: '#b0b4df', shade: '#626b9f', roof: '#e2d3f0' },
  ];

  function bitmap(width, height, paint) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    paint((color, x, y, w, h) => {
      context.fillStyle = color;
      context.fillRect(x, y, w, h);
    });
    return canvas.toDataURL();
  }

  function drawPerson({ coat, shade, head, feature }) {
    return bitmap(24, 34, (r) => {
      r('#25243799', 3, 31, 18, 2);
      r(dark, 7, 24, 5, 7); r(dark, 13, 24, 5, 7);
      r('#dde4cd', 6, 30, 5, 2); r('#dde4cd', 14, 30, 5, 2);
      r(dark, 5, 15, 14, 11); r(coat, 6, 16, 12, 8);
      r(shade, 5, 19, 3, 6); r(shade, 16, 19, 3, 6);
      r(cream, 10, 17, 4, 2);
      r(dark, 6, 5, 13, 12); r(head, 7, 6, 11, 9);
      r(dark, 9, 10, 2, 2); r(dark, 14, 10, 2, 2);
      r(cream, 11, 13, 3, 1);
      if (feature === 'plant') {
        r('#6f9e7d', 11, 2, 3, 5); r('#b8db87', 9, 1, 4, 3);
        r('#78ae8c', 14, 0, 5, 3); r('#4c7965', 15, 2, 3, 1);
      } else if (feature === 'cat') {
        r(dark, 6, 2, 4, 6); r(dark, 15, 2, 4, 6);
        r(head, 7, 4, 3, 3); r(head, 16, 4, 2, 3);
        r(cream, 5, 13, 3, 1); r(cream, 17, 13, 4, 1);
      } else if (feature === 'moon') {
        r(cream, 5, 5, 3, 9); r(cream, 7, 13, 8, 3); r(cream, 8, 15, 9, 2);
        r('#fff1ca', 18, 3, 2, 2); r('#fff1ca', 20, 6, 2, 2);
      } else if (feature === 'helmet') {
        r('#e9ddd2', 5, 3, 14, 3); r('#e9ddd2', 4, 6, 3, 9);
        r('#e9ddd2', 18, 6, 3, 9); r('#e9ddd2', 6, 15, 13, 2);
        r('#638484', 8, 7, 9, 4); r(cream, 9, 7, 3, 1);
      } else {
        r('#c97685', 4, 1, 15, 4); r('#f3b2a1', 7, 0, 9, 2);
        r(dark, 18, 4, 2, 17); r('#f3b2a1', 18, 21, 3, 2);
      }
    });
  }

  function drawVehicle({ body, shade, roof }, kind) {
    return bitmap(86, 35, (r) => {
      const short = kind === 1;
      const left = short ? 13 : 4;
      const right = short ? 73 : 81;
      const top = short ? 12 : 9;
      const width = right - left;
      r('#25243799', left, 30, width, 3);
      if (kind === 2) {
        for (let step = 0; step < 15; step++) {
          const y = 8 - Math.floor(step / 2);
          r('#d4aa91', 43 + step, y, 2, 1);
          r('#d4aa91', 57 + step, y + 1, 2, 1);
        }
        r('#ffe1a0', 54, 1, 7, 1); r('#ffe1a0', 68, 2, 7, 1);
      } else if (kind === 0) {
        r(dark, 32, 6, 30, 4); r(roof, 34, 6, 25, 2);
      }
      r(dark, left + 5, top - 1, width - 7, 4);
      r(dark, left, top + 5, width + 1, 16);
      r(body, left + 2, top + 5, width - 2, 13);
      r(body, left + 7, top + 2, width - 11, 5);
      r(roof, left + 8, top + 2, width - 12, 2);
      r(shade, left + 2, top + 14, width - 2, 4);
      r(dark, left + 8, top + 5, width - 13, 8);
      for (let x = left + 10; x < right - 12; x += 12) {
        r('#6c8c9a', x, top + 6, 8, 5);
        r('#a3bfba', x, top + 6, 3, 1);
      }
      r('#343f55', left + 17, top + 5, 9, 12);
      r('#9ebabb', left + 19, top + 6, 5, 6);
      r(cream, left + 1, top + 13, 4, 2);
      r('#ef9b7a', right - 3, top + 14, 2, 2);
      for (const x of [left + 10, right - 16]) {
        r(dark, x, 26, 10, 7); r('#978d9d', x + 3, 28, 4, 3);
      }
    });
  }

  window.transitSprites = {
    people: people.map(drawPerson),
    vehicles: vehicles.map((style, kind) => ({ name: style.name, src: drawVehicle(style, kind) })),
  };
})();
