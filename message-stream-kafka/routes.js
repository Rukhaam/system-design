// A synthetic street grid. One map unit represents about ten metres.
// Each route follows a sequence of intersections, including a river crossing.
const routes = [
  {
    id: "DL-1042",
    destination: "Harbor Point",
    color: "#6447ed",
    path: [
      [140, 320],
      [300, 320],
      [300, 220],
      [460, 220],
      [460, 160],
      [780, 160],
      [780, 120],
      [840, 120],
    ],
  },
  {
    id: "DL-1043",
    destination: "West Market",
    color: "#e27723",
    path: [
      [700, 320],
      [540, 320],
      [540, 260],
      [380, 260],
      [380, 120],
      [220, 120],
      [220, 80],
      [140, 80],
    ],
  },
  {
    id: "DL-1044",
    destination: "Oakwood Park",
    color: "#0a947c",
    path: [
      [460, 40],
      [460, 120],
      [380, 120],
      [380, 260],
      [220, 260],
      [220, 380],
      [140, 380],
    ],
  },
  {
    id: "DL-1045",
    destination: "East Village",
    color: "#3876d8",
    path: [
      [300, 40],
      [300, 160],
      [380, 160],
      [380, 260],
      [540, 260],
      [540, 320],
      [780, 320],
      [780, 380],
    ],
  },
];

// Walk along a polyline by distance. Equal time steps give constant speed,
// even if some blocks are longer than others.
function position(path, progress) {
  const lengths = path.slice(1).map(([x, y], i) => Math.hypot(x - path[i][0], y - path[i][1]));
  const distance = lengths.reduce((sum, length) => sum + length, 0);
  let remaining = distance * progress;
  for (const [i, length] of lengths.entries()) {
    if (remaining <= length || i === lengths.length - 1) {
      const [x, y] = path[i];
      const [nextX, nextY] = path[i + 1];
      const fraction = remaining / length;
      return { x: x + (nextX - x) * fraction, y: y + (nextY - y) * fraction, distance };
    }
    remaining -= length;
  }
}

function sample(route, time) {
  // The simulation loops every four minutes. Stagger the four departures.
  const elapsed = (time / 1000 + route.partition * 57) % 240;
  const progress = elapsed / 240;
  const { x, y, distance } = position(route.path, progress);
  return {
    id: route.id,
    time: new Date(time).toISOString(),
    progress,
    lat: +(40.75 - y * 0.00009).toFixed(6),
    lng: +(-74.04 + x * 0.00012).toFixed(6),
    metersLeft: Math.round(distance * (1 - progress) * 10),
    secondsLeft: Math.ceil(240 - elapsed),
  };
}

module.exports = {
  routes: routes.map((route, partition) => ({ ...route, partition })),
  sample,
  position,
};
