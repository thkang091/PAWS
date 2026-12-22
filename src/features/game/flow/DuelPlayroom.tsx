import { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler, Keyboard, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useIsFocused, usePreventRemove } from "expo-router/react-navigation";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { useAnimatedStyle, useReducedMotion, withTiming } from "react-native-reanimated";
import * as Haptics from "expo-haptics";
import { ArrowRightIcon, CheckIcon, MagnifyingGlassIcon, PlusIcon, QrCodeIcon } from "phosphor-react-native";

import { PressScale } from "@/components/ui/PressScale";
import { ProfileDog } from "@/features/profile/components/ProfileDog";
import { useCurrentDog } from "@/hooks/useCurrentDog";
import { accent, border, layout, motion, pastel, radius, space, text, type } from "@/constants/design";
import { GameButton, GameHeading, GameScreen, ui } from "./GameFlowUI";
import { play } from "@/features/game/look";
import { GameSelectionPanel, JoinGamePanel, RoomInvitePanel } from "./DuelLobbyPanels";
import { PlayroomSheet } from "./PlayroomSheet";
import { DuelQrScanner } from "./DuelQrScanner";
import { useDuelRoom } from "./useDuelRoom";
import { useDuelPicks } from "./useDuelPicks";
import { normalizeDuelCode } from "./duelRoomApi";
import { parsePlayLocation, type PlayLocation } from "./gameFlow";
import { areDuelPlayersReady, canReadyDuel, type DuelRoomState } from "./duelRoomState";
import { findDuelGame, isDuelGameId, isDuelGamePaused, type DuelGameId } from "../duel/duelFlow";

type Sheet = "leave" | null;
// Preserve the accepted lower action position, independently of development tools.
const ACTION_BOTTOM_CLEARANCE = 100;

