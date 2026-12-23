import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.109.0";
import { createSoloVideoHandler } from "./handler.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const clientFor = (token: string) => createClient(supabaseUrl, supabaseAnonKey, {
  global: { headers: { Authorization: `Bearer ${token}` } },
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});

Deno.serve(createSoloVideoHandler({
  geminiApiKey: Deno.env.get("GEMINI_API_KEY") ?? "",
  fetch,
  crypto,
  logProviderFailure(entry) {
    console.warn("[verify-solo-video] provider_http_failure", JSON.stringify(entry));
  },
  async authenticate(token) {
    const { data, error } = await clientFor(token).auth.getUser(token);
    if (error || !data.user) return null;
    return { id: data.user.id };
  },
  async ownsDog(userId, dogId, token) {
    // Caller-scoped RLS plus explicit ownership; no service-role bypass.
    const { data, error } = await clientFor(token).from("dogs").select("id")
      .eq("id", dogId).eq("owner_id", userId).maybeSingle();
    if (error) throw new Error("Dog ownership lookup failed.");
    return Boolean(data);
  },
  async settleEntry({ userId, dogId, gameId, videoSha256, passed }) {
    // The only service-role call here: players cannot settle an entry themselves.
    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await admin.rpc("settle_solo_entry", {
      p_owner_id: userId, p_dog_id: dogId, p_game: gameId, p_video_sha256: videoSha256, p_passed: passed,
    });
    if (error) throw new Error("Entry settlement failed.");
    return { silver: Number(data?.silver ?? 0), gold: Number(data?.gold ?? 0) };
  },
}));
