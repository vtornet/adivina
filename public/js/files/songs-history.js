import { logger } from "./logger.js";

/*
 * Reparto de canciones por vueltas: en cada década y categoría no se repite ninguna hasta que han
 * sonado todas. Se guarda en el dispositivo, por usuario, así:
 *   round:  archivos que ya han sonado en la vuelta actual
 *   recent: últimos que han sonado, del más antiguo al más nuevo (para no repetirlos al empezar otra vuelta)
 * Dos archivos con el mismo título (dos fragmentos de una película) cuentan como la misma canción.
 */
const PLAYED_KEY_PREFIX = "songsPlayed";
const MAX_RECENT = 300;

/** Título sin tildes ni signos, para reconocer la misma canción en archivos distintos. */
export function songKey(song) {
  return String(song.display || song.file || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function storageKey(decade, category) {
  return `${PLAYED_KEY_PREFIX}_${globalThis.currentUser?.email || "invitado"}_${decade}_${category}`;
}

function loadHistory(decade, category) {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey(decade, category)));
    // Hasta la v1.4.1 se guardaba solo la lista de archivos jugados
    if (Array.isArray(stored)) return { round: stored, recent: stored.slice(-MAX_RECENT) };
    if (Array.isArray(stored?.round) && Array.isArray(stored?.recent)) return stored;
  } catch (error) {
    logger.warn("Historial de canciones ilegible, se empieza de cero", error);
  }
  return { round: [], recent: [] };
}

function saveHistory(decade, category, history) {
  try {
    localStorage.setItem(storageKey(decade, category), JSON.stringify(history));
  } catch (error) {
    logger.warn("No se pudo guardar el historial de canciones", error);
  }
}

function shuffle(list) {
  const result = [...list];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/** Agrupa las canciones por título: Map(título -> [canciones]). */
function groupByTitle(songs) {
  const groups = new Map();
  songs.forEach((song) => {
    const key = songKey(song);
    if (groups.has(key)) groups.get(key).push(song);
    else groups.set(key, [song]);
  });
  return groups;
}

/**
 * Elige canciones sin repetir. Van primero las que aún no han sonado en esta vuelta; si no llegan, se
 * completa con las de la vuelta siguiente, dejando para el final las que han sonado hace poco.
 * @param {string} decade
 * @param {string} category
 * @param {Array<object>} pool - Todas las canciones de la lista.
 * @param {number} count - Cuántas hacen falta.
 * @param {Array<object>} [exclude] - Canciones que no pueden salir (las que ya están en la partida).
 * @returns {Array<object>} Como mucho `count` canciones; menos si la lista no da para más.
 */
export function pickSongs(decade, category, pool, count, exclude = []) {
  const { round, recent } = loadHistory(decade, category);
  const groups = groupByTitle(pool);
  const titleOf = new Map(pool.map((song) => [song.file, songKey(song)]));
  const playedTitles = new Set(round.map((file) => titleOf.get(file)));
  const recentTitles = new Set(
    recent.slice(-Math.floor(groups.size / 3) || recent.length).map((file) => titleOf.get(file)),
  );
  const excluded = new Set(exclude.map(songKey));

  const titles = shuffle([...groups.keys()].filter((title) => !excluded.has(title)));
  const recentLast = (list) => [
    ...list.filter((title) => !recentTitles.has(title)),
    ...list.filter((title) => recentTitles.has(title)),
  ];
  const pending = recentLast(titles.filter((title) => !playedTitles.has(title)));
  const played = recentLast(titles.filter((title) => playedTitles.has(title)));

  return [...pending, ...played].slice(0, count).map((title) => {
    // Con varios fragmentos del mismo título, mejor uno que no haya sonado hace poco
    const versions = shuffle(groups.get(title));
    return versions.find((song) => !recent.includes(song.file)) || versions[0];
  });
}

/**
 * Apunta una canción en cuanto suena, aunque luego se abandone la partida. Si con ella se completa la
 * lista, empieza una vuelta nueva.
 */
export function markSongPlayed(decade, category, song) {
  if (!decade || !category || !song?.file) return;

  const history = loadHistory(decade, category);
  if (history.recent.at(-1) === song.file) return; // otro intento de la misma pregunta

  history.recent = [...history.recent.filter((file) => file !== song.file), song.file].slice(-MAX_RECENT);
  if (!history.round.includes(song.file)) history.round.push(song.file);

  const pool = globalThis.configuracionCanciones?.[decade]?.[category] || [];
  const roundFiles = new Set(history.round);
  const groups = [...groupByTitle(pool).values()];
  if (groups.length > 0 && groups.every((versions) => versions.some((v) => roundFiles.has(v.file)))) {
    history.round = [];
    logger.debug(`Han sonado todas las canciones de ${decade}-${category}: empieza otra vuelta.`);
  }

  saveHistory(decade, category, history);
}
