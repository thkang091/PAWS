import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.109.0";
import { createDuelLiveGateway } from "./handler.ts";
import { createDuelLiveStore } from "../_shared/duel-live-store.ts";
import type { DuelGeminiSocket } from "../_shared/duel-live-gemini.ts";

// Supabase injects this global; plain Deno's checker does not declare it.
declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const clientOptions = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const authClient = createClient(supabaseUrl, anonKey, clientOptions);
const service = createClient(supabaseUrl, serviceKey, clientOptions);
const evidence = service.storage.from("duel-live-evidence");

// Deploy with verify_jwt=false: browsers cannot attach an Authorization header to a WebSocket.
// Every HTTP operation and socket auth message is manually verified before any privileged work.
Deno.serve(createDuelLiveGateway({
  apiKey: Deno.env.get("GEMINI_API_KEY") ?? "",
  allowDev: Deno.env.get("DUEL_LIVE_ALLOW_DEV") === "true",
  crypto,
  store: createDuelLiveStore(service),
  async authenticate(token) {
    const { data, error } = await authClient.auth.getUser(token);
    return !error && data.user ? { id: data.user.id } : null;
  },
  createProviderSocket: url => new WebSocket(url) as unknown as DuelGeminiSocket,
  upgrade(request) {
    const { socket, response } = Deno.upgradeWebSocket(request);
    return { socket: socket as unknown as DuelGeminiSocket, response };
  },
  keepAlive: promise => EdgeRuntime.waitUntil(promise),
  media: {
    async upload(path, image) {
      const { error } = await evidence.upload(path, image, { contentType: "image/jpeg", upsert: false });
      if (error) throw new Error("DUEL_LIVE_MEDIA_UNAVAILABLE");
    },
    async remove(path) { const { error } = await evidence.remove([path]); if (error) throw new Error("DUEL_LIVE_MEDIA_UNAVAILABLE"); },
    async sign(path, expiresSeconds) {
      const { data, error } = await evidence.createSignedUrl(path, expiresSeconds);
      if (error || !data?.signedUrl) throw new Error("DUEL_LIVE_MEDIA_UNAVAILABLE");
      return data.signedUrl;
    },
  },
}));
