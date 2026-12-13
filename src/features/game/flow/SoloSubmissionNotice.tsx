import { useEffect, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { FullWindowOverlay } from "react-native-screens";
import { findPlayGame } from "./gameFlow";
import { useSoloSubmissions } from "./SoloSubmissionProvider";
import type { SoloSubmissionJob } from "./soloSubmissionJobs";
import { SoloSubmissionFloater } from "./SoloSubmissionFloater";
import { clearSoloSubmissionPreview, useSoloSubmissionPreview } from "./soloSubmissionPreview";

export type SoloSubmissionNoticePhase = SoloSubmissionJob["phase"];

/** Mounted once above navigation, so the Care dog follows the user across pages. */
export function SoloSubmissionNotice() {
  const { jobs, retry, dismiss } = useSoloSubmissions();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const preview = useSoloSubmissionPreview();
  useEffect(() => { if (jobs.length) clearSoloSubmissionPreview(); }, [jobs.length]);
  const job = jobs.find(item => item.id === selectedId) ?? jobs.find(item => item.phase === "ready") ?? jobs[0];
  const index = job ? jobs.findIndex(item => item.id === job.id) : 0;
  if (!job && !preview) return null;
  const content = <View style={styles.overlay} pointerEvents="box-none" testID="solo-submission-global-overlay">
    {job ? <SoloSubmissionFloater phase={job.phase} gameTitle={findPlayGame(job.gameId)?.title ?? "Solo round"}
      error={job.error} index={index} total={jobs.length}
      onNext={() => setSelectedId(jobs[(index + 1) % jobs.length].id)}
      onOpen={job.phase === "ready" && job.recordId ? () => {
        router.push({ pathname: "/game/play-record", params: { recordId: job.recordId!, from: "overlay" } });
        dismiss(job.id);
      } : undefined}
      onRetry={() => retry(job.id)} onDismiss={() => dismiss(job.id)} />
      : preview ? <SoloSubmissionFloater phase={preview.phase} gameTitle="Longest Sit" preview
        error={preview.phase === "error" ? "Couldn’t reach the video service. Try again when connected." : undefined}
        onOpen={() => router.push({ pathname: "/game/submission-dev", params: { stage: "ready", opened: "1" } })}
        onRetry={() => router.push({ pathname: "/game/submission-dev", params: { stage: "analyzing" } })}
        onDismiss={clearSoloSubmissionPreview} /> : null}
  </View>;
  // iOS native-stack screens can sit above normal React siblings. This existing
  // native overlay keeps the bounded mascot visible without making the app modal.
  return Platform.OS === "ios" ? <FullWindowOverlay unstable_accessibilityContainerViewIsModal={false}>{content}</FullWindowOverlay> : content;
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFill, zIndex: 1100, overflow: "hidden" },
});
