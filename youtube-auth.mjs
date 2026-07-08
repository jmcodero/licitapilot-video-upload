// Genera el refresh token de YouTube UNA sola vez (ejecución manual local).
//
// Lee las credenciales del JSON descargado de Google Cloud (tipo "Desktop").
// Usa el flujo loopback (redirección a localhost, capturada automáticamente);
// el antiguo flujo OOB de pegar código fue deprecado por Google en 2022.
//
// Uso:
//   node scripts/youtube-auth.mjs [ruta-al-client_secret.json]
//   (si no se indica ruta, busca video/client_secret_*.json)
//
// Autoriza en el navegador que se abre con la cuenta del canal LicitaPilot.
// El refresh token se imprime y se guarda en video/.youtube-token.txt (ignorado
// por git). Cópialo al secret YOUTUBE_REFRESH_TOKEN del repo y a .env.prod.
import { google } from "googleapis";
import { createServer } from "node:http";
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { execFile } from "node:child_process";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// 1) Localizar el JSON de credenciales.
let jsonPath = process.argv[2];
if (!jsonPath) {
  const match = readdirSync(root).find((f) => f.startsWith("client_secret_") && f.endsWith(".json"));
  if (match) jsonPath = join(root, match);
}
if (!jsonPath || !existsSync(jsonPath)) {
  console.error("✗ No encuentro el JSON de credenciales. Pásalo como argumento:\n  node scripts/youtube-auth.mjs ruta/al/client_secret.json");
  process.exit(1);
}

const creds = JSON.parse(readFileSync(jsonPath, "utf8"));
const cfg = creds.installed || creds.web;
if (!cfg) {
  console.error("✗ El JSON no parece una credencial OAuth (falta 'installed'/'web').");
  process.exit(1);
}
const { client_id, client_secret } = cfg;

// 2) Servidor loopback en un puerto efímero. Para apps Desktop, Google acepta
//    cualquier puerto de localhost aunque el redirect registrado sea http://localhost.
const server = createServer();
server.listen(0, "127.0.0.1", () => {
  const port = server.address().port;
  const redirectUri = `http://localhost:${port}`;
  const oauth2 = new google.auth.OAuth2(client_id, client_secret, redirectUri);

  const url = oauth2.generateAuthUrl({
    access_type: "offline", // imprescindible para recibir refresh_token
    prompt: "consent",
    scope: [
      "https://www.googleapis.com/auth/youtube.upload",
      "https://www.googleapis.com/auth/youtube",
    ],
  });

  console.log("\nAbriendo el navegador para autorizar…");
  console.log("Si no se abre solo, entra manualmente en:\n");
  console.log(url + "\n");
  console.log("(si sale 'app no verificada' → Configuración avanzada → Ir a la app)\n");
  execFile("open", [url], () => {}); // macOS

  server.on("request", async (req, res) => {
    try {
      const u = new URL(req.url, redirectUri);
      const code = u.searchParams.get("code");
      const err = u.searchParams.get("error");
      if (err) throw new Error(err);
      if (!code) {
        res.writeHead(400).end("Sin código.");
        return;
      }
      const { tokens } = await oauth2.getToken(code);
      if (!tokens.refresh_token) {
        throw new Error(
          "No llegó refresh_token. Revoca el acceso en https://myaccount.google.com/permissions y repite."
        );
      }
      writeFileSync(join(root, ".youtube-token.txt"), tokens.refresh_token, "utf8");
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(
        "<h2>✅ Autorización correcta</h2><p>Ya puedes cerrar esta pestaña y volver a la terminal.</p>"
      );
      console.log("✓ ¡Listo! Refresh token guardado en video/.youtube-token.txt\n");
      console.log("YOUTUBE_REFRESH_TOKEN:\n");
      console.log(tokens.refresh_token + "\n");
      server.close();
      process.exit(0);
    } catch (e) {
      res.writeHead(500).end("Error: " + e.message);
      console.error("\n✗ " + e.message);
      server.close();
      process.exit(1);
    }
  });
});
