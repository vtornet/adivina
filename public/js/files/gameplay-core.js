import { showAppAlert } from "./modal-functions.js";
import { logger } from "./logger.js";
import { showScreen } from "./screen-functions.js";
import { hasPremiumAccess, showPremiumModal } from "./premium-functions.js";
import { saveUserScores } from "./user-functions.js";
import { saveGameResult } from "./game-functions.js";
import { updateRecentSongsHistory, getRecentSongs, resetSongHistory } from "./songs-history.js";
import { setEndGameNavigationButtons, setOnlineMenuButtonVisibility } from "./navigation-functions.js";
import { shareGameResultHandler } from "./share-functions.js";
import { playAudioSnippet } from "./audio-manager.js";
import { setupQuestion, updateAttemptsCounter, checkAnswer } from "./questions.js";
import { showHeadphonesTip } from "./helpers.js";
import { getDecadeLabel } from "./app-info-functions.js";
import { renderResults } from "./stage.js";


/**
 * Permite al usuario seleccionar el número de jugadores y prepara los inputs para sus nombres.
 * @param {number} numPlayers - El número de jugadores seleccionado.
 */
export function selectPlayers(numPlayers) {
  if (!globalThis.currentUser || !globalThis.currentUser.playerName) {
    showAppAlert("Debes iniciar sesión y establecer tu nombre de jugador para continuar.");
    showScreen("login-screen");
    return;
  }

  globalThis.gameState.playerCount = numPlayers;
  const otherPlayerNamesInputsDiv = document.getElementById("other-player-names-inputs");
  otherPlayerNamesInputsDiv.innerHTML = "";

  document.getElementById("logged-in-player-name").textContent = globalThis.currentUser.playerName;

  for (let i = 1; i < numPlayers; i++) {
    const input = document.createElement("input");
    input.type = "text";
    input.className = "text-input";
    input.placeholder = `Nombre del Jugador ${i + 1}`;
    input.id = `player-${i + 1}-name-input`;
    otherPlayerNamesInputsDiv.appendChild(input);
  }

  if (numPlayers === 1) {
    startGame();
    return;
  }

  showScreen("player-names-input-screen");
}

/**
 * Inicia una edición especial (Rock, Eurovisión, Canciones del Verano...).
 * @param {string} edition - Identificador de EDICIONES_ESPECIALES (songs-loader.js).
 */
export async function startSpecialGame(edition) {
  const label = getDecadeLabel(edition);
  if (!hasPremiumAccess()) {
    showPremiumModal(`«${label}» es contenido premium. Desbloquéalo todo con un único pago.`);
    return;
  }
  if (!globalThis.currentUser || !globalThis.currentUser.playerName) {
    showAppAlert("Debes iniciar sesión y establecer tu nombre de jugador para continuar.");
    showScreen("login-screen");
    return;
  }

  globalThis.isOnlineMode = false;
  globalThis.isElderlyMode = false;
  globalThis.isSummerSongsMode = true; // marca todas las ediciones especiales, no solo la de verano
  globalThis.gameState = { selectedDecade: edition, category: "consolidated" };

  await globalThis.loadSongsForDecadeAndCategory(edition, "consolidated");
  const songs = globalThis.configuracionCanciones[edition]?.consolidated;
  if (!songs || songs.length < 10) {
    logger.error(`No se pudo cargar la edición especial ${edition}`);
    showAppAlert(`No se han podido cargar las canciones de «${label}». Comprueba tu conexión e inténtalo de nuevo.`);
    globalThis.isSummerSongsMode = false;
    globalThis.gameState = { selectedDecade: "especiales" };
    return;
  }

  showScreen("player-selection-screen");
}

export function startSummerSongsGame() {
  return startSpecialGame("verano");
}

/**
 * Inicia una nueva partida, configurando jugadores y preguntas.
 */
