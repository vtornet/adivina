// Trae a la web las canciones que solo estaban en el juego de los directos de TikTok.
//
//   node scripts/importar-directos.mjs ["D:\adivina-live"]
//
// - Lee canciones-extra.json y sus clips, y los convierte a 128 kbps (como el resto de la web).
// - Genera data/songs-directos/<década>/<categoría>.js. Esa carpeta va aparte de data/songs a propósito:
//   importar.js (del directo) solo lee data/songs, así que allí no se duplican las canciones.
// - Se puede repetir siempre que haya canciones nuevas: los clips ya convertidos no se vuelven a convertir.
// - No modifica nada en la carpeta del directo.
//
// Necesita ffmpeg en el PATH.

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const ejecutar = promisify(execFile);
const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIRECTO = path.resolve(process.argv[2] || "D:\\adivina-live");
const AUDIO = path.join(WEB, "public", "audio");
const DATOS = path.join(WEB, "data", "songs");
const SALIDA = path.join(WEB, "data", "songs-directos");

const DECADAS = { "Años 80": "80s", "Años 90": "90s", "Años 2000": "00s", "Años 2010": "10s", Actual: "actual" };
const CATEGORIAS = { "Canciones en Español": "espanol", "Canciones en Inglés": "ingles" };
// Listas sin década: cada una es una edición especial. Los identificadores deben coincidir con songs-loader.js.
const ESPECIALES = {
  "Grandes Éxitos": "exitos",
  "Números Uno en Español": "numerosuno",
  Rock: "rock",
  Eurovisión: "eurovision",
  "Operación Triunfo": "ot",
  Disney: "disney",
  Navidad: "navidad",
};

