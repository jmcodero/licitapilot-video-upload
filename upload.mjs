// Sube el Short renderizado a YouTube mediante la API (videos.insert).
//
// Env:
//   YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, YOUTUBE_REFRESH_TOKEN  (OAuth)
//   YOUTUBE_PRIVACY   private | unlisted | public   (por defecto: private)
//
// Mientras la auditoría de YouTube API no esté aprobada, la API fuerza los
// vídeos a PRIVADO aunque pidas public → dejamos private y, tras la aprobación,
// se cambia YOUTUBE_PRIVACY=public. Ver Marketing/youtube-api-audit.md.
import { google } from "googleapis";
import { createReadStream, existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const { YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, YOUTUBE_REFRESH_TOKEN } = process.env;
const PRIVACY = process.env.YOUTUBE_PRIVACY || "private";

if (!YOUTUBE_CLIENT_ID || !YOUTUBE_CLIENT_SECRET || !YOUTUBE_REFRESH_TOKEN) {
  console.error("✗ Faltan credenciales de YouTube (CLIENT_ID / CLIENT_SECRET / REFRESH_TOKEN).");
  process.exit(1);
}

// Datos y fichero de vídeo.
const dataPath = existsSync(join(root, "src/data.json"))
  ? join(root, "src/data.json")
  : join(root, "src/data.sample.json");
const data = JSON.parse(readFileSync(dataPath, "utf8"));
const videoFile = join(root, "out", `short-${data.date ?? "sample"}.mp4`);
if (!existsSync(videoFile)) {
  console.error(`✗ No existe el vídeo ${videoFile}. Ejecuta el render primero.`);
  process.exit(1);
}

// Metadatos.
function buildTitle() {
  const base = `Licitaciones públicas destacadas · ${data.dateLabel}`;
  return `${base} #Shorts`.slice(0, 100);
}

function buildDescription() {
  const lines = [data.intro.text, ""];
  for (const t of data.tenders) {
    lines.push(`▸ ${t.title}`);
    const meta = [t.authority, t.budgetText, t.deadlineText ? `hasta ${t.deadlineText}` : null]
      .filter(Boolean)
      .join(" · ");
    if (meta) lines.push(`  ${meta}`);
    if (t.url) lines.push(`  ${t.url}`);
    lines.push("");
  }
  lines.push("Encuentra estas y miles de licitaciones más en https://licitapilot.com");
  lines.push("");
  lines.push("#licitaciones #contratacionpublica #España #concursospublicos #Shorts");
  return lines.join("\n").slice(0, 4900);
}

const oauth2 = new google.auth.OAuth2(YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET);
oauth2.setCredentials({ refresh_token: YOUTUBE_REFRESH_TOKEN });
const youtube = google.youtube({ version: "v3", auth: oauth2 });

console.log(`▶ Subiendo ${videoFile}`);
console.log(`▶ Privacidad: ${PRIVACY}`);

const res = await youtube.videos.insert({
  part: ["snippet", "status"],
  requestBody: {
    snippet: {
      title: buildTitle(),
      description: buildDescription(),
      tags: ["licitaciones", "contratación pública", "concursos públicos", "España"],
      categoryId: "25", // News & Politics
      defaultLanguage: "es",
    },
    status: {
      privacyStatus: PRIVACY,
      selfDeclaredMadeForKids: false,
    },
  },
  media: { body: createReadStream(videoFile) },
});

const id = res.data.id;
console.log(`✓ Subido: https://youtu.be/${id}  (privacidad: ${res.data.status?.privacyStatus})`);

// Miniatura de marca (thumbnails.set) — usa el permiso .../auth/youtube.
const thumbFile = join(root, "out", `thumb-${data.date ?? "sample"}.jpg`);
if (existsSync(thumbFile)) {
  await youtube.thumbnails.set({ videoId: id, media: { body: createReadStream(thumbFile) } });
  console.log(`✓ Miniatura aplicada (${thumbFile})`);
} else {
  console.log("• Sin miniatura (no existe out/thumb-*.jpg); se omite thumbnails.set.");
}
