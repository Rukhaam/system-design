// Draw a small offline city so the demo needs no map service or API key.
const city = document.querySelector("#city");
const xs = Array.from({ length: 25 }, (_, i) => -500 + i * 80);
const ys = [
  -400, -340, -280, -220, -160, -100, -40, 0, 40, 80, 120, 160, 220, 260, 320, 380, 440, 500, 560,
  620, 680, 740, 800,
];
const river = "M710 -500 C520 -120 715 30 635 220 S680 400 610 600 L500 850";

function streets() {
  let seed = 72;
  function random() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  let blocks = "";
  for (const x of xs) {
    for (const [index, y] of ys.slice(0, -1).entries()) {
      const height = ys[index + 1] - y;
      const park = random() < 0.092 || (x === 140 && y === 320);
      if (park) {
        blocks += `<rect x="${x + 4}" y="${y + 4}" width="72" height="${height - 8}" rx="5" fill="#bfe3c4"/>
          <path d="M${x + 4} ${y + 6} l72 ${height - 12} m-72 0 l72 -${height - 12}" stroke="#e0f0d6" stroke-width="2"/>`;
        for (let n = 0; n < 7; n++)
          blocks += `<circle cx="${x + 11 + random() * 56}" cy="${y + 10 + random() * (height - 20)}" r="4" fill="#a5d6af"/>`;
      } else {
        const columns = random() < 0.5 ? 2 : 3;
        const width = 68 / columns;
        for (let n = 0; n < columns; n++) {
          const top = y + 7 + random() * 3;
          blocks += `<rect x="${x + 7 + n * width}" y="${top}" width="${width - 4}" height="${height - 18}" rx="2" fill="${random() < 0.5 ? "#dedfe1" : "#e2e3e6"}"/>`;
        }
      }
    }
  }
  const streets =
    xs.map((x) => `M${x} -400V800`).join("") + ys.map((y) => `M-500 ${y}H1500`).join("");
  const bridges = "M-500 160H1500 M-500 320H1500";
  const avenues = "M300 -400V800 M780 -400V800 M-500 80H1500 M-500 440H1500";
  const labels = [
    [182, 196, "WEST END"],
    [406, 303, "MIDTOWN"],
    [862, 238, "EAST VILLAGE"],
    [410, 99, "NORTH PARK"],
    [410, 417, "SOUTHSIDE"],
  ];
  return `<rect x="-600" y="-500" width="2200" height="1500" fill="#eeeff0"/>
    <g transform="rotate(-8 480 240)">
      ${blocks}
      <g fill="none">
        <path d="${streets}" stroke="white" stroke-width="6"/>
        <path d="${avenues}" stroke="white" stroke-width="10"/>
        <path d="${river}" stroke="#b9dfc5" stroke-width="102"/>
        <path d="${river}" stroke="#dbf1d4" stroke-width="87"/>
        <path d="${river}" stroke="#a6dafa" stroke-width="79"/>
        <path d="${bridges}" stroke="#d6d7d8" stroke-width="16"/>
        <path d="${bridges}" stroke="white" stroke-width="13"/>
        <path d="${bridges}" stroke="#ffedc2" stroke-width="6"/>
      </g>
      <g text-anchor="middle" font-size="11" fill="#868894" stroke="white" stroke-width="3" paint-order="stroke">
        <text x="462" y="164">Union Avenue</text><text x="200" y="324">Market St</text>
        <text x="789" y="324">Broadway</text><text x="291" y="84">Franklin St</text>
        <text transform="translate(303 235) rotate(-90)">Fifth Avenue</text>
        <text transform="translate(783 235) rotate(-90)">Park Lane</text>
        <text transform="translate(644 234) rotate(-66)" stroke="none" fill="#498db7" font-style="italic" font-size="14">Blue River</text>
      </g>
      <g id="route" fill="none" stroke-linecap="round" stroke-linejoin="round"></g>
    </g>
    <g fill="#858896" font-weight="600" font-size="13" letter-spacing="2" text-anchor="middle" stroke="#f7f8f9" stroke-width="4" paint-order="stroke">
      ${labels.map(([x, y, text]) => `<text x="${x}" y="${y}">${text}</text>`).join("")}
    </g>
    <g id="markers"></g>`;
}
city.innerHTML = streets();
const routeLayer = document.querySelector("#route");
const markerLayer = document.querySelector("#markers");
const radians = (-8 * Math.PI) / 180;
function rotate(x, y) {
  return [
    480 + (x - 480) * Math.cos(radians) - (y - 240) * Math.sin(radians),
    240 + (x - 480) * Math.sin(radians) + (y - 240) * Math.cos(radians),
  ];
}

