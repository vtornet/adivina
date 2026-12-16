import { logger } from "./logger.js";
import { setDiscState } from "./stage.js";
import { markSongPlayed, pickSongs } from "./songs-history.js";

const SNIPPET_SECONDS = { 3: 4, 2: 6, 1: 10 };

/** Segundos que suenan en el intento actual. */
export function snippetSeconds() {
  return SNIPPET_SECONDS[globalThis.gameState.attempts];
}

/**
 * Reproduce un fragmento de audio de la canción actual.
 * La duración depende del número de intentos restantes.
 */
export function stopAudio() {
  clearTimeout(globalThis.audioPlaybackTimeout);
  if (globalThis.activeTimeUpdateListener) {
    globalThis.audioPlayer?.removeEventListener("timeupdate", globalThis.activeTimeUpdateListener);
    globalThis.activeTimeUpdateListener = null;
  }
  if (globalThis.audioPlayer) {
    globalThis.audioPlayer.pause();
    globalThis.audioPlayer.currentTime = 0;
  }
  // Si se corta a medias (al cambiar de app, por ejemplo), se puede volver a escuchar
  if (document.body.classList.contains("music-on")) {
    globalThis.gameState.hasPlayed = false;
    setDiscState("ready", snippetSeconds());
  }
}

export function playAudioSnippet() {
  if (globalThis.gameState.hasPlayed) return;

  const durationSecs = snippetSeconds();
  const currentPlayer = globalThis.gameState.players[globalThis.gameState.currentPlayerIndex];
  const currentQuestion = currentPlayer.questions[currentPlayer.questionsAnswered];

  let fileName = typeof currentQuestion.file === "string" ? currentQuestion.file.trim() : "";
  if (!fileName) return;

  // Detectamos si la ruta viene con Mayúscula (Actual) y la forzamos a minúscula (actual)
  // para coincidir con el nombre físico de la carpeta en el servidor Linux.
  if (fileName.startsWith("Actual/")) {
    fileName = fileName.replace("Actual/", "actual/");
  }

  globalThis.gameState.hasPlayed = true;

  let audioSrc = fileName.startsWith("/") ? fileName : `/audio/${fileName}`;

  // Usamos tu lógica original de comprobación para no alterar el comportamiento
  if (!globalThis.audioPlayer.src.endsWith(audioSrc)) {
    globalThis.audioPlayer.src = audioSrc;
  }

  if (globalThis.activeTimeUpdateListener)
    globalThis.audioPlayer.removeEventListener("timeupdate", globalThis.activeTimeUpdateListener);
  globalThis.audioPlayer.currentTime = 0;

  setDiscState("playing", durationSecs);

  const stopAudioListener = () => {
    // Los clips duran 10 s justos: en el último intento puede acabarse el archivo antes de llegar
    if (globalThis.audioPlayer.currentTime >= durationSecs || globalThis.audioPlayer.ended) {
      globalThis.audioPlayer.pause();
      globalThis.audioPlayer.currentTime = 0;
      setDiscState("played");
      globalThis.audioPlayer.removeEventListener("timeupdate", stopAudioListener);
      globalThis.activeTimeUpdateListener = null;
    }
  };

  globalThis.activeTimeUpdateListener = stopAudioListener;
  globalThis.audioPlayer.addEventListener("timeupdate", stopAudioListener);

  const { selectedDecade, category } = globalThis.gameState;
  const playing = globalThis.audioPlayer.play();
  playing.then(() => markSongPlayed(selectedDecade, category, currentQuestion), () => {});
  playing.catch((e) => {
    if (e.name === "AbortError") return;

    logger.warn("Audio no disponible, saltando canción:", audioSrc);
    setDiscState("ready", durationSecs);
    globalThis.gameState.hasPlayed = false;

    const gs = globalThis.gameState;
    const currentPlayer = gs.players[gs.currentPlayerIndex];
    const brokenFile = currentPlayer.questions[currentPlayer.questionsAnswered]?.file;

    // Sin audio en el servidor: se da por jugada para que no bloquee la vuelta (sin conexión, no)
    if (navigator.onLine) markSongPlayed(gs.selectedDecade, gs.category, currentQuestion);

    const pool = globalThis.configuracionCanciones?.[gs.selectedDecade]?.[gs.category];
    if (pool && brokenFile) {
      const brokenIdx = pool.findIndex((s) => s.file === brokenFile);
      if (brokenIdx !== -1) pool.splice(brokenIdx, 1);

      const inThisGame = gs.players.flatMap((p) => p.questions);
      const [replacement] = pickSongs(gs.selectedDecade, gs.category, pool, 1, inThisGame);
      if (replacement) {
        currentPlayer.questions[currentPlayer.questionsAnswered] = replacement;
        globalThis.setupQuestion?.(gs.nextCallback);
        return;
      }
    }

    currentPlayer.questionsAnswered++;
    globalThis.setupQuestion?.(gs.nextCallback);
  });
}
