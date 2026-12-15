import { DECADES_ORDER, CATEGORY_ORDER } from "../constants/app-constants.js";
import { startSpecialGame } from "./gameplay-core.js";
import { getDecadeLabel, getCategoryLabel, getDecadesForSelect, getCategoriesForSelect } from "./app-info-functions.js";
import { hasPremiumAccess, showPremiumModal, isPremiumCategory, hasCategoryAccess } from "./premium-functions.js";
import { showAppAlert } from "./modal-functions.js";
import { populateDecadeOptions, populateCategoryOptions } from "./populate-functions.js";

export function updatePremiumButtonsState() {
  const summerButton = document.getElementById("summer-songs-btn");
  if (!summerButton) return;

  if (hasPremiumAccess()) {
    summerButton.classList.remove("locked");
  } else {
    summerButton.classList.add("locked");
  }
}

const DECADE_KEYS = { "80s": "80", "90s": "90", "00s": "00", "10s": "10", actual: "Hoy", especiales: "★", Todas: "∞" };
const CATEGORY_ICONS = {
  espanol: "💃",
  ingles: "🎤",
  peliculas: "🎬",
  series: "🍿",
  tv: "📺",
  infantiles: "🧸",
  anuncios: "📢",
};
const EDITION_ICONS = {
  exitos: "🌟",
  numerosuno: "🥇",
  rock: "🎸",
  eurovision: "🎙️",
  ot: "⭐",
  disney: "🏰",
  verano: "☀️",
  navidad: "🎄",
};
const EDITION_NOTES = {
  exitos: "Los clásicos de siempre",
  numerosuno: "Lo más vendido y escuchado en España",
  rock: "De 1954 a 2017",
  eurovision: "Ganadoras y favoritas",
  ot: "Las voces de la academia",
  disney: "¿De qué película es?",
  verano: "Las que sonaban en la playa",
  navidad: "Villancicos y éxitos navideños",
};

/** Botón de opción con su ficha (número, letra o icono), como las votaciones del directo. */
function createOption({ key, label, note, onClick, className = "", locked = false }) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `option ${className}`.trim();
  button.classList.toggle("locked", locked);

  const keyEl = document.createElement("span");
  keyEl.className = "key";
  keyEl.textContent = key;
  const text = document.createElement("span");
  text.className = "option-text";
  text.textContent = label;
  if (note) {
    const small = document.createElement("small");
    small.textContent = note;
    text.append(small);
  }
  button.append(keyEl, text);
  button.onclick = onClick;
  return button;
}

function createBackButton(label) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn secondary";
  button.textContent = label;
  button.onclick = () => showScreen("decade-selection-screen");
  return button;
}

