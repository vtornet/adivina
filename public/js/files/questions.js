import { showAppAlert } from "./modal-functions.js";
import { logger } from "./logger.js";
import { showScreen } from "./screen-functions.js";
import { getDecadeLabel, getCategoryLabel } from "./app-info-functions.js";
import { parseDisplay } from "./helpers.js";
import { playAudioSnippet, snippetSeconds } from "./audio-manager.js";
import { setDiscState, showSolution, hideSolution, launchConfetti } from "./stage.js";

const ANSWER_KEYS = ["A", "B", "C", "D"];

// Título sin tildes ni signos, para no ofrecer dos veces la misma canción con archivos distintos
function songKey(song) {
  return String(song.display || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

/**
 * Configura la siguiente pregunta del juego.
 */
export function setupQuestion(nextPlayerOrEndGameCallback) {
  globalThis.gameState.nextCallback = nextPlayerOrEndGameCallback;
  const currentPlayer = globalThis.gameState.players[globalThis.gameState.currentPlayerIndex];

  if (currentPlayer.questionsAnswered >= globalThis.gameState.totalQuestionsPerPlayer) {
    if (nextPlayerOrEndGameCallback) {
      nextPlayerOrEndGameCallback();
    }
    return;
  }

  clearTimeout(globalThis.audioPlaybackTimeout);

  // Limpieza preventiva de listeners de audio
  if (globalThis.activeTimeUpdateListener) {
    globalThis.audioPlayer.removeEventListener("timeupdate", globalThis.activeTimeUpdateListener);
    globalThis.activeTimeUpdateListener = null;
  }

  globalThis.audioPlayer.pause();

  globalThis.gameState.attempts = 3;
  globalThis.gameState.hasPlayed = false;

  const currentQuestion = currentPlayer.questions[currentPlayer.questionsAnswered];

  document.getElementById("player-name-display").textContent = currentPlayer.name;

  // Lógica de visualización de título
  const categoryDisplayEl = document.getElementById("category-display");
  if (globalThis.gameState.category === "consolidated") {
    categoryDisplayEl.innerText = getDecadeLabel(globalThis.gameState.selectedDecade);
  } else {
    categoryDisplayEl.innerText = `${getCategoryLabel(globalThis.gameState.category)}\u00a0· ${getDecadeLabel(globalThis.gameState.selectedDecade)}`;
  }

  document.getElementById("question-counter").innerText =
    `Canción ${currentPlayer.questionsAnswered + 1}/${globalThis.gameState.totalQuestionsPerPlayer}`;
  document.getElementById("points-display").innerText = currentPlayer.score;
  hideSolution();

  updateAttemptsCounter();

  const answerButtonsContainer = document.getElementById("answer-buttons");
  answerButtonsContainer.innerHTML = "";

  // Seleccionar el Pool correcto
  const allSongsToChooseFromForOptions =
    globalThis.gameState.selectedDecade === "Todas"
      ? globalThis.configuracionCanciones?.["Todas"]?.[globalThis.gameState.category]
      : globalThis.configuracionCanciones?.[globalThis.gameState.selectedDecade]?.[globalThis.gameState.category];

  if (!Array.isArray(allSongsToChooseFromForOptions) || allSongsToChooseFromForOptions.length < 4) {
    logger.error(
      `Pool no válido para ${globalThis.gameState.selectedDecade} - ${globalThis.gameState.category}`,
    );
    showAppAlert(
      `No hay suficientes canciones en '${getCategoryLabel(globalThis.gameState.category)}' para ${getDecadeLabel(globalThis.gameState.selectedDecade)}.`,
    );
    showScreen("category-screen");
    return;
  }

  let options = [currentQuestion];
  let safetyCounter = 0; // Protección contra bucles infinitos

  while (options.length < 4 && safetyCounter < 200) {
    safetyCounter++;
    const randomSong =
      allSongsToChooseFromForOptions[Math.floor(Math.random() * allSongsToChooseFromForOptions.length)];

    // 1. Evitar duplicados
    const isDuplicate = options.some((opt) => songKey(opt) === songKey(randomSong));

    // 2. Evitar que sea la respuesta correcta
    const isCorrectAnswer = randomSong.file === currentQuestion.file;

    // 3. FILTRO ESTRICTO DE CATEGORÍA
    let isCategoryMismatch = false;
    if (
      globalThis.gameState.category !== "consolidated" &&
      randomSong.originalCategory &&
      randomSong.originalCategory !== globalThis.gameState.category
    ) {
      isCategoryMismatch = true;
    }

    if (!isDuplicate && !isCorrectAnswer && !isCategoryMismatch) {
      options.push(randomSong);
    }
  }

  // Fallback de seguridad
  if (options.length < 4) {
    logger.warn("No se encontraron suficientes distractores estrictos. Rellenando con pool disponible.");
    let fallbackSafety = 0;
    while (options.length < 4 && fallbackSafety < 100) {
      fallbackSafety++;
      const randomSong =
        allSongsToChooseFromForOptions[Math.floor(Math.random() * allSongsToChooseFromForOptions.length)];
      if (!options.some((opt) => opt.file === randomSong.file) && randomSong.file !== currentQuestion.file) {
        options.push(randomSong);
      }
    }
  }

  options.sort(() => 0.5 - Math.random());

  options.forEach((option, index) => {
    const button = document.createElement("button");
    button.className = "btn answer-btn";
    const parsedDisplay = parseDisplay(option.display);
    const key = document.createElement("span");
    key.className = "key";
    key.textContent = ANSWER_KEYS[index];
    const text = document.createElement("span");
    text.className = "answer-text";
    const main = document.createElement("strong");
    main.textContent = parsedDisplay.artist;
    text.append(main, parsedDisplay.title);
    button.append(key, text);
    button.dataset.correct = option.file === currentQuestion.file;
    button.onclick = () =>
      checkAnswer(option.file === currentQuestion.file, button, nextPlayerOrEndGameCallback);
    answerButtonsContainer.appendChild(button);
  });

  document.getElementById("play-song-btn").onclick = playAudioSnippet;
  setDiscState("ready", snippetSeconds());
}

/**
 * Actualiza el contador de intentos y su color.
 */
export function updateAttemptsCounter() {
  const counter = document.getElementById("attempts-counter");
  if (!counter) return;

  const { attempts } = globalThis.gameState;
  counter.dataset.left = attempts;
  counter.setAttribute("aria-label", `Intentos: ${attempts}`);
}

/**
 * Verifica la respuesta del jugador.
 * @param {boolean} isCorrect - True si la respuesta es correcta, false si es incorrecta.
 * @param {HTMLElement} button - El botón de respuesta que se pulsó.
 */
export function checkAnswer(isCorrect, button, nextPlayerOrEndGameCallback) {
  if (!globalThis.gameState.hasPlayed) {
    showAppAlert("¡Primero toca el disco para escuchar la canción!");
    return;
  }

  // LIMPIEZA DE AUDIO Y LISTENERS
  clearTimeout(globalThis.audioPlaybackTimeout);

  if (globalThis.activeTimeUpdateListener) {
    globalThis.audioPlayer.removeEventListener("timeupdate", globalThis.activeTimeUpdateListener);
    globalThis.activeTimeUpdateListener = null;
  }

  globalThis.audioPlayer.pause();
  globalThis.audioPlayer.currentTime = 0;

  // Bloqueamos TODOS momentáneamente al pulsar
  document.querySelectorAll(".answer-btn").forEach((btn) => btn.classList.add("disabled"));

  setDiscState("played");
  const player = globalThis.gameState.players[globalThis.gameState.currentPlayerIndex];
  const song = player.questions[player.questionsAnswered];

  if (isCorrect) {
    globalThis.sfxAcierto.currentTime = 0;
    globalThis.sfxAcierto.play();
    const points = { 3: 3, 2: 2, 1: 1 };
    const earned = points[globalThis.gameState.attempts];
    player.score += earned;
    button.classList.add("correct");
    player.questionsAnswered++;
    document.getElementById("points-display").innerText = player.score;
    showSolution(song, `¡Correcto! +${earned} ${earned === 1 ? "punto" : "puntos"}`);
    launchConfetti();

    setTimeout(() => {
      if (nextPlayerOrEndGameCallback) nextPlayerOrEndGameCallback();
    }, 1800);
  } else {
    globalThis.sfxError.currentTime = 0;
    globalThis.sfxError.play();

    button.classList.add("incorrect");

    globalThis.gameState.attempts--;
    updateAttemptsCounter();

    if (globalThis.gameState.attempts > 0) {
      setTimeout(() => {
        document.querySelectorAll(".answer-btn").forEach((btn) => {
          if (!btn.classList.contains("incorrect")) {
            btn.classList.remove("disabled");
          }
        });

        globalThis.gameState.hasPlayed = false;
        setDiscState("ready", snippetSeconds());
      }, 1500);
    } else {
      player.questionsAnswered++;
      document.querySelector('.answer-btn[data-correct="true"]')?.classList.add("correct");
      showSolution(song, "Era…");
      setTimeout(() => {
        if (nextPlayerOrEndGameCallback) nextPlayerOrEndGameCallback();
      }, 2800);
    }
  }
}
