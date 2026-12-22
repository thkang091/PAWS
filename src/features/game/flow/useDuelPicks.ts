import { useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";

import { getSupabaseClient } from "@/lib/supabase";
import type { DuelGameId } from "../duel/duelFlow";
import { parseDuelPicks, type DuelPicks } from "./duelPicks";

/**
 * Shares which game each player has picked while the room is still waiting. The server only accepts a game once both
 * players are ready, so until then a pick lives in presence: it is a preview for the other phone, and only the host's
 * own pick ever starts a game. Without Realtime the host can still pick; the friend just doesn't see it early.
 */
export function useDuelPicks(roomId: string | null, userId: string | null, mine: DuelGameId | null): DuelPicks {
  const client = getSupabaseClient();
  const [picks, setPicks] = useState<DuelPicks>({});
  const live = useRef<RealtimeChannel | null>(null);
  const current = useRef(mine);
  current.current = mine;

  useEffect(() => {
    setPicks({});
    if (!client || !roomId || !userId) return undefined;
    let listening = true;
    const channel = client.channel(`duel-picks:${roomId}`, { config: { presence: { key: userId } } });
    channel
      .on("presence", { event: "sync" }, () => { if (listening) setPicks(parseDuelPicks(channel.presenceState())); })
      .subscribe(status => {
        if (!listening) return;
        live.current = status === "SUBSCRIBED" ? channel : null;
        if (status === "SUBSCRIBED") void channel.track({ game: current.current }).catch(() => undefined);
      });
    return () => { listening = false; live.current = null; void client.removeChannel(channel); };
  }, [client, roomId, userId]);

  useEffect(() => { void live.current?.track({ game: mine }).catch(() => undefined); }, [mine]);
  return picks;
}
