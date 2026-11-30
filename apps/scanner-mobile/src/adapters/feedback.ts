/**
 * Gate feedback (docs/05 §7): distinct haptics and offline audio cues for each verdict tone so
 * gate staff can keep eyes on the queue without staring at the screen.
 */
import * as Haptics from "expo-haptics";
import { createAudioPlayer, type AudioPlayer } from "expo-audio";
import type { GateTone } from "@synan/contracts/enums";

const SOUND_ASSETS: Partial<Record<GateTone, number>> = {
  green: require("../../assets/sounds/admit.wav"),
  amber: require("../../assets/sounds/warn.wav"),
  red: require("../../assets/sounds/deny.wav"),
};

const players = new Map<GateTone, AudioPlayer>();

function playCue(tone: GateTone) {
  const asset = SOUND_ASSETS[tone];
  if (!asset) return;
  try {
    let player = players.get(tone);
    if (!player) {
      player = createAudioPlayer(asset);
      players.set(tone, player);
    }
    void player.seekTo(0).then(() => player!.play()).catch(() => undefined);
  } catch {
    /* audio session unavailable: haptics and visual verdict still carry the signal */
  }
}

export function announceVerdict(tone: GateTone, prefs: { sound: boolean; vibrate: boolean }): void {
  if (prefs.vibrate) {
    if (tone === "green") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    else if (tone === "amber") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined);
    else if (tone === "red") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
  }
  if (prefs.sound) {
    playCue(tone);
  }
}

export function quietTap(vibrate: boolean): void {
  if (!vibrate) return;
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
}