export function DuelPlayroom() {
  const params = useLocalSearchParams<{ action?: string; location?: string; returnFromMatch?: string; resetPending?: string }>();
  const isFocused = useIsFocused();
  const dog = useCurrentDog();
  const { width, height, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const scroll = useRef<ScrollView>(null);
  const room = useDuelRoom();
  const [location, setLocation] = useState(() => parsePlayLocation(params.location));
  const state = room.snapshot ? room.state : { ...room.state, location };
  const [joinRequested, setJoining] = useState(() => parsePlayLocation(params.location) === "together" && params.action === "join");
  const joining = joinRequested && !state.room;
  const [frameHeight, setFrameHeight] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);
  const [participantHeight, setParticipantHeight] = useState(0);
  const [roomDetailsHeight, setRoomDetailsHeight] = useState(0);
  const [inviteChromeHeight, setInviteChromeHeight] = useState(80);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [code, setCode] = useState("");
  const [formError, setFormError] = useState("");
  const error = formError || room.error || "";
  const [scanning, setScanning] = useState(false);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [matchUnavailable, setMatchUnavailable] = useState(false);
  const [returningToRoom, setReturningToRoom] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [gamesOpen, setGamesOpen] = useState(false);
  // Ready was tapped but the server doesn't have it yet. It only accepts Ready once a friend has joined, so someone
  // who is alone waits here and it is sent, once, when the friend arrives.
  const [readyPending, setReadyPending] = useState(false);
  const [myPick, setMyPick] = useState<DuelGameId | null>(null);
  const launched = useRef(false);
  const choosing = useRef(false);
  const returnFlight = useRef(false);
  const returnAttempted = useRef<string | null>(null);
  const initialCreate = useRef(false);
  const returnRequested = !!params.returnFromMatch && (!room.snapshot || params.returnFromMatch === room.snapshot.room.id);
  const busy = room.busy || room.restoring;
  const changingRoom = room.operation === "create" || room.operation === "join";
  const usableHeight = height - insets.top - insets.bottom;
  const compact = usableHeight < 740 || fontScale > 1.3;
  const roomId = room.snapshot?.room.id ?? null;
  const meUserId = room.snapshot?.meUserId ?? null;
  const picks = useDuelPicks(roomId, meUserId, myPick);
  const host = state.room?.role === "host";
  const friendUserId = room.snapshot?.players.find(player => player.userId !== meUserId)?.userId;
  const friendPick = friendUserId ? picks[friendUserId] ?? null : null;
  const bothReady = areDuelPlayersReady(state);
  const selfReady = state.selfReady || readyPending;
  const hasRoomDetails = state.connection === "reconnecting" || !!error;
  // Games are the page after Ready. Once both are ready it stays in front, so each can follow the other's pick live
  // until the host starts. Picking never starts a game by itself.
  const choosingGame = !!state.room && (gamesOpen || bothReady);
  // The room has a shorter footer than the entry screen. Its first render must
  // not size the invite using the entry ScrollView's previous onLayout value.
  const roomButtonHeight = Math.max(layout.controlHeight, Math.ceil(type.cardTitle.lineHeight * fontScale) + space.md * 2);
  const roomDockHeight = space.md + roomButtonHeight + insets.bottom + space.xxl + space.xl;
  const roomViewportHeight = Math.max(0, (frameHeight || height - insets.top - space.sm * 2 - layout.iconButton) - roomDockHeight);
  const inviteAvailableHeight = roomViewportHeight && participantHeight
    ? Math.floor(roomViewportHeight - participantHeight - space.sm * 2 - (hasRoomDetails ? roomDetailsHeight + space.md : 0))
    : 0;
  const compactInvite = width >= 360 && fontScale <= 1.3 && inviteAvailableHeight > 0 && inviteAvailableHeight < inviteChromeHeight + 112;
  const qrSize = compactInvite ? 112 : inviteAvailableHeight
    ? Math.min(176, Math.max(112, inviteAvailableHeight - inviteChromeHeight))
    : 156;
  const needsScroll = viewportHeight > 0 && contentHeight > viewportHeight + 1;

  const closeSheet = useCallback(() => {
    setSheet(null);
  }, []);

  useEffect(() => {
    // A host closure or expired room can arrive while the leave sheet is open.
    if (!state.room && !busy && sheet === "leave") closeSheet();
  }, [state.room, busy, sheet, closeSheet]);

  useEffect(() => {
    setGamesOpen(false); setMyPick(null); setReadyPending(false);
  }, [roomId]);

  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () => setKeyboardVisible(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => setKeyboardVisible(false));
    return () => { show.remove(); hide.remove(); };
  }, []);

  const cancelJoin = useCallback(() => {
    Keyboard.dismiss(); setJoining(false); setCode(""); setFormError(""); room.clearError();
    scroll.current?.scrollTo({ y: 0, animated: false });
  }, [room.clearError]);
  const showGames = useCallback((open: boolean) => {
    setGamesOpen(open);
    scroll.current?.scrollTo({ y: 0, animated: false });
  }, []);
  const back = useCallback(() => {
    if (busy && (!!state.room || changingRoom)) return;
    if (scanning) setScanning(false);
    else if (sheet) closeSheet();
    else if (joining) cancelJoin();
    else if (gamesOpen && !bothReady) showGames(false);
    else if (state.room) { Keyboard.dismiss(); setSheet("leave"); }
    else router.dismissTo("/(tabs)/game");
  }, [busy, changingRoom, scanning, sheet, joining, cancelJoin, state.room, closeSheet, gamesOpen, bothReady, showGames]);

  // Join and the room are inline steps within this route. A native back gesture
  // must consume that step just like the header button, not remove the route.
  // Play/review screens own their exit flow while this lobby is unfocused.
  usePreventRemove(isFocused && (!!state.room || joining || scanning || !!sheet || changingRoom), () => {
    back();
  });

  // Leaving a room goes to the Game tab. It waits for the room and sheet to clear, because the guard above holds this
  // route until then, and the entry screen stays hidden so it doesn't flash on the way out.
  const exiting = leaving && !state.room;
  useEffect(() => {
    if (exiting && !busy && !sheet) router.dismissTo("/(tabs)/game");
  }, [exiting, busy, sheet]);

  // Only returning from the game resets the start latch; inline lobby UI changes do not.
  const returnToRoom = useCallback(async () => {
    if (returnFlight.current) return;
    returnFlight.current = true;
    setReturningToRoom(true);
    try {
      if (await room.resetRound()) {
        launched.current = false;
        setReturningToRoom(false);
        setGamesOpen(false);
        setMyPick(null);
        router.setParams({ returnFromMatch: undefined, resetPending: undefined });
      }
    } finally { returnFlight.current = false; }
  }, [room.resetRound]);
  useFocusEffect(useCallback(() => {
    if (launched.current) void returnToRoom();
  }, [returnToRoom]));
  useEffect(() => {
    if (!isFocused || !returnRequested || busy || returnAttempted.current === params.returnFromMatch) return;
    returnAttempted.current = params.returnFromMatch ?? null;
    void returnToRoom();
  }, [isFocused, returnRequested, busy, params.returnFromMatch, returnToRoom]);
  useFocusEffect(useCallback(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => { back(); return true; });
    return () => subscription.remove();
  }, [back]));

  const createRoom = async () => {
    if (state.location === "remote" || busy) return;
    if (state.room) { scroll.current?.scrollTo({ y: 0, animated: false }); return; }
    if (!dog.data) { setFormError("Add your dog’s profile before creating a game."); return; }
    setFormError(""); Keyboard.dismiss();
    if (!await room.create(dog.data.id)) return;
    setJoining(false);
    scroll.current?.scrollTo({ y: 0, animated: false });
  };
  const leave = async () => {
    if (busy) return;
    setLeaving(true);
    if (!await room.leave()) { setLeaving(false); return; }
    Keyboard.dismiss(); launched.current = false;
    setSheet(null); setJoining(false); setScanning(false); setCode(""); setFormError(""); setLocation("together");
    scroll.current?.scrollTo({ y: 0, animated: false });
  };
  const join = async (value = code) => {
    if (state.location === "remote" || busy) return;
    const normalized = normalizeDuelCode(value);
    if (!normalized) { setFormError("Enter a 6-character game code."); scroll.current?.scrollTo({ y: 0, animated: false }); return; }
    if (!dog.data) { setFormError("Add your dog’s profile before joining a game."); return; }
    Keyboard.dismiss(); setFormError(""); setCode(normalized);
    if (!await room.join(normalized, dog.data.id)) return;
    setJoining(false); setScanning(false);
    scroll.current?.scrollTo({ y: 0, animated: false });
  };
  const canSendReady = canReadyDuel(state);
  useEffect(() => {
    if (!readyPending || !canSendReady || busy || !isFocused) return;
    // Sent once. If it fails or is cleared later, the player taps Ready again.
    void room.ready(true).finally(() => setReadyPending(false));
  }, [readyPending, canSendReady, busy, isFocused, room.ready]);
  const markReady = () => { room.clearError(); setReadyPending(true); showGames(true); };
  const cancelReady = () => { setReadyPending(false); if (state.selfReady) void room.ready(false); };
  const startGame = async () => {
    if (choosing.current || !myPick) return;
    choosing.current = true;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try { if (await room.select(myPick)) await room.start(); }
    finally { choosing.current = false; }
  };
  const chooseGame = (game: DuelGameId) => {
    void Haptics.selectionAsync();
    room.clearError();
    setMyPick(current => current === game ? null : game);
  };
  useEffect(() => {
    if (!state.starting) { launched.current = false; setReturningToRoom(false); return; }
    if (!isFocused || launched.current || sheet || returnRequested || returningToRoom) return;
    launched.current = true;
    if (room.snapshot && isDuelGameId(state.selectedGame) && !isDuelGamePaused(state.selectedGame)) {
      router.push({ pathname: "/game/duel-match", params: { roomId: room.snapshot.room.id } });
    } else {
      void returnToRoom();
    }
  }, [state.starting, state.selectedGame, room.snapshot?.room.id, isFocused, sheet, returnRequested, returningToRoom, returnToRoom]);

  useEffect(() => {
    if (params.action !== "create" || state.location !== "together" || busy || dog.isLoading || initialCreate.current) return;
    initialCreate.current = true;
    if (!state.room) void createRoom();
  }, [params.action, busy, dog.isLoading, state.location, state.room]);
  const reconnecting = state.connection === "reconnecting";
  const entry = !state.room && !joining && !returnRequested;
  const remote = state.location === "remote";
  const findMatch = () => setMatchUnavailable(true);
  const selfName = room.snapshot?.players.find(player => player.userId === room.snapshot?.meUserId)?.name || dog.data?.name || "Your dog";
  const openJoin = () => { setFormError(""); room.clearError(); setJoining(true); scroll.current?.scrollTo({ y: 0, animated: false }); };

  return <GameScreen label={joining ? "Join game" : choosingGame ? "Games" : "Duel"} onBack={back} scrollable={false} liveRooms>
    {exiting ? null : <KeyboardAvoidingView style={styles.frame} behavior={Platform.OS === "ios" ? "padding" : "height"}
      onLayout={event => setFrameHeight(Math.round(event.nativeEvent.layout.height))}
      keyboardVerticalOffset={insets.top + space.sm * 2 + layout.iconButton}>
      <ScrollView ref={scroll} style={styles.scroll} contentContainerStyle={styles.scrollContent}
        onLayout={event => setViewportHeight(Math.round(event.nativeEvent.layout.height))}
        onContentSizeChange={(_, measuredHeight) => setContentHeight(Math.round(measuredHeight))}
        scrollEnabled={needsScroll} bounces={false} alwaysBounceVertical={false} overScrollMode="never"
        contentInsetAdjustmentBehavior="never" automaticallyAdjustContentInsets={false}
        keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false}
        testID="duel-lobby-scroll">
        <View style={[styles.participantHeader, (joining || (keyboardVisible && !state.room)) && styles.keyboardHidden]}
          onLayout={event => {
            const measured = Math.round(event.nativeEvent.layout.height);
            // The games page hides the players; keep the room's own measurement for sizing the invite.
            if (measured > 0 && !choosingGame) setParticipantHeight(measured);
          }} testID="duel-participant-header">
          <View testID="duel-entry-heading">
            <GameHeading title={returnRequested && !state.room ? "Returning to your room" : state.room ? choosingGame ? "Choose a game" : state.friend ? "Ready to play?" : "Invite your friend" : "Play together"}
              description={returnRequested && !state.room ? "Reconnect to keep playing together" : state.room ? choosingGame ? state.friend ? host ? "Purple is your friend’s pick. Yours is the one you’ll play" : "Purple is your host’s pick, the one you’ll play" : "You can pick before your friend joins" : state.friend ? "Both tap ready to start" : "Share the code or scan the QR" : remote ? "Find a partner to play with" : "Create a room or join with a code"} />
          </View>
          {choosingGame ? null : <View style={[styles.players, { marginTop: entry ? space.lg : Math.min(32, Math.max(12, (usableHeight - 600) * 0.12)) }]}>
            <ParticipantSpot reserveStatus={!entry} name={selfName} subtitle={selfName === "Your dog" ? "You" : "Your dog"}
              ready={state.room ? selfReady : undefined}
              onUnready={selfReady && !state.starting && !busy ? cancelReady : undefined} />
            <View style={styles.versus} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Text style={styles.versusText}>VS</Text>
            </View>
            <ParticipantSpot reserveStatus={!entry} friend name={state.friend?.name ?? (remote ? "Opponent" : "Your friend")}
              subtitle={state.friend?.ownerLabel ?? (state.friend ? "Your friend" : remote ? "Matchmaking" : state.room ? "Waiting for a friend" : "Empty spot")}
              empty={!state.friend} ready={state.friend ? state.friend.ready : undefined}
              reconnecting={reconnecting} matchmaking={remote}
              emptyActionLabel={remote ? "Find a match" : state.room ? "Show game code" : "Create game"}
              onEmptyPress={!state.friend ? remote ? findMatch : createRoom : undefined} />
          </View>}
        </View>

        <View style={[styles.middle, !state.room && !joining && styles.entryMiddle,
          state.room && styles.roomMiddle, choosingGame && styles.gamesMiddle, joining && styles.joinMiddle]} testID="duel-lobby-middle">
          {joining ? <JoinGamePanel code={code} error={error} busy={busy} onScan={() => { setFormError(""); room.clearError(); setScanning(true); }}
            onCodeChange={value => { setCode(value); setFormError(""); room.clearError(); }} onSubmit={() => void join()} />
            : state.room ? choosingGame ? <GameSelectionPanel mine={myPick} friendPick={friendPick} friendName={state.friend?.name ?? "Your friend"}
              host={host} starting={state.starting} disabled={state.starting || (bothReady && busy)} onChoose={chooseGame} /> : <>
              {!remote ? <View onLayout={event => {
                // Keep the stacked measurement stable when switching to the compact row.
                if (!compactInvite) setInviteChromeHeight(Math.round(event.nativeEvent.layout.height - qrSize));
              }}>
                <RoomInvitePanel code={state.room.code} qrSize={qrSize} compact={compactInvite} />
              </View> : null}
              {hasRoomDetails ? <View style={styles.roomDetails} onLayout={event => setRoomDetailsHeight(Math.round(event.nativeEvent.layout.height))}>
                {reconnecting ? <View style={styles.reconnect} accessibilityLiveRegion="polite">
                <Text style={ui.cardName}>Reconnecting…</Text>
                <Text style={ui.caption}>Waiting for the connection.</Text>
                </View> : null}
                {error ? <Text accessibilityRole="alert" style={styles.inlineError}>{error}</Text> : null}
              </View> : null}
            </> : <LocationControl value={state.location} onChange={location => {
                if (busy) return;
                setLocation(location); setMatchUnavailable(false); setFormError(""); room.clearError();
              }} />}
          {choosingGame && error ? <Text accessibilityRole="alert" style={styles.inlineError}>{error}</Text> : null}
        </View>
      </ScrollView>

      <View style={[styles.actionDock, (state.room || joining) && styles.roomActionDock,
        { paddingBottom: insets.bottom + (state.room ? space.xxl + space.xl : joining || compact || keyboardVisible || (entry && needsScroll) ? space.xxl : ACTION_BOTTOM_CLEARANCE) }]} testID="duel-action-dock">
        <View style={state.room || joining ? styles.roomActionStack : styles.actionStack}>
          {joining ?
            <GameButton label={room.operation === "join" ? "Joining game…" : "Join game"} disabled={busy || dog.isLoading}
              onPress={() => void join()} icon={<ArrowRightIcon size={20} color={text.primary} />} />
          : state.room || returnRequested ? returningToRoom || returnRequested ? <>
              {!busy ? <Text accessibilityLiveRegion="polite" style={styles.matchNotice}>Reconnect to finish returning to the room.</Text> : null}
              <GameButton label={busy ? "Returning to room…" : "Retry return to room"}
                disabled={busy} onPress={() => void returnToRoom()} />
            </>
            : <RoomActionBar state={state} busy={busy} selfReady={selfReady} pick={myPick} choosing={choosingGame} onStart={() => void startGame()}
              onReady={markReady} onGames={() => showGames(true)} onInvite={() => showGames(false)} onRetry={() => void room.retry()} />
            : remote ? <>
              <GameButton label="Find a match" onPress={findMatch} icon={<MagnifyingGlassIcon size={20} color={text.primary} />} />
              {matchUnavailable ? <Text accessibilityLiveRegion="polite" style={styles.matchNotice}>Online matches aren’t open yet. Play with a friend for now.</Text> : null}
            </> : <>
              {error ? <Text accessibilityRole="alert" style={styles.inlineError}>{error}</Text> : null}
              <GameButton label={room.operation === "create" ? "Creating game…" : room.restoring ? "Connecting…" : "Create game"}
                disabled={busy || dog.isLoading} onPress={() => void createRoom()} icon={<ArrowRightIcon size={20} color={text.primary} />} />
              <GameButton label="Join game" secondary disabled={busy || dog.isLoading} onPress={openJoin} icon={<QrCodeIcon size={20} color={text.primary} />} />
            </>}
        </View>
      </View>
    </KeyboardAvoidingView>}

    <PlayroomSheet visible={sheet === "leave"} rise title="Leave game?" onClose={() => { if (!busy) closeSheet(); }}>
      <Text style={ui.body}>{state.room?.role === "host" ? "Leaving closes this room for both players." : "Leave this room and clear your ready status?"}</Text>
      {error ? <Text accessibilityRole="alert" style={styles.inlineError}>{error}</Text> : null}
      <GameButton label="Cancel" disabled={busy} onPress={closeSheet} />
      <GameButton label={room.operation === "leave" ? "Leaving…" : "Leave game"} secondary disabled={busy} onPress={() => void leave()} />
    </PlayroomSheet>
    <DuelQrScanner visible={scanning} busy={busy} error={error}
      onClose={() => { if (!busy) setScanning(false); }} onScan={join} />
  </GameScreen>;
}

