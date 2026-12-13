import { useEffect, useRef, useState, type MutableRefObject } from "react";
import { Text, TextInput, View } from "react-native";
import { ArrowRightIcon } from "phosphor-react-native";
import { PressScale } from "@/components/ui/PressScale";
import { text } from "@/constants/design";
import { GameButton, ui } from "../flow/GameFlowUI";
import { type DuelTurnAction, type DuelTurnResult, type DuelTurnSnapshot } from "./duelTurn";
import { createDuelDevResult } from "./duelTurnVerdict";
import { duelMatchScore100, duelMatchScoreDetail, duelMatchScoreRule, duelTurnScore100 } from "./duelTurnScore";
import { turnStyles as s } from "./duelTurnStyles";

export type DuelTurnCommand = (action: DuelTurnAction, payload?: Record<string, unknown>, turnId?: string) => Promise<boolean>;
export type PendingDuelDevResult = { turnId: string; userId: string; result: DuelTurnResult; measuredMs?: number; payload: Record<string, unknown> };

export function TurnButton({ label, onPress, disabled = false, secondary = false, arrow = false }: {
  label: string; onPress: () => void; disabled?: boolean; secondary?: boolean; arrow?: boolean;
}) {
  return <PressScale accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled}
    onPress={onPress} style={[secondary ? s.secondary : s.primary, disabled && s.disabled]}>
    <Text style={secondary ? s.secondaryText : s.primaryText}>{label}</Text>
    {arrow && !secondary ? <ArrowRightIcon size={20} color={text.primary} /> : null}
  </PressScale>;
}

export function TurnScores({ snapshot }: { snapshot: DuelTurnSnapshot }) {
  const players = [...snapshot.players].sort((a, b) => Number(b.userId === snapshot.meUserId) - Number(a.userId === snapshot.meUserId));
  return <View style={s.scoreboard} testID="duel-turn-scoreboard">
    {players.map(player => {
      const score = duelMatchScore100(snapshot, player);
      const active = snapshot.phase !== "setup" && snapshot.phase !== "complete" && snapshot.activeUserId === player.userId;
      const status = snapshot.phase === "setup" ? player.ready ? "Ready" : "Getting ready"
        : snapshot.phase === "complete" ? "Finished" : active ? snapshot.phase === "turn_result" ? "Turn finished" : snapshot.phase === "interrupted" ? "Paused" : player.userId === snapshot.meUserId ? "Your turn" : "Their turn" : snapshot.nextUserId === player.userId ? "Up next" : "Watching";
      return <View key={player.userId} style={[s.player, active && s.activePlayer]}>
        <View style={s.playerHeading}><View style={[s.turnDot, !active && s.quietDot]} />
          <Text style={s.playerName} numberOfLines={1}>{player.name}</Text></View>
        <Text style={s.score} accessibilityLabel={score === null ? "Match score unavailable" : `Simulated match score: ${score} out of 100`}>
          {score ?? "—"}<Text style={s.scoreDenominator}> / 100</Text>
        </Text>
        {score !== null ? <Text style={s.scoreDetail}>{duelMatchScoreDetail(snapshot.gameId, player)}</Text> : null}
        <Text style={[s.playerStatus, active && s.activeStatus]} accessibilityLiveRegion="polite">{status}</Text>
      </View>;
    })}
  </View>;
}

export function TurnSequence({ snapshot }: { snapshot: DuelTurnSnapshot }) {
  if (snapshot.gameId !== "one-more") return null;
  return <View style={s.sequence} accessibilityLabel={`Sequence: ${snapshot.config.sequence.join(', ')}`}>
    {snapshot.config.sequence.map((move, index) => <View key={index} style={s.move}>
      <Text style={s.moveNumber}>{index + 1}</Text><Text style={s.moveName}>{move[0].toUpperCase() + move.slice(1)}</Text>
      {index < snapshot.config.sequence.length - 1 ? <Text style={s.moveNumber}>→</Text> : null}
    </View>)}
  </View>;
}

