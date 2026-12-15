import { showAppAlert } from "./modal-functions.js";
import { logger } from "./logger.js";
import { showScreen } from "./screen-functions.js";
import { getDecadeLabel, getCategoryLabel } from "./app-info-functions.js";
import { DECADES_WITH_SPECIALS, CATEGORY_ORDER } from "../constants/app-constants.js";
import { hasPremiumAccess, showPremiumModal, isPremiumCategory, isPremiumSelection } from "./premium-functions.js";
import { parseDisplay } from "./helpers.js";

/**
 * Muestra la pantalla para seleccionar una categoría y década para ver el listado de canciones.
 */
export async function showSongsListCategorySelection() {
  showScreen("songs-list-category-screen");
  const container = document.getElementById("songs-list-category-buttons");
  container.innerHTML = "";

  const decadesToLoad = DECADES_WITH_SPECIALS.filter(
    (decadeId) => decadeId !== "Todas" && decadeId !== "verano" && decadeId !== "especiales" && decadeId !== "elderly",
  );
  const loadPromises = decadesToLoad.flatMap((decadeId) =>
    ["espanol", "ingles"].map((categoryId) =>
      globalThis.loadSongsForDecadeAndCategory(decadeId, categoryId).catch((error) => {
        logger.warn(`No se pudo cargar la categoría ${categoryId} para la década ${decadeId}.`, error);
        return null;
      }),
    ),
  );

  await Promise.allSettled(loadPromises);

  DECADES_WITH_SPECIALS.forEach((decadeId) => {
    if (decadeId === "Todas" || decadeId === "verano" || decadeId === "elderly" || decadeId === "especiales") return;

    const decadeCategorySongs = globalThis.configuracionCanciones[decadeId];
    if (decadeCategorySongs) {
      const decadeHeader = document.createElement("h3");
      decadeHeader.textContent = getDecadeLabel(decadeId);
      container.appendChild(decadeHeader);

      const categoryButtonsForDecadeDiv = document.createElement("div");
      categoryButtonsForDecadeDiv.className = "list-grid";
      container.appendChild(categoryButtonsForDecadeDiv);

      ["espanol", "ingles"].forEach((categoryId) => {
        const songsArray = decadeCategorySongs[categoryId];
        if (Array.isArray(songsArray) && songsArray.length > 0) {
          const button = document.createElement("button");
          button.className = "category-btn";
          button.innerText = categoryId === "espanol" ? "En español" : "En inglés";
          button.onclick = () => displaySongsForCategory(decadeId, categoryId);
          categoryButtonsForDecadeDiv.appendChild(button);
        }
      });
    }
  });

  const specialsHeader = document.createElement("h3");
  specialsHeader.textContent = getDecadeLabel("especiales");
  const specialsGrid = document.createElement("div");
  specialsGrid.className = "list-grid";
  globalThis.EDICIONES_ESPECIALES.forEach((edition) => {
    const button = document.createElement("button");
    button.className = "category-btn";
    button.classList.toggle("locked", !hasPremiumAccess());
    button.textContent = getDecadeLabel(edition);
    button.onclick = () => displaySongsForCategory(edition, "consolidated");
    specialsGrid.appendChild(button);
  });
  container.append(specialsHeader, specialsGrid);
}

/**
 * Muestra la lista de canciones para una década y categoría específicas.
 * @param {string} decadeId - La década de las canciones a mostrar.
 * @param {string} categoryId - La categoría de las canciones a mostrar.
 */