function ParticipantSpot({ reserveStatus = true, name, subtitle, friend = false, empty = false, ready, reconnecting = false, matchmaking = false, emptyActionLabel, onEmptyPress, onUnready }: {
  reserveStatus?: boolean; name: string; subtitle: string; friend?: boolean; empty?: boolean; ready?: boolean | null; reconnecting?: boolean;
  matchmaking?: boolean; emptyActionLabel?: string; onEmptyPress?: () => void; onUnready?: () => void;
}) {
  return <View style={styles.participant} testID={friend ? "duel-friend-spot" : "duel-self-spot"}>
    <View style={styles.dogStage}>
      <View style={[styles.ground, friend && styles.friendGround]} />
      {empty ? <PressScale accessibilityRole="button" accessibilityLabel={emptyActionLabel} onPress={onEmptyPress} style={styles.emptySpot}>
        {matchmaking ? <MagnifyingGlassIcon size={27} weight="light" color={text.secondary} /> : <PlusIcon size={27} weight="light" color={text.secondary} />}
      </PressScale> : <View accessible={false} style={friend ? styles.friendDrawing : undefined}><ProfileDog width={88} /></View>}
    </View>
    <Text accessibilityLabel={name} style={styles.dogName} numberOfLines={2}>{name}</Text>
    <Text style={styles.owner} numberOfLines={2}>{subtitle}</Text>
    <View style={[styles.statusSpace, !reserveStatus && styles.statusCollapsed]} accessibilityLiveRegion="polite">
      {onUnready ? <PressScale accessibilityRole="button" accessibilityLabel="Not ready yet" accessibilityHint="Cancel your ready status"
        onPress={onUnready} style={styles.readyChipAction}>
        <View style={[styles.readyChip, styles.readyChipOn]}><CheckIcon size={13} color={text.primary} /><Text style={styles.readyText}>Ready</Text></View>
      </PressScale> : ready !== undefined && ready !== null ? <View style={[styles.readyChip, ready && !reconnecting && styles.readyChipOn]}>
        {ready && !reconnecting ? <CheckIcon size={13} color={text.primary} /> : null}
        <Text style={styles.readyText}>{reconnecting ? "Reconnecting…" : ready ? "Ready" : "Not ready"}</Text>
      </View> : null}
    </View>
  </View>;
}