export function TurnSetupForm({ snapshot, busy, command, onSaved }: {
  snapshot: DuelTurnSnapshot; busy: boolean; command: DuelTurnCommand; onSaved: () => void;
}) {
  const [objects, setObjects] = useState(() => Array.from({ length: 3 }, (_, index) => snapshot.config.objects[index] ?? ""));
  const [stance, setStance] = useState(snapshot.config.stance);
  const [error, setError] = useState<string | null>(null);
  const frozen = busy || snapshot.players.some(player => player.ready) || snapshot.hostUserId !== snapshot.meUserId || snapshot.phase !== "setup";
  const save = async () => {
    setError(null);
    const payload = snapshot.gameId === "pawrange" ? { objects: objects.map(value => value.trim()) } : { stance };
    if (await command("configure", payload, snapshot.turnId)) onSaved();
    else setError("Settings could not be saved. Check the connection and try again.");
  };
  return <View style={s.sheetStack}>
    {snapshot.gameId === "pawrange" ? <>
      <Text style={s.sheetCaption}>Choose 3 light toys. Smallest to largest.</Text>
      {objects.map((value, index) => <View style={s.objectRow} key={index}>
        <Text style={s.objectNumber}>{index + 1}</Text>
        <TextInput accessibilityLabel={`Object ${index + 1}`} placeholder={`Object ${index + 1}`} placeholderTextColor={text.secondary}
          style={s.input} editable={!frozen} value={value} maxLength={60} autoCorrect={false} returnKeyType="done"
          onChangeText={name => setObjects(values => values.map((previous, i) => index === i ? name : previous))} />
      </View>)}
    </> : <>
      <Text style={s.sheetCaption}>Same pose. Targets: 3, 5 and 7 seconds.</Text>
      <View style={s.options} accessibilityRole="radiogroup" accessibilityLabel="Shared pose">
        {(["sit", "down"] as const).map(value => <PressScale key={value} accessibilityRole="radio"
          accessibilityLabel={value === "sit" ? "Sit" : "Down"} accessibilityState={{ checked: stance === value, disabled: frozen }}
          disabled={frozen} onPress={() => setStance(value)} style={[s.option, stance === value && s.selectedOption]}>
          <Text style={s.optionText}>{value === "sit" ? "Sit" : "Down"}</Text>
        </PressScale>)}
      </View>
    </>}
    {frozen ? <Text style={s.sheetCaption}>Settings are locked while a player is ready</Text> : null}
    {error ? <Text accessibilityRole="alert" style={s.sheetError}>{error}</Text> : null}
    <GameButton label="Use these settings" disabled={frozen || snapshot.gameId === "pawrange" && objects.some(value => !value.trim())} onPress={() => void save()} />
  </View>;
}