export async function displaySongsForCategory(decadeId, categoryId) {
  let songsToDisplay;

  try {
    if (isPremiumSelection(decadeId, categoryId) && !hasPremiumAccess()) {
      // INDICACIÓN PRECISA: Usamos 'categoryId' que es la variable disponible en esta función
      showPremiumModal("Esta lista es contenido premium. Desbloquéala para ver sus canciones.");
      return;
    }
    await globalThis.loadSongsForDecadeAndCategory(decadeId, categoryId);
    songsToDisplay = globalThis.configuracionCanciones[decadeId][categoryId];
  } catch (error) {
    showAppAlert(
      `No se pudo cargar la lista de canciones para ${getDecadeLabel(decadeId)} - ${getCategoryLabel(categoryId)}.`,
    );
    logger.error("Error al cargar lista de canciones", error);
    showScreen("songs-list-category-screen");
    return;
  }

  const songsListContainer = document.getElementById("songs-list-container");
  const songsListCategoryTitle = document.getElementById("songs-list-category-title");

  songsListContainer.innerHTML = "";
  songsListCategoryTitle.textContent =
    categoryId === "consolidated"
      ? getDecadeLabel(decadeId)
      : `${getCategoryLabel(categoryId)} · ${getDecadeLabel(decadeId)}`;

  if (!songsToDisplay || songsToDisplay.length === 0) {
    songsListContainer.innerHTML = "<p>No hay canciones en esta categoría para la década seleccionada.</p>";
    showScreen("songs-list-display-screen");
    return;
  }

  const groupedSongs = {};
  const sortedSongs = [...songsToDisplay].sort((a, b) => {
    const nameA = parseDisplay(a.display).artist || parseDisplay(a.display).title;
    const nameB = parseDisplay(b.display).artist || parseDisplay(b.display).title;
    return nameA.localeCompare(nameB);
  });

  sortedSongs.forEach((song) => {
    const primaryName = (parseDisplay(song.display).artist || parseDisplay(song.display).title || "Sin Nombre").trim();
    const firstChar = primaryName.normalize("NFD").charAt(0).toUpperCase(); // sin tilde: Álex va en la A
    if (!groupedSongs[firstChar]) {
      groupedSongs[firstChar] = [];
    }
    groupedSongs[firstChar].push(song);
  });

  const alphaIndexDiv = document.createElement("div");
  alphaIndexDiv.className = "alpha-index";
  songsListContainer.appendChild(alphaIndexDiv);

  const sortedLetters = Object.keys(groupedSongs).sort();
  sortedLetters.forEach((letter) => {
    const link = document.createElement("a");
    link.href = `#letter-${letter}`;
    link.textContent = letter;
    alphaIndexDiv.appendChild(link);
  });

  sortedLetters.forEach((letter) => {
    const letterHeader = document.createElement("h3");
    letterHeader.id = `letter-${letter}`;
    letterHeader.textContent = letter;
    letterHeader.className = "letter-header";
    songsListContainer.appendChild(letterHeader);

    groupedSongs[letter].forEach((song) => {
      const songDiv = document.createElement("div");
      songDiv.className = "song-item-card";

      const textContent = document.createElement("span");
      textContent.style.flexGrow = "1";
      textContent.innerHTML = `<strong>${parseDisplay(song.display).artist}</strong>${parseDisplay(song.display).title ? `<br>${parseDisplay(song.display).title}` : ""}`;
      songDiv.appendChild(textContent);

      if (song.listenUrl && song.listenUrl.length > 5 && !song.listenUrl.includes("URL_DE_BÚSQUEDA_PENDIENTE")) {
        const listenBtn = document.createElement("button");
        listenBtn.className = "btn small-listen-btn";

        const icon = song.platform === "spotify" ? "🎧" : "▶";
        listenBtn.textContent = icon;
        listenBtn.onclick = () => globalThis.open(song.listenUrl, "_blank");
        listenBtn.setAttribute("aria-label", `Escuchar ${song.display}`);

        songDiv.appendChild(listenBtn);
      } else {
        const noLinksText = document.createElement("span");
        noLinksText.style.fontSize = "0.8rem";
        noLinksText.style.color = "var(--warning-color)";
        noLinksText.textContent = " (Sin enlace)";
        textContent.appendChild(noLinksText);
      }

      songsListContainer.appendChild(songDiv);
    });
  });

  showScreen("songs-list-display-screen");
}

/**
 * Carga todas las décadas para una categoría específica (modo "Todas").
 * @param {string} categoryId - La categoría a cargar.
 */
export async function loadAllDecadesForCategory(categoryId) {
  const decadesToFetch = ["80s", "90s", "00s", "10s", "actual"];

  globalThis.configuracionCanciones["Todas"] = globalThis.configuracionCanciones["Todas"] || {};
  globalThis.configuracionCanciones["Todas"][categoryId] = [];

  // Cargar en paralelo (songs-loader ya se encarga de ignorar lo que no esté en whitelist)
  const fetchPromises = decadesToFetch.map((dec) => globalThis.loadSongsForDecadeAndCategory(dec, categoryId));
  await Promise.allSettled(fetchPromises);

  const consolidatedPool = [];

  decadesToFetch.forEach((dec) => {
    const internalKey = dec.toLowerCase() === "actual" ? "actual" : dec;

    const allowedInDecade = globalThis.VALID_CATEGORIES_PER_DECADE
      ? globalThis.VALID_CATEGORIES_PER_DECADE[internalKey]
      : [];

    if (allowedInDecade.includes(categoryId)) {
      const songsInDecade = globalThis.configuracionCanciones?.[internalKey]?.[categoryId];
      if (Array.isArray(songsInDecade)) {
        const safeSongs = songsInDecade.filter((song) => {
          if (song.originalCategory && song.originalCategory !== categoryId) return false;
          return true;
        });
        consolidatedPool.push(...safeSongs);
      }
    }
  });

  globalThis.configuracionCanciones["Todas"][categoryId] = consolidatedPool;
}
