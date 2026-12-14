import { unzipSync, strFromU8 } from "npm:fflate@0.8.2";

const PROJECT_HOST = "nacdzczanvltakytnuhq.supabase.co";
const PREFIX = "/storage/v1/object/sign/vault-files/";
const TEXT_EXT = /\.(txt|md|json|js|ts|tsx|jsx|html|css|xml|yaml|yml|toml|kt|java|py|sql|sh|gradle|properties|env|gitignore|kt)$/i;
const MAX_ZIP_BYTES = 12 * 1024 * 1024;
const MAX_TEXT_BYTES = 180 * 1024;
const MAX_FILES = 40;

function reply(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Access-Control-Allow-Origin": "https://muhammadirfan974435-wq.github.io",
      "Access-Control-Allow-Headers": "content-type",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Vary": "Origin"
    }
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: {
    "Access-Control-Allow-Origin": "https://muhammadirfan974435-wq.github.io",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "content-type"
  }});
  if (req.method !== "GET") return reply({ error: "Method not allowed." }, 405);

  const raw = new URL(req.url).searchParams.get("url");
  if (!raw || raw.length > 12000) return reply({ error: "Missing or oversized signed URL." }, 400);

  let signed: URL;
  try { signed = new URL(raw); } catch { return reply({ error: "Invalid signed URL." }, 400); }
  if (signed.protocol !== "https:" || signed.hostname !== PROJECT_HOST ||
      !signed.pathname.startsWith(PREFIX) || signed.username || signed.password || signed.port) {
    return reply({ error: "Only signed links from this private Vault bucket are accepted." }, 403);
  }

  try {
    const upstream = await fetch(signed.toString(), { redirect: "error" });
    if (!upstream.ok) return reply({ error: "Vault download failed.", status: upstream.status }, upstream.status);
    const declared = Number(upstream.headers.get("content-length") || 0);
    if (declared > MAX_ZIP_BYTES) return reply({ error: "ZIP exceeds the 12 MB inspection limit." }, 413);
    const bytes = new Uint8Array(await upstream.arrayBuffer());
    if (bytes.byteLength > MAX_ZIP_BYTES) return reply({ error: "ZIP exceeds the 12 MB inspection limit." }, 413);

    let entries: Record<string, Uint8Array>;
    try { entries = unzipSync(bytes); } catch { return reply({ error: "The selected file is not a readable ZIP archive." }, 415); }

    const files = [];
    let omitted = 0;
    for (const [name, content] of Object.entries(entries)) {
      if (name.endsWith("/") || name.startsWith("__MACOSX/")) continue;
      if (files.length >= MAX_FILES) { omitted++; continue; }
      const item: Record<string, unknown> = { name, size: content.byteLength };
      if (TEXT_EXT.test(name) && content.byteLength <= MAX_TEXT_BYTES) {
        const text = strFromU8(content);
        item.text = text.includes("\u0000") ? undefined : text;
      } else {
        item.note = TEXT_EXT.test(name) ? "Text file exceeds per-file preview limit." : "Binary file; content not expanded.";
      }
      files.push(item);
    }
    return reply({
      ok: true,
      archiveBytes: bytes.byteLength,
      fileCount: Object.keys(entries).length,
      returnedFiles: files.length,
      omittedFiles: omitted,
      note: "Only text-based files are previewed. Binary assets are listed but not decoded.",
      files
    });
  } catch (error) {
    console.error("vault-inspect error", error);
    return reply({ error: "ZIP inspection failed. The signed link may have expired." }, 502);
  }
});