let zoom = 1,
  center = [480, 240],
  drag,
  selected,
  records,
  routes;
function viewport() {
  const aspect = city.clientWidth / city.clientHeight;
  const width = Math.max(960, 465 * aspect) / zoom;
  const height = width / aspect;
  center[0] = Math.min(960, Math.max(0, center[0]));
  center[1] = Math.min(480, Math.max(0, center[1]));
  city.setAttribute(
    "viewBox",
    [center[0] - width / 2, center[1] - height / 2, width, height].join(" "),
  );
  if (selected) drawMarkers();
}

function drawMarkers() {
  const scale = Math.max(0.87, Math.min(1.65, 910 / city.clientWidth)) / zoom;
  const [x, y] = rotate(...selected.path.at(-1));
  const [sx, sy] = rotate(...selected.path[0]);
  let html = `<circle cx="${sx}" cy="${sy}" r="8" fill="white" stroke="${selected.color}" stroke-width="5"/>
    <g transform="translate(${x} ${y}) scale(${scale})" fill="${selected.color}">
      <path d="M0 0Q-18 -17 -18 -28A18 18 0 1 1 18 -28Q18 -17 0 0" stroke="white" stroke-width="3"/>
      <circle cy="-28" r="6" fill="white"/>
    </g>`;
  for (const route of [...routes.filter((r) => r !== selected), selected]) {
    const event = records.get(route.id);
    if (!event) continue;
    // Invert the synthetic GPS projection used in routes.js.
    const [cx, cy] = rotate((event.lng + 74.04) / 0.00012, (40.75 - event.lat) / 0.00009);
    const active = route === selected;
    html += `<g transform="translate(${cx} ${cy}) scale(${scale})" data-id="${route.id}" style="cursor:pointer">
      <title>${route.id} · ${route.destination}</title>
      <circle r="${active ? 32 : 17}" fill="${route.color}" opacity=".17"/>
      <circle r="${active ? 21 : 10}" fill="${route.color}" stroke="white" stroke-width="3.5" style="filter:drop-shadow(0 2px 3px #15143840)"/>
      ${active ? '<g fill="none" stroke="white" stroke-width="2" stroke-linejoin="round"><path d="M-12 -8H3V5H-12ZM3 -4H8L12 1V5H3"/><circle cx="-7" cy="6" r="2.8" fill="currentColor"/><circle cx="7" cy="6" r="2.8" fill="currentColor"/></g>' : ""}
    </g>`;
  }
  markerLayer.innerHTML = html;
}

export function drawMap(allRoutes, events, active) {
  const changed = selected?.id !== active.id;
  routes = allRoutes;
  selected = active;
  records = events;
  if (changed) {
    zoom = 1;
    center = [480, 240];
    viewport();
  }
  const points = selected.path.join(" ");
  const progress = records.get(selected.id)?.progress || 0;
  routeLayer.innerHTML = `<polyline points="${points}" stroke="white" stroke-width="12"/>
    <polyline points="${points}" stroke="${selected.color}" stroke-width="7" opacity=".45"/>
    <polyline points="${points}" pathLength="1" stroke="${selected.color}" stroke-width="7" stroke-dasharray="${progress} 1"/>`;
  drawMarkers();
}

new ResizeObserver(viewport).observe(city);
document.querySelector("#plus").onclick = () => {
  zoom = Math.min(3, zoom + 0.5);
  viewport();
};
document.querySelector("#minus").onclick = () => {
  zoom = Math.max(1, zoom - 0.5);
  viewport();
};
document.querySelector("#reset").onclick = () => {
  zoom = 1;
  center = [480, 240];
  viewport();
};
city.onpointerdown = (e) => {
  drag = { x: e.clientX, y: e.clientY, center, id: e.target.closest("[data-id]")?.dataset.id };
  city.setPointerCapture(e.pointerId);
};
city.onpointermove = (e) => {
  if (!drag) return;
  const unit = city.viewBox.baseVal.width / city.clientWidth;
  center = [
    drag.center[0] + (drag.x - e.clientX) * unit,
    drag.center[1] + (drag.y - e.clientY) * unit,
  ];
  viewport();
};
city.onpointerup = (e) => {
  if (drag?.id && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5)
    document.getElementById(drag.id).click();
  drag = null;
};
city.onpointercancel = () => {
  drag = null;
};