export function TurnDevControls({ snapshot, busy, command, onSubmitted, pendingResult }: {
  snapshot: DuelTurnSnapshot; busy: boolean; command: DuelTurnCommand; onSubmitted: () => void;
  pendingResult: MutableRefObject<PendingDuelDevResult | null>;
}) {
  const [seconds, setSeconds] = useState(String(snapshot.config.targetSeconds || 3));
  const [error, setError] = useState<string | null>(null);
  const [request, setRequest] = useState(() => pendingResult.current?.turnId === snapshot.turnId && pendingResult.current.userId === snapshot.meUserId ? pendingResult.current : null);
  const submitting = useRef(false);
  const timed = snapshot.gameId === "just-right";
  const allowed = snapshot.activeUserId === snapshot.meUserId && ["playing", "awaiting_result"].includes(snapshot.phase);
  useEffect(() => { if (!allowed) onSubmitted(); }, [allowed, onSubmitted]);
  const send = async (pending: PendingDuelDevResult) => {
    if (busy || !allowed || submitting.current) return;
    submitting.current = true;
    setError(null);
    try {
      if (await command("dev_result", pending.payload, pending.turnId)) {
        if (pendingResult.current === pending) {
          pendingResult.current = null;
          setRequest(null); onSubmitted();
        }
      } else setError("Couldn’t confirm the result. Reconnect to sync.");
    } catch { setError("Couldn’t confirm the result. Reconnect to sync."); }
    finally { submitting.current = false; }
  };
  const submit = (result: DuelTurnResult) => {
    if (busy || !allowed || request || submitting.current) return;
    try {
      const measuredMs = result === "timed" ? Math.round(Number(seconds) * 1000) : undefined;
      const pending = { turnId: snapshot.turnId, userId: snapshot.meUserId, result, measuredMs, payload: createDuelDevResult(snapshot, result, measuredMs) };
      pendingResult.current = pending; setRequest(pending); void send(pending);
    } catch { setError("Enter a time from 0 to 20 seconds"); }
  };
  const validTime = seconds.trim() !== "" && Number.isFinite(Number(seconds)) && Number(seconds) >= 0 && Number(seconds) <= 20;
  return <View style={s.sheetStack}>
    <Text style={s.sheetCaption}>Simulate this turn’s result. AI is off and these points do not count toward rankings</Text>
    {request ? <>
      <Text style={ui.cardName}>Pending: {request.result === "timed" ? `${((request.measuredMs ?? 0) / 1000).toFixed(2)} seconds` : request.result === "pass" ? "Passed" : "Missed"}</Text>
      <Text style={s.sheetCaption}>Retrying sends the same result. Wait for it to sync before choosing a different outcome</Text>
      <GameButton label="Retry result" disabled={busy || !allowed} onPress={() => void send(request)} />
    </> : timed ? <>
      <Text style={ui.cardName}>Target: {snapshot.config.targetSeconds} seconds</Text>
      <View style={s.timingRow}><TextInput accessibilityLabel="Simulated hold duration in seconds" keyboardType="decimal-pad"
        value={seconds} onChangeText={setSeconds} style={s.input} maxLength={6} editable={!busy} /><Text style={s.unit}>seconds</Text></View>
      <GameButton label="Apply test time" disabled={busy || !allowed || !validTime} onPress={() => void submit("timed")} />
    </> : <GameButton label="Mark passed" disabled={busy || !allowed} onPress={() => void submit("pass")} />}
    {!request ? <GameButton label="Mark missed" secondary disabled={busy || !allowed} onPress={() => void submit("fail")} /> : null}
    {error ? <Text accessibilityRole="alert" style={s.sheetError}>{error}</Text> : null}
  </View>;
}

export function TurnResult({ snapshot }: { snapshot: DuelTurnSnapshot }) {
  const outcome = snapshot.outcome;
  if (!outcome) return null;
  const name = snapshot.players.find(player => player.userId === outcome.userId)?.name ?? "Player";
  const score = duelTurnScore100(snapshot.gameId, outcome);
  return <View style={s.resultPanel} testID="duel-turn-result">
    <Text style={s.metaText}>{name} · Simulated result</Text>
    <Text style={s.resultTitle}>{outcome.result === "fail" ? "Missed this turn" : outcome.result === "timed" ? `${((outcome.measuredMs ?? 0) / 1000).toFixed(2)} seconds` : "Turn passed"}</Text>
    <Text style={s.metaText}>Turn score</Text>
    <Text style={s.resultValue} accessibilityLabel={score === null ? "Turn score unavailable" : `Simulated turn score: ${score} out of 100`}>
      {score ?? "—"}<Text style={s.resultDenominator}> / 100</Text>
    </Text>
    {outcome.errorMs !== null ? <Text style={s.description}>{(outcome.errorMs / 1000).toFixed(2)} seconds from the target</Text> : null}
  </View>;
}

export function TurnFinalResult({ snapshot }: { snapshot: DuelTurnSnapshot }) {
  const ordered = [...snapshot.players].sort((a, b) => b.score - a.score);
  const tied = ordered.length > 1 && ordered[0].score === ordered[1].score;
  return <View style={s.resultPanel} testID="duel-turn-final-result">
    <Text style={s.metaText}>Simulated final score</Text>
    <Text style={s.resultTitle}>{tied ? "Scores tied" : `${ordered[0]?.name ?? "Player"} leads`}</Text>
    <Text style={s.description}>{duelMatchScoreRule(snapshot.gameId)}</Text>
    <Text style={s.description}>Dev results only · No official winner or rewards</Text>
  </View>;
}
