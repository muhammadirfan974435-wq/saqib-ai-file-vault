import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://muhammadirfan974435-wq.github.io",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Vary": "Origin",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function originalFilename(storedName: string) {
  return storedName.replace(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}-/i, "");
}

function visibleFilename(storedName: string) {
  return storedName.replace(/^[^-]+-/, "");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "GET") return json({ error: "Method not allowed." }, 405);
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) return json({ error: "Sign in required." }, 401);

  try {
    const publishableKeys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}");
    const apiKey = publishableKeys.default ?? Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    if (!apiKey || !supabaseUrl) return json({ error: "Vault configuration is incomplete." }, 500);

    const supabase = createClient(supabaseUrl, apiKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const token = authHeader.slice("Bearer ".length);
    const { data: userData, error: userError } = await supabase.auth.getUser(token);
    if (userError || !userData.user) return json({ error: "Your session is invalid or expired. Please sign in again." }, 401);

    const query = (new URL(req.url).searchParams.get("q") ?? "").trim().toLocaleLowerCase();
    if (query.length < 2 || query.length > 120) return json({ error: "Search must be between 2 and 120 characters." }, 400);

    const userId = userData.user.id;
    const matches: Array<{ name: string; path: string; size: number; createdAt: string | null; signedUrl: string }> = [];
    const pageSize = 100;
    for (let page = 0; page < 10 && matches.length < 10; page++) {
      const { data, error } = await supabase.storage.from("vault-files").list(userId, {
        limit: pageSize, offset: page * pageSize, sortBy: { column: "created_at", order: "desc" },
      });
      if (error) return json({ error: "Vault file listing failed: " + error.message }, 502);
      const objects = (data ?? []).filter((item: any) => item.name && item.id);
      for (const item of objects) {
        const rawName = item.name;
        const originalName = originalFilename(rawName);
        const shownName = visibleFilename(rawName);
        if (![rawName, originalName, shownName].some(name => name.toLocaleLowerCase().includes(query))) continue;

        const path = userId + "/" + rawName;
        const { data: signed, error: signError } = await supabase.storage.from("vault-files").createSignedUrl(path, 300, { download: true });
        if (signError || !signed?.signedUrl) continue;
        matches.push({
          name: originalName,
          path,
          size: Number(item.metadata?.size ?? 0),
          createdAt: item.created_at ?? null,
          signedUrl: signed.signedUrl,
        });
        if (matches.length >= 10) break;
      }
      if (objects.length < pageSize) break;
    }
    return json({ query, count: matches.length, expiresInSeconds: 300, files: matches });
  } catch (error) {
    console.error("vault-search error", error);
    return json({ error: "Vault search could not be completed." }, 500);
  }
});