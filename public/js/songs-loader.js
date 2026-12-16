// Lista blanca de categorías válidas por década
const VALID_CATEGORIES_PER_DECADE = {
  "80s": ["espanol", "ingles", "peliculas", "series", "tv", "infantiles", "anuncios"],
  "90s": ["espanol", "ingles", "peliculas", "series", "tv", "infantiles", "anuncios"],
  "00s": ["espanol", "ingles", "peliculas", "series", "tv"],
  "10s": ["espanol", "ingles"],
  actual: ["espanol", "ingles"],
  verano: ["consolidated"],
  elderly: ["consolidated"],
};

const allDecadesDefined = ["80s", "90s", "00s", "10s", "actual", "verano"];
const allPossibleCategories = ["espanol", "ingles", "peliculas", "series", "tv", "infantiles", "anuncios"];

globalThis.allDecadesDefined = allDecadesDefined;
globalThis.allPossibleCategories = allPossibleCategories;
// Exportamos la lista blanca para que main.js la pueda leer
globalThis.VALID_CATEGORIES_PER_DECADE = VALID_CATEGORIES_PER_DECADE;

// Canciones que vienen del juego de los directos (data/songs-directos, generadas con scripts/importar-directos.mjs).
// En las décadas se suman a las de siempre; las ediciones especiales solo existen ahí.
const DIRECTOS_POR_DECADA = {
  "80s": ["espanol", "ingles"],
  "90s": ["espanol", "ingles"],
  "00s": ["espanol", "ingles"],
  "10s": ["espanol", "ingles"],
  actual: ["espanol", "ingles"],
};
const EDICIONES_ESPECIALES = ["exitos", "numerosuno", "rock", "eurovision", "ot", "disney", "verano", "navidad"];
globalThis.EDICIONES_ESPECIALES = EDICIONES_ESPECIALES;

const cancionesDirectos = {};
globalThis.registrarCancionesDirectos = (decade, category, songs) => {
  cancionesDirectos[`${decade}/${category}`] = songs;
};

function cargarScript(src) {
  return new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = src;
    script.onload = () => resolve(true);
    script.onerror = () => {
      script.remove();
      console.warn(`⚠️ No se pudo cargar: ${src}`);
      resolve(false);
    };
    document.head.appendChild(script);
  });
}

// Cargas en curso o terminadas: dos llamadas a la vez esperan a la misma carga.
const cargas = new Map();

/**
 * Carga las canciones para una década y categoría específica desde sus archivos JS.
 * @param {string} decade - La década seleccionada (ej. '80s', 'Todas') o una edición especial (ej. 'rock').
 * @param {string} category - La categoría seleccionada (ej. 'espanol', 'consolidated').
 * @returns {Promise<void>} Una promesa que se resuelve cuando las canciones han sido cargadas.
 */
async function loadSongsForDecadeAndCategory(decade, category) {
  if (decade === "Todas") {
    return loadAllSongs();
  }

  const key = decade.toLowerCase() === "actual" ? "actual" : decade;
  const carga = claveLista(key, category);
  if (!cargas.has(carga)) {
    cargas.set(
      carga,
      cargarLista(key, category).then((ok) => {
        if (!ok) cargas.delete(carga); // sin conexión: se vuelve a intentar la próxima vez
      }),
    );
  }
  return cargas.get(carga);
}

async function cargarLista(key, category) {
  const store = globalThis.allSongsByDecadeAndCategory;
  store[key] = store[key] || {};
  store[key][category] = []; // si es un reintento, se parte de cero para no repetir canciones

  const soloDirectos = EDICIONES_ESPECIALES.includes(key) && key !== "verano";
  const conDirectos = soloDirectos || DIRECTOS_POR_DECADA[key]?.includes(category);

  const resultados = await Promise.all([
    soloDirectos || cargarScript(`/data/songs/${key}/${category}.js`),
    !conDirectos || cargarScript(`/data/songs-directos/${key}/${category}.js`),
  ]);

  const songs = [...(store[key][category] || []), ...(cancionesDirectos[claveLista(key, category)] || [])];
  songs.forEach((song) => {
    song.originalDecade = key;
    song.originalCategory = category;
  });
  store[key][category] = songs;
  return resultados.every(Boolean);
}

function claveLista(key, category) {
  return `${key}/${category}`;
}

/**
 * Consolida todas las canciones de todas las décadas y categorías en un solo array
 * bajo globalThis.allSongsByDecadeAndCategory['Todas']['consolidated'].
 * Carga dinámicamente los archivos si aún no están cargados.
 * @returns {Promise<void>} Una promesa que se resuelve cuando todas las canciones han sido consolidadas.
 */
async function loadAllSongs() {
  // Si ya está consolidado y tiene canciones, no volver a procesar
  if (
    globalThis.allSongsByDecadeAndCategory["Todas"] &&
    globalThis.allSongsByDecadeAndCategory["Todas"]["consolidated"] &&
    globalThis.allSongsByDecadeAndCategory["Todas"]["consolidated"].length > 0
  ) {
    console.log("Todas las canciones ya consolidadas y cargadas.");
    return;
  }

  let allConsolidatedSongs = [];
  let loadPromises = [];

  // Cargar todos los archivos de canciones específicos de cada década/categoría
  for (const decade of allDecadesDefined) {
    for (const category of allPossibleCategories) {
      // Las demás listas no tienen audio: son canciones pop puestas por error
      if (!VALID_CATEGORIES_PER_DECADE[decade]?.includes(category)) continue;
      loadPromises.push(
        loadSongsForDecadeAndCategory(decade, category).catch((e) => {
          return null;
        }),
      );
    }
  }

  // Esperar a que todas las promesas de carga se resuelvan (o rechacen)
  await Promise.allSettled(loadPromises);

  // Consolidar todas las canciones cargadas
  for (const decade of allDecadesDefined) {
    const internalKey = decade.toLowerCase() === "actual" ? "actual" : decade;
    const decadeData = globalThis.allSongsByDecadeAndCategory[internalKey];
    if (decadeData) {
      for (const category in decadeData) {
        const songsArray = decadeData[category];
        if (Array.isArray(songsArray)) {
          songsArray.forEach((song) => {
            if (!song.originalDecade) song.originalDecade = internalKey;
            if (!song.originalCategory) song.originalCategory = category;
          });
          allConsolidatedSongs = allConsolidatedSongs.concat(songsArray);
        }
      }
    }
  }

  // Almacenar el resultado consolidado
  globalThis.allSongsByDecadeAndCategory["Todas"] = globalThis.allSongsByDecadeAndCategory["Todas"] || {};
  globalThis.allSongsByDecadeAndCategory["Todas"]["consolidated"] = allConsolidatedSongs;
  console.log(`Consolidado 'Todas' con ${allConsolidatedSongs.length} canciones.`);
}

/**
 * Función auxiliar para obtener todas las categorías que existen para una década.
 * @param {string} decadeId - La década.
 * @returns {Array<string>} Un array de nombres de categorías esperadas para esa década.
 */
function getExpectedCategoriesForDecade(decadeId) {
  return allPossibleCategories;
}

// Exportar funciones necesarias para main.js
globalThis.loadSongsForDecadeAndCategory = loadSongsForDecadeAndCategory;
