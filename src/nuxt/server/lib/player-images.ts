import { postgresPool } from "./postgres";

// Bilden får bara hämtas från Court22:s publika blob-lagring (förhindrar SSRF
// om någon matar in en godtycklig URL som profilbild).
const ALLOWED_IMAGE_HOSTS = new Set([
  "court22storageprod.blob.core.windows.net",
]);
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 15_000;

function sniffImageContentType(bytes: Buffer): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return "image/png";
  }
  if (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

/**
 * Hämtar en spelarprofilbild från en tillåten URL och sparar bildbyten i
 * player_images. Returnerar true om bilden sparades.
 */
export async function savePlayerImageFromUrl(
  playerId: string,
  imageUrl: string,
): Promise<boolean> {
  let parsed: URL;
  try {
    parsed = new URL(imageUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:" || !ALLOWED_IMAGE_HOSTS.has(parsed.hostname)) {
    console.warn(`[player-images] ignorerar bild från otillåten värd: ${parsed.hostname}`);
    return false;
  }

  try {
    const res = await fetch(parsed, {
      headers: { "User-Agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) {
      console.warn(`[player-images] bildhämtning HTTP ${res.status} för ${parsed.hostname}`);
      return false;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0 || buf.length > MAX_IMAGE_BYTES) {
      console.warn(`[player-images] oväntad bildstorlek: ${buf.length} bytes`);
      return false;
    }
    const headerType = (res.headers.get("content-type") ?? "").split(";")[0]?.trim();
    const contentType = sniffImageContentType(buf) ?? (headerType?.startsWith("image/") ? headerType : null);
    if (!contentType) {
      console.warn(`[player-images] kunde inte tolka bildtypen (${headerType})`);
      return false;
    }

    await postgresPool.query(
      `INSERT INTO player_images (player_id, content_type, data, updated_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (player_id) DO UPDATE
       SET content_type = EXCLUDED.content_type,
           data = EXCLUDED.data,
           updated_at = NOW()`,
      [playerId, contentType, buf],
    );
    return true;
  } catch (err) {
    console.error("[player-images] kunde inte hämta/spara bild:", err);
    return false;
  }
}

export async function deletePlayerImage(playerId: string): Promise<void> {
  await postgresPool.query("DELETE FROM player_images WHERE player_id = $1", [
    playerId,
  ]);
}