export function startGame() {
  if (!globalThis.currentUser || !globalThis.currentUser.playerName) {
    showAppAlert("Error: No se ha encontrado el nombre del jugador principal. Por favor, inicia sesión de nuevo.");
    globalThis.logout?.();
    return;
  }
  if (!globalThis.gameState.selectedDecade || !globalThis.gameState.category) {
    showAppAlert("Error: No se ha seleccionado una década o categoría. Vuelve a empezar.");
    showScreen("decade-selection-screen");
    return;
  }

  globalThis.gameState.totalQuestionsPerPlayer = 10;
  globalThis.gameState.players = [];
  globalThis.gameState.players.push({
    id: 1,
    name: globalThis.currentUser.playerName,
    score: 0,
    questionsAnswered: 0,
    questions: [],
    email: globalThis.currentUser.email,
  });

  for (let i = 1; i < globalThis.gameState.playerCount; i++) {
    const input = document.getElementById(`player-${i + 1}-name-input`);
    const name = input.value.trim() || `Jugador ${i + 1}`;
    globalThis.gameState.players.push({
      id: i + 1,
      name: name,
      score: 0,
      questionsAnswered: 0,
      questions: [],
    });
  }

  const allSongsToChooseFrom =
    globalThis.gameState.selectedDecade === "Todas"
      ? globalThis.configuracionCanciones?.["Todas"]?.[globalThis.gameState.category]
      : globalThis.configuracionCanciones?.[globalThis.gameState.selectedDecade]?.[globalThis.gameState.category];

  if (!Array.isArray(allSongsToChooseFrom) || allSongsToChooseFrom.length === 0) {
    showAppAlert("Error: No hay canciones disponibles para esta combinación.");
    showScreen("decade-selection-screen");
    return;
  }

  const userEmail = globalThis.currentUser?.email;
  const decade = globalThis.gameState.selectedDecade;
  const category = globalThis.gameState.category;

  let played = userEmail ? getRecentSongs(userEmail, decade, category) : new Set();
  let availableSongs = allSongsToChooseFrom.filter((song) => !played.has(song.file));

  // Cada jugador recibe canciones distintas: tienen que llegar para todos
  const songsNeeded = globalThis.gameState.totalQuestionsPerPlayer * globalThis.gameState.players.length;
  if (availableSongs.length < songsNeeded) {
    if (userEmail) resetSongHistory(userEmail, decade, category);
    availableSongs = [...allSongsToChooseFrom];
  }

  availableSongs.sort(() => 0.5 - Math.random());

  for (const player of globalThis.gameState.players) {
    player.questions = availableSongs.slice(0, globalThis.gameState.totalQuestionsPerPlayer);
    availableSongs = availableSongs.slice(globalThis.gameState.totalQuestionsPerPlayer);
  }

  globalThis.gameState.currentPlayerIndex = 0;
  setupQuestion(nextPlayerOrEndGame);
  showHeadphonesTip();
  showScreen("game-screen");
}

/**
 * Avanza al siguiente jugador o finaliza la partida si todos han jugado.
 */
export function nextPlayerOrEndGame() {
  const currentPlayer = globalThis.gameState.players[globalThis.gameState.currentPlayerIndex];

  if (globalThis.gameState.players.length === 1) {
    if (currentPlayer.questionsAnswered >= globalThis.gameState.totalQuestionsPerPlayer) {
      endGame();
    } else {
      setupQuestion(nextPlayerOrEndGame);
    }
    return;
  }

  if (currentPlayer.questionsAnswered >= globalThis.gameState.totalQuestionsPerPlayer) {
    globalThis.gameState.currentPlayerIndex++;

    if (globalThis.gameState.currentPlayerIndex < globalThis.gameState.players.length) {
      document.getElementById("current-player-score-summary").textContent =
        `${currentPlayer.name} ha terminado su turno con ${currentPlayer.score} puntos.`;
      document.getElementById("next-player-prompt").textContent =
        `Siguiente jugador: ${globalThis.gameState.players[globalThis.gameState.currentPlayerIndex].name}, ¿preparado para comenzar?`;
      showScreen("player-transition-screen");
    } else {
      endGame();
    }
  } else {
    setupQuestion(nextPlayerOrEndGame);
  }
}

/**
 * Continúa el turno del siguiente jugador después de una pantalla de transición.
 */
export function continueToNextPlayerTurn() {
  setupQuestion(nextPlayerOrEndGame);
  showScreen("game-screen");
}

/**
 * Finaliza la partida, calcula el ganador y guarda los resultados.
 */