/** Same place or Remote. A white thumb slides to the choice (crossfades with Reduce Motion), with a selection tick. */
function LocationControl({ value, onChange }: { value: PlayLocation; onChange: (location: PlayLocation) => void }) {
  const reduceMotion = useReducedMotion();
  const [width, setWidth] = useState(0);
  const half = Math.max(0, (width - 6) / 2);
  const index = value === "remote" ? 1 : 0;
  const thumb = useAnimatedStyle(() => reduceMotion
    ? { width: half, opacity: withTiming(half ? 1 : 0, { duration: motion.duration.select }), transform: [{ translateX: index * half }] }
    : { width: half, opacity: half ? 1 : 0, transform: [{ translateX: withTiming(index * half, { duration: motion.duration.select, easing: motion.easing.out }) }] },
  [half, index, reduceMotion]);
  return <View style={styles.locationControl} accessibilityRole="radiogroup" accessibilityLabel="Play location"
    onLayout={event => setWidth(Math.round(event.nativeEvent.layout.width))}>
    <Animated.View pointerEvents="none" style={[styles.locationThumb, thumb]} />
    {(["together", "remote"] as const).map(location => <PressScale key={location} accessibilityRole="radio"
      accessibilityLabel={location === "together" ? "Same place" : "Remote"} accessibilityState={{ checked: value === location }} aria-checked={value === location}
      onPress={() => { if (value !== location) void Haptics.selectionAsync(); onChange(location); }} style={styles.location}>
      <Text style={[styles.locationText, value !== location && styles.locationTextOff]}>{location === "together" ? "Same place" : "Remote"}</Text>
    </PressScale>)}
  </View>;
}