const leerJson = (archivo) => JSON.parse(fs.readFileSync(archivo, "utf8").replace(/^\uFEFF/, ""));
const norm = (s) =>
  String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/['’´`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const palabrasArtista = (s) =>
  new Set(
    norm(s)
      .split(" ")
      .filter((p) => p.length > 2 && !["the", "los", "las", "feat", "and", "con"].includes(p)),
  );
// Misma canción: mismo título (sin espacios ni tildes) y algún nombre del artista en común.
function mismaCancion(a, b) {
  if (norm(a.titulo).replace(/ /g, "") !== norm(b.titulo).replace(/ /g, "")) return false;
  const deB = palabrasArtista(b.artista);
  return [...palabrasArtista(a.artista)].some((p) => deB.has(p));
}
const separar = (display) => {
  const [artista, ...resto] = String(display || "").split(" - ");
  return { artista, titulo: resto.join(" - ") };
};

function cancionesWeb(decada, categoria) {
  const archivo = path.join(DATOS, decada, `${categoria}.js`);
  const contexto = { allSongsByDecadeAndCategory: { [decada]: {} } };
  contexto.window = contexto;
  vm.runInNewContext(fs.readFileSync(archivo, "utf8"), contexto);
  return contexto.allSongsByDecadeAndCategory[decada][categoria] || [];
}

// --- Entrada ---
const extra = leerJson(path.join(DIRECTO, "canciones-extra.json"));
const config = leerJson(path.join(DIRECTO, "config.json"));
const bloqueadasRuta = path.join(DIRECTO, "canciones-bloqueadas.json");
const bloqueadas = new Set(fs.existsSync(bloqueadasRuta) ? leerJson(bloqueadasRuta).map((c) => c.archivo) : []);
// El directo corrige algunos títulos de la web: se usan también para detectar repetidas.
const corregidas = new Map(leerJson(path.join(DIRECTO, "canciones.json")).map((c) => [c.archivo.toLowerCase(), c]));
const carpetasClips = [
  config.carpetaNuevas || "Script/clips_10_segundos/volumen_igualado",
  config.carpetaBiblioteca || "Script/Copia Provisional/volumen_igualado",
].map((c) => path.resolve(DIRECTO, c));

// --- Clasificar y quitar repetidas ---
const listas = new Map(); // "80s/espanol" -> canciones
const yaEnWeb = new Map();
const avisos = [];
let repetidas = 0;

for (const c of extra) {
  if (bloqueadas.has(c.archivo)) continue;
  const especial = ESPECIALES[c.decada];
  const decada = especial || DECADAS[c.decada];
  const categoria = especial ? "consolidated" : CATEGORIAS[c.categoria];
  if (!decada || !categoria) {
    avisos.push(`Lista desconocida (${c.decada} / ${c.categoria}): ${c.artista} - ${c.titulo}`);
    continue;
  }
  const clave = `${decada}/${categoria}`;
  if (!listas.has(clave)) {
    listas.set(clave, []);
    yaEnWeb.set(
      clave,
      especial
        ? []
        : cancionesWeb(decada, categoria).flatMap((s) => {
            const corregida = corregidas.get(s.file.toLowerCase());
            return [{ ...separar(s.display), file: s.file.toLowerCase() }, ...(corregida ? [corregida] : [])];
          }),
    );
  }
  const lista = listas.get(clave);
  // En Disney se adivina la película: la misma puede salir varias veces con canciones distintas.
  const igual = (o) =>
    o.file === c.archivo.toLowerCase() || o.archivo === c.archivo || (!c.cancion && mismaCancion(o, c));
  if (yaEnWeb.get(clave).some(igual) || lista.some(igual)) {
    repetidas++;
    continue;
  }
  lista.push(c);
}

// --- Audio ---
// Nombres solo con letras sin tilde: en el servidor (Linux) así no hay problemas de mayúsculas ni de ñ.
const destinos = new Map(); // archivo original -> ruta en la web
const usados = new Set();
const pendientes = [];
for (const c of [...listas.values()].flat()) {
  if (destinos.has(c.archivo)) continue;
  if (!c.archivo.startsWith("nuevas/")) {
    if (fs.existsSync(path.join(AUDIO, c.archivo))) destinos.set(c.archivo, c.archivo);
    continue;
  }
  const nombre = c.archivo.slice("nuevas/".length);
  const origen = carpetasClips.map((d) => path.join(d, nombre)).find((f) => fs.existsSync(f));
  if (!origen) continue;
  const base = norm(nombre.replace(/\.[^.]+$/, "").replace(/[()]/g, " ")).replace(/ /g, "-");
  let slug = base;
  for (let i = 2; usados.has(slug); i++) slug = `${base}-${i}`;
  usados.add(slug);
  const ruta = `directos/${slug}.mp3`;
  destinos.set(c.archivo, ruta);
  if (!fs.existsSync(path.join(AUDIO, ruta))) pendientes.push({ origen, destino: path.join(AUDIO, ruta) });
}

fs.mkdirSync(path.join(AUDIO, "directos"), { recursive: true });
console.log(`Clips por convertir: ${pendientes.length}`);
let hechos = 0;
await Promise.all(
  Array.from({ length: 6 }, async () => {
    for (let p = pendientes.pop(); p; p = pendientes.pop()) {
      // Se escribe con otro nombre y se renombra al acabar: si se corta, no queda un mp3 a medias.
      const temporal = p.destino.replace(/\.mp3$/, ".tmp");
      await ejecutar("ffmpeg", [
        ...["-v", "error", "-y", "-i", p.origen, "-map", "0:a:0", "-map_metadata", "-1"],
        ...["-codec:a", "libmp3lame", "-b:a", "128k", "-f", "mp3", temporal],
      ]);
      fs.renameSync(temporal, p.destino);
      if (++hechos % 250 === 0) console.log(`  ${hechos} convertidos`);
    }
  }),
);

// --- Datos ---
let total = 0;
for (const [clave, canciones] of listas) {
  const [decada, categoria] = clave.split("/");
  const salida = [];
  for (const c of canciones) {
    const file = destinos.get(c.archivo);
    if (!file) {
      avisos.push(`Sin audio: ${c.artista} - ${c.titulo}`);
      continue;
    }
    const busqueda = c.cancion ? `${c.titulo} ${c.cancion}` : `${c.artista} ${c.titulo}`;
    const cancion = {
      file,
      display: c.cancion ? `${c.titulo} - ${c.cancion}` : `${c.artista} - ${c.titulo}`,
      listenUrl: `https://open.spotify.com/search/${encodeURIComponent(busqueda)}`,
      platform: "spotify",
    };
    const anio = c.anio || (c.cancion ? c.artista : "");
    if (anio) cancion.year = String(anio);
    salida.push(cancion);
  }
  fs.mkdirSync(path.join(SALIDA, decada), { recursive: true });
  fs.writeFileSync(
    path.join(SALIDA, decada, `${categoria}.js`),
    "// Generado por scripts/importar-directos.mjs. No editar a mano.\n" +
      `globalThis.registrarCancionesDirectos("${decada}", "${categoria}", ${JSON.stringify(salida, null, 2)});\n`,
  );
  console.log(`  ${clave.padEnd(26)} ${salida.length}`);
  total += salida.length;
}
console.log(`\n${total} canciones añadidas · ${repetidas} que ya estaban en la web`);
for (const a of avisos) console.log("Aviso:", a);
