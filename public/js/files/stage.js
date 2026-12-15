// stage.js - El "plató": vinilo con cuenta atrás, ecualizador, confeti, solución y podio.
// Mismo aspecto que el juego de los directos de TikTok.
import { parseDisplay } from "./helpers.js";

const RING_LENGTH = 1156; // perímetro del aro del disco (2πr, r = 184)
const reducedMotion = globalThis.matchMedia("(prefers-reduced-motion: reduce)");

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// ---------- Disco ----------
let ringFrame = null;

/**
 * Cambia el estado del disco.
 * @param {"ready"|"playing"|"played"} state - listo para escuchar, sonando o ya escuchado.
 * @param {number} seconds - Duración del fragmento del intento actual.
 */
export function setDiscState(state, seconds) {
  const disc = document.getElementById("play-song-btn");
  const label = document.getElementById("disc-label");
  const hint = document.getElementById("disc-hint");
  const ring = document.getElementById("disc-ring");
  if (!disc) return;

  cancelAnimationFrame(ringFrame);
  disc.classList.remove("is-ready", "is-playing", "is-played", "is-urgent");
  disc.classList.add(`is-${state}`);
  disc.disabled = state !== "ready";
  document.body.classList.toggle("music-on", state === "playing");
  ring.style.strokeDashoffset = state === "played" ? RING_LENGTH : 0;

  if (state === "ready") {
    label.textContent = "▶";
    hint.textContent = `Toca el disco: suenan ${seconds} segundos`;
    return;
  }
  if (state === "played") {
    label.textContent = "?";
    hint.textContent = "¿Qué canción es?";
    return;
  }

  hint.textContent = "Escucha con atención…";
  const audio = globalThis.audioPlayer;
  const tick = () => {
    const left = Math.max(0, seconds - audio.currentTime);
    label.textContent = Math.ceil(left);
    ring.style.strokeDashoffset = RING_LENGTH * (1 - left / seconds);
    disc.classList.toggle("is-urgent", left > 0 && left <= 2);
    ringFrame = requestAnimationFrame(tick);
  };
  tick();
}

// ---------- Solución ----------
export function showSolution(song, message) {
  const box = document.getElementById("solution");
  if (!box) return;
  const { artist, title } = parseDisplay(song.display);
  box.replaceChildren(el("small", "", message), el("strong", "", title || artist));
  // En películas, series y programas la segunda parte es el año, que ya sale como título
  const detail = title ? [artist, song.year].filter(Boolean).join(" · ") : "";
  if (detail) box.append(el("span", "", detail));
  box.hidden = false;
}

export function hideSolution() {
  const box = document.getElementById("solution");
  if (box) box.hidden = true;
}

// ---------- Resultados ----------
/**
 * Pinta la pantalla de fin de partida: marcador con un jugador, podio con dos o más.
 * @param {Array} players - Jugadores ordenados de más a menos puntos.
 * @param {number} maxScore - Puntuación máxima posible.
 */
export function renderResults(players, maxScore) {
  const headline = document.getElementById("winner-display");
  const board = document.getElementById("final-scores");
  board.replaceChildren();

  if (players.length === 1) {
    const { name, score } = players[0];
    const ratio = score / maxScore;
    headline.textContent =
      ratio === 1 ? "¡Pleno perfecto!" : ratio >= 0.8 ? "¡Qué oído!" : ratio >= 0.5 ? "¡Buena partida!" : "¡A por la revancha!";
    const card = el("div", "score-card");
    const points = el("div", "score-big", score);
    points.append(el("small", "", `/${maxScore}`));
    card.append(points, el("p", "", `puntos de ${name}`));
    board.append(card);
    if (ratio >= 0.5) launchConfetti(120);
    return;
  }

  // Con empate, los empatados comparten puesto
  const placed = players.map((p) => ({ ...p, place: players.filter((o) => o.score > p.score).length + 1 }));
  const winners = placed.filter((p) => p.place === 1);
  headline.textContent =
    winners.length > 1 ? `¡Empate entre ${winners.map((w) => w.name).join(" y ")}!` : `¡Gana ${winners[0].name}!`;

  const podium = el("div", "podium");
  // Orden visual: segundo, primero, tercero
  [placed[1], placed[0], placed[2]].forEach((p) => {
    if (!p) return;
    const step = el("div", `step place-${p.place}`);
    step.append(el("span", "who", p.name), el("span", "pts", `${p.score} puntos`), el("div", "block", p.place));
    podium.append(step);
  });
  board.append(podium);

  if (placed.length > 3) {
    const rest = el("ol", "rest");
    placed.slice(3).forEach((p) => {
      const row = el("li");
      row.append(el("span", "key", p.place), el("span", "who", p.name), el("span", "pts", p.score));
      rest.append(row);
    });
    board.append(rest);
  }
  launchConfetti(160);
}

// ---------- Confeti ----------
export function launchConfetti(amount = 60) {
  if (reducedMotion.matches) return;
  const canvas = document.getElementById("confetti");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  canvas.width = innerWidth;
  canvas.height = innerHeight;
  const colors = ["#ffd23f", "#ff3d8b", "#46e3d2", "#fff6e5"];
  const pieces = Array.from({ length: amount }, (_, i) => ({
    x: innerWidth / 2 + (Math.random() - 0.5) * 120,
    y: innerHeight * 0.35,
    vx: (Math.random() - 0.5) * 14,
    vy: -6 - Math.random() * 10,
    size: 6 + Math.random() * 7,
    turn: Math.random() * Math.PI,
    color: colors[i % colors.length],
  }));

  cancelAnimationFrame(canvas.frame);
  let last = performance.now();
  const draw = (now) => {
    const step = Math.min(3, (now - last) / 16.7);
    last = now;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    let alive = false;
    for (const p of pieces) {
      p.vy += 0.4 * step;
      p.x += p.vx * step;
      p.y += p.vy * step;
      p.turn += 0.15 * step;
      if (p.y > canvas.height) continue;
      alive = true;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.turn);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      ctx.restore();
    }
    if (alive) canvas.frame = requestAnimationFrame(draw);
    else ctx.clearRect(0, 0, canvas.width, canvas.height);
  };
  canvas.frame = requestAnimationFrame(draw);
}

// ---------- Ecualizador de fondo ----------
// Es decorativo: no analiza el audio, solo se anima más mientras suena una canción.
export function startEqualizer() {
  const box = document.getElementById("equalizer");
  if (!box) return;
  const bars = Array.from({ length: 24 }, (_, i) => {
    const bar = el("i");
    bar.style.setProperty("--h", `${25 + Math.round(Math.abs(Math.sin(i * 1.7)) * 75)}%`);
    bar.style.animationDuration = `${0.45 + ((i * 7) % 10) / 22}s`;
    return bar;
  });
  box.replaceChildren(...bars);
}
