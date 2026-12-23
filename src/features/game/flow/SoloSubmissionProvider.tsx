import { createContext, type PropsWithChildren, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useAuth } from "@/providers/AuthProvider";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/constants/queryKeys";
import { getCurrentDog } from "@/services/profileService";
import { saveSoloPlayRecord, type SoloPlayOwner } from "./soloPlayRecords";
import { retainSoloRecording } from "./soloRecording";
import { verifySoloRecording } from "./soloVideoVerification";
import { createSoloSubmissionJobs, type SoloSubmissionJob } from "./soloSubmissionJobs";

type Manager = ReturnType<typeof createSoloSubmissionJobs>;
type SubmissionContext = Pick<Manager, "submit" | "retry" | "dismiss"> & { jobs: readonly SoloSubmissionJob[] };
const Context = createContext<SubmissionContext | null>(null);
const EMPTY: readonly SoloSubmissionJob[] = Object.freeze([]);

export function SoloSubmissionProvider({ children }: PropsWithChildren) {
  const auth = useAuth();
  const queryClient = useQueryClient();
  const dog = useQuery({ queryKey: queryKeys.currentDog, queryFn: getCurrentDog,
    enabled: !auth.isLoading && !!auth.user });
  const userId = auth.user?.id;
  const owner = !auth.isLoading && !dog.isLoading && userId && dog.data?.ownerId === userId
    ? { userId, dogId: dog.data.id } : null;
  const ownerKey = owner ? JSON.stringify([owner.userId, owner.dogId]) : "";
  // A changed account invalidates asynchronous guards during the same render,
  // before the effect removes notices and releases idle files.
  const currentOwner = useRef<SoloPlayOwner | null>(owner);
  currentOwner.current = owner;
  const [manager] = useState(() => createSoloSubmissionJobs({ owner: () => currentOwner.current,
    retain: retainSoloRecording, verify: async input => {
      const checked = await verifySoloRecording(input);
      if (checked.silver || checked.gold) void queryClient.invalidateQueries({ queryKey: queryKeys.wallet(checked.dogId) });
      return checked;
    }, save: saveSoloPlayRecord }));
  const snapshot = useSyncExternalStore(manager.subscribe, manager.getSnapshot, () => EMPTY);
  const publishedOwner = useRef(ownerKey);
  const jobs = publishedOwner.current === ownerKey ? snapshot : EMPTY;
  useEffect(() => {
    publishedOwner.current = ownerKey;
    manager.syncOwner();
  }, [manager, ownerKey]);
  useEffect(() => () => manager.dispose(), [manager]);
  const value = useMemo<SubmissionContext>(() => ({ jobs, submit: manager.submit, retry: manager.retry, dismiss: manager.dismiss }), [jobs, manager]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useSoloSubmissions(): SubmissionContext {
  const value = useContext(Context);
  if (!value) throw new Error("useSoloSubmissions must be used within SoloSubmissionProvider.");
  return value;
}