/** Ready leads from the invite to the games page. There, someone still waiting can go back to the code and QR. */
function RoomActionBar({ state, busy, selfReady, pick, choosing, onStart, onReady, onGames, onInvite, onRetry }: {
  state: DuelRoomState; busy: boolean; selfReady: boolean; pick: DuelGameId | null; choosing: boolean; onStart: () => void;
  onReady: () => void; onGames: () => void; onInvite: () => void; onRetry: () => void;
}) {
  const arrow = <ArrowRightIcon size={20} color={text.primary} />;
  if (state.connection === "reconnecting") return <GameButton label="Try again" disabled={busy} onPress={onRetry} />;
  if (state.starting) return <Text accessibilityLiveRegion="polite" style={styles.matchNotice}>Opening game…</Text>;
  if (areDuelPlayersReady(state)) return state.room?.role === "guest"
    ? <Text accessibilityLiveRegion="polite" style={styles.matchNotice}>{`You’re both ready. Waiting for ${state.friend?.name ?? "your host"} to start`}</Text>
    : <GameButton label={pick ? `Start ${findDuelGame(pick)?.title}` : "Pick a game to start"} disabled={busy || !pick} onPress={onStart} icon={arrow} />;
  if (!selfReady) return <GameButton label="I’m ready" disabled={busy} onPress={onReady} icon={arrow} />;
  if (!choosing) return <GameButton label="Choose a game" onPress={onGames} icon={arrow} />;
  return <View style={styles.waiting}>
    <Text accessibilityLiveRegion="polite" style={styles.matchNotice}>
      {state.friend ? `You’re ready. Waiting for ${state.friend.name}` : "You’re ready. Waiting for your friend to join"}
    </Text>
    <GameButton label={state.friend ? "Back to room" : "Show code and QR"} secondary onPress={onInvite} />
  </View>;
}