export function generateCategoryButtons() {
  const container = document.getElementById("category-buttons");
  container.innerHTML = "";

  const key = gameState.selectedDecade;

  const titleEl = document.getElementById("category-screen-title");
  if (titleEl) titleEl.textContent = getDecadeLabel(key);
  const subtitleEl = document.getElementById("category-screen-subtitle");
  if (subtitleEl) subtitleEl.textContent = key === "especiales" ? "Elige una edición" : "Elige una categoría";

  // --- EDICIONES ESPECIALES ---
  if (key === "especiales") {
    const locked = !hasPremiumAccess();
    globalThis.EDICIONES_ESPECIALES.forEach((edition) => {
      container.appendChild(
        createOption({
          key: EDITION_ICONS[edition],
          label: getDecadeLabel(edition),
          note: EDITION_NOTES[edition],
          locked,
          onClick: () => startSpecialGame(edition), // si no tiene acceso, enseña el aviso premium
        }),
      );
    });
    container.appendChild(createBackButton("Volver"));
    return;
  }

  // --- TODAS LAS DÉCADAS ---
  if (key === "Todas") {
    globalThis.allPossibleCategories.forEach((categoryId) => {
      const label = getCategoryLabel(categoryId);
      const locked = isPremiumCategory(categoryId) && !hasCategoryAccess(categoryId);
      container.appendChild(
        createOption({
          key: CATEGORY_ICONS[categoryId],
          label,
          locked,
          onClick: locked
            ? () => showPremiumModal(`¿Quieres desbloquear <strong>${label}</strong>?`, categoryId)
            : () => selectCategory(categoryId),
        }),
      );
    });
    container.appendChild(createBackButton("Volver a Décadas"));
    return;
  }

  // --- 4. DÉCADAS NORMALES ---
  const internalKey = key.toLowerCase() === "actual" ? "actual" : key;

  // AQUÍ ESTÁ LA MAGIA: Leemos la whitelist en lugar de hacer 'ifs' manuales
  const allowedCategories = globalThis.VALID_CATEGORIES_PER_DECADE
    ? globalThis.VALID_CATEGORIES_PER_DECADE[internalKey]
    : [];

  // Mapeo seguro de datos
  if (typeof globalThis.allSongsByDecadeAndCategory !== "undefined") {
    let dataFound = globalThis.allSongsByDecadeAndCategory[internalKey];
    if (dataFound) configuracionCanciones[key] = dataFound;
  }

  const currentDecadeSongs = configuracionCanciones[key] || {};

  const catsToRender =
    typeof globalThis.allPossibleCategories !== "undefined" ? globalThis.allPossibleCategories : CATEGORY_ORDER;

  catsToRender.forEach((categoryId) => {
    // Las categorías que no existen en esta década no se enseñan
    if (!allowedCategories.includes(categoryId)) return;

    const label = getCategoryLabel(categoryId);
    const option = { key: CATEGORY_ICONS[categoryId], label };
    const songs = currentDecadeSongs[categoryId];

    if (isPremiumCategory(categoryId) && !hasCategoryAccess(categoryId)) {
      option.locked = true;
      option.onClick = () =>
        showPremiumModal(`¿Quieres desbloquear <strong>${label}</strong> en todas las décadas?`, categoryId);
    } else if (!Array.isArray(songs) || songs.length < 4) {
      option.note = "En mantenimiento";
      option.className = "unavailable";
      option.onClick = () => showAppAlert("Estamos actualizando esta categoría. Inténtalo más tarde.");
    } else {
      option.note = `${songs.length} canciones`;
      option.onClick = () => selectCategory(categoryId);
    }
    container.appendChild(createOption(option));
  });

  container.appendChild(createBackButton("Volver a Décadas"));
}

export async function generateDecadeButtons() {
  const container = document.getElementById("decade-buttons");
  container.innerHTML = "";

  const decadeLabels = { "80s": "Años 80", "90s": "Años 90", "00s": "Años 2000", "10s": "Años 2010", actual: "Actual" };

  DECADES_ORDER.forEach((decadeId) => {
    const isSpecial = decadeId === "especiales";
    container.appendChild(
      createOption({
        key: DECADE_KEYS[decadeId],
        label: decadeLabels[decadeId] || getDecadeLabel(decadeId),
        note: isSpecial ? "Rock, Eurovisión, OT, Disney, Navidad…" : "",
        className: isSpecial ? "wide featured" : "tile",
        onClick: () => selectDecade(decadeId),
      }),
    );
  });

  container.appendChild(
    createOption({
      key: DECADE_KEYS.Todas,
      label: getDecadeLabel("Todas"),
      note: "Mezcla de los 80 a hoy",
      className: "wide",
      locked: !hasPremiumAccess(),
      onClick: () => selectDecade("Todas"),
    }),
  );
}

export function populateOnlineSelectors() {
  populateDecadeOptions("online-decade-btn", "online-decade-select", getDecadesForSelect());
  populateCategoryOptions("online-category-btn", "online-category-select", getCategoriesForSelect());
}

export function populateInviteSelectors() {
  populateDecadeOptions("invite-decade-btn", "invite-decade-select", getDecadesForSelect());
  populateCategoryOptions("invite-category-btn", "invite-category-select", getCategoriesForSelect());
}