export function endGame() {
  if (globalThis.isOnlineMode) {
    globalThis.submitOnlineScore?.(); // Si es online, envía la puntuación al servidor
    return;
  }

  const sortedPlayers = [...globalThis.gameState.players].sort((a, b) => b.score - a.score);

  if (globalThis.gameState.players.length === 1) {
    const player = globalThis.gameState.players[0];
    if (
      globalThis.currentUser &&
      globalThis.currentUser.email &&
      !globalThis.isElderlyMode &&
      !globalThis.isSummerSongsMode
    ) {
      saveUserScores(
        globalThis.currentUser.email,
        globalThis.gameState.selectedDecade,
        globalThis.gameState.category,
        player.score,
      );
    }
  } else {
    const isTie = sortedPlayers[0].score === sortedPlayers[1].score;
    const winnerName = isTie ? "Empate" : sortedPlayers[0].name;

    if (
      globalThis.currentUser &&
      globalThis.currentUser.email &&
      !globalThis.isElderlyMode &&
      !globalThis.isSummerSongsMode
    ) {
      const loggedInPlayer = globalThis.gameState.players.find((p) => p.email === globalThis.currentUser.email);
      if (loggedInPlayer) {
        saveUserScores(
          globalThis.currentUser.email,
          globalThis.gameState.selectedDecade,
          globalThis.gameState.category,
          loggedInPlayer.score,
        );
      } else {
        logger.warn("Usuario logueado no encontrado en la lista de jugadores de la partida");
      }
    }

    if (
      !globalThis.isElderlyMode &&
      !globalThis.isSummerSongsMode &&
      globalThis.gameState.players.length > 1 &&
      !globalThis.isOnlineMode
    ) {
      saveGameResult(
        globalThis.gameState.players,
        winnerName,
        globalThis.gameState.selectedDecade,
        globalThis.gameState.category,
      );
    }
  }

  renderResults(sortedPlayers, globalThis.gameState.totalQuestionsPerPlayer * 3);

  // Recopilar todas las canciones jugadas en esta partida
  let allPlayedSongsInThisGame = [];
  globalThis.gameState.players.forEach((player) => {
    allPlayedSongsInThisGame = allPlayedSongsInThisGame.concat(player.questions);
  });

  // Actualizar el historial de canciones recientes
  if (globalThis.currentUser && globalThis.currentUser.email) {
    updateRecentSongsHistory(
      globalThis.currentUser.email,
      globalThis.gameState.selectedDecade,
      globalThis.gameState.category,
      allPlayedSongsInThisGame,
    );
  }

  // Capturar década y categoría ahora, antes de que nada pueda modificarlas
  const replayDecade = globalThis.gameState.selectedDecade;
  const replayCategory = globalThis.gameState.category;

  // Configurar botón "Jugar Otra Vez"
  document.getElementById("play-again-btn").textContent = "Jugar Otra Vez";
  document.getElementById("play-again-btn").onclick = () => {
    if (globalThis.isElderlyMode) {
      document.getElementById("elderly-player-1-name").value = "";
      document.getElementById("elderly-other-player-names-inputs").innerHTML = "";
      globalThis.elderlyPlayerCount = 1;
      showScreen("elderly-mode-intro-screen");
    } else if (globalThis.isSummerSongsMode) {
      startSpecialGame(replayDecade);
    } else if (globalThis.isOnlineMode) {
      globalThis.isOnlineMode = false;
      globalThis.currentOnlineGameCode = null;
      globalThis.currentOnlineSongs = [];
      globalThis.currentOnlineEmail = null;
      globalThis.currentOnlinePlayerName = null;
      localStorage.removeItem("currentOnlineGameData");
      showScreen("online-mode-screen");
    } else {
      // Restaurar la combinación exacta jugada, por si algo la modificó entre medias
      globalThis.gameState.selectedDecade = replayDecade;
      globalThis.gameState.category = replayCategory;
      globalThis.gameState.players.forEach((player) => {
        player.score = 0;
        player.questionsAnswered = 0;
        player.questions = [];
      });
      showScreen("player-selection-screen");
    }
  };

  // Configurar botón de compartir
  const shareBtn = document.getElementById("share-result-btn");
  if (shareBtn) {
    shareBtn.onclick = shareGameResultHandler;
    shareBtn.style.display = "inline-block";
  }

  setOnlineMenuButtonVisibility(false);
  setEndGameNavigationButtons();
  showScreen("end-game-screen");
}