const styles = StyleSheet.create({
  frame: { flex: 1, minHeight: 0 },
  scroll: { flex: 1, minHeight: 0 },
  scrollContent: { flexGrow: 1 },
  participantHeader: { backgroundColor: play.ground, paddingHorizontal: layout.gutter, paddingTop: space.lg },
  keyboardHidden: { display: "none" },
  middle: { flexGrow: 1, gap: space.lg, paddingHorizontal: layout.gutter, paddingTop: space.md, paddingBottom: space.xxl },
  entryMiddle: { justifyContent: "flex-start" },
  roomMiddle: { gap: space.md, paddingTop: space.sm, paddingBottom: space.sm },
  gamesMiddle: { paddingTop: space.xl },
  joinMiddle: { paddingTop: space.xxl, paddingBottom: space.lg },
  waiting: { gap: space.md },
  roomDetails: { gap: space.sm },
  actionDock: { paddingHorizontal: layout.gutter, paddingTop: space.xl, backgroundColor: play.ground },
  roomActionDock: { paddingTop: space.md },
  roomActionStack: { minHeight: layout.controlHeight },
  actionStack: { minHeight: layout.controlHeight * 2 + space.md, gap: space.md },
  players: { flexDirection: "row", alignItems: "flex-start", paddingTop: space.lg, paddingBottom: space.md, paddingHorizontal: space.sm, borderRadius: 24, borderWidth: 1, borderColor: play.line, backgroundColor: play.card, marginBottom: space.sm },
  participant: { flex: 1, minWidth: 0, alignItems: "center" },
  dogStage: { height: 108, width: "100%", alignItems: "center", justifyContent: "flex-end", paddingBottom: 9 },
  ground: { position: "absolute", bottom: 4, width: "90%", maxWidth: 116, height: 20, borderRadius: radius.pill, backgroundColor: accent.soft },
  friendGround: { backgroundColor: pastel.pistachio },
  friendDrawing: { transform: [{ scaleX: -1 }] },
  emptySpot: { width: 80, height: 80, borderWidth: 1.5, borderStyle: "dashed", borderColor: border.strong, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: play.card },
  dogName: { ...type.cardTitle, fontWeight: "800", color: text.primary, textAlign: "center", marginTop: space.md, minHeight: type.cardTitle.lineHeight, width: "100%" },
  owner: { ...type.supporting, color: text.secondary, textAlign: "center", minHeight: type.supporting.lineHeight, width: "100%" },
  statusSpace: { minHeight: layout.iconButton, marginTop: space.sm, alignItems: "center", justifyContent: "flex-start", width: "100%" },
  statusCollapsed: { minHeight: 0, marginTop: 0 },
  readyChip: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, borderWidth: 1, borderColor: border.default, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 6, maxWidth: "100%" },
  readyChipAction: { minHeight: layout.iconButton, minWidth: layout.iconButton, alignItems: "center" },
  readyChipOn: { backgroundColor: pastel.pistachio, borderColor: pastel.pistachio },
  readyText: { ...type.caption, color: text.secondary, flexShrink: 1, textAlign: "center" },
  versus: { width: 44, height: 108, alignItems: "center", justifyContent: "center" },
  versusText: { fontSize: 18, fontWeight: "900", letterSpacing: 0.5, color: border.strong },
  locationControl: { flexDirection: "row", backgroundColor: play.track, borderRadius: radius.pill, padding: 3 },
  location: { flex: 1, minHeight: 44, paddingHorizontal: space.sm, paddingVertical: space.sm, borderRadius: radius.pill, alignItems: "center", justifyContent: "center" },
  locationThumb: { position: "absolute", top: 3, bottom: 3, left: 3, borderRadius: radius.pill, backgroundColor: play.card, shadowColor: "#000000", shadowOpacity: 0.08, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  locationText: { ...type.supporting, color: text.primary, fontWeight: "700", textAlign: "center" },
  locationTextOff: { color: text.secondary },
  matchNotice: { ...type.supporting, color: text.secondary, textAlign: "center", paddingHorizontal: space.sm },
  reconnect: { gap: space.md },
  inlineError: { ...type.supporting, color: "#A14937" },
});
