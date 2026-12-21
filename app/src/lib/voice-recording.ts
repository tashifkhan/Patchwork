import { AudioQuality, IOSOutputFormat, type AudioRecorder, type RecordingOptions } from 'expo-audio';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

/*
 * Shared by every voice capture (to-do dictation, spoken brain dumps), so
 * both send the AI the same small speech files.
 */

/**
 * Loudest level (dBFS) a recording must reach to count as speech. Room noise
 * sits well below this; a silent mic reads about -90. Models invent content
 * from silence, so quiet recordings never leave the phone.
 */
export const SPEECH_DB = -42;

/** Long enough for a rambling list, short enough to stay under inline upload limits. */
export const MAX_SECONDS = 5 * 60;

/**
 * Small mono speech files in formats the audio models accept: AAC (ADTS) on
 * Android, 16-bit WAV on iOS. 16 kHz mono is what speech models resample to anyway.
 */
export const RECORDING: RecordingOptions = {
  extension: Platform.OS === 'ios' ? '.wav' : '.aac',
  sampleRate: 16000,
  numberOfChannels: 1,
  bitRate: 48000,
  isMeteringEnabled: true,
  android: { extension: '.aac', outputFormat: 'aac_adts', audioEncoder: 'aac', sampleRate: 16000 },
  ios: {
    extension: '.wav',
    outputFormat: IOSOutputFormat.LINEARPCM,
    audioQuality: AudioQuality.MEDIUM,
    sampleRate: 16000,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  web: { mimeType: 'audio/webm' },
};

export const RECORDING_MIME_TYPE = Platform.OS === 'ios' ? 'audio/wav' : 'audio/aac';

/** Metering is dBFS (about -60 silent to 0 loud); map to 0..1 for level displays. */
export function meterToLevel(metering?: number) {
  if (metering == null) return 0.15;
  return Math.max(0, Math.min(1, (metering + 55) / 50));
}

export function formatRecordingClock(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** How long the recorder gets to start before we give up and offer a retry. */
const PREPARE_TIMEOUT_MS = 6000;

export const MIC_STUCK_MESSAGE =
  "The microphone didn't start. Close other apps using it, or check microphone access in Settings, then try again.";

/**
 * `prepareToRecordAsync` can hang without settling, for example while the OS
 * waits on another app holding the mic. Without a limit the sheet would say
 * "Getting the mic ready" forever; this rejects so it can offer a retry.
 */
export function prepareWithTimeout(prepare: Promise<void>): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(MIC_STUCK_MESSAGE)), PREPARE_TIMEOUT_MS);
    prepare.then(
      () => {
        clearTimeout(timer);
        resolve();
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    );
  });
}

export interface RecorderStatus {
  isRecording: boolean;
  durationMillis: number;
  metering?: number;
}

const IDLE: RecorderStatus = { isRecording: false, durationMillis: 0 };

/**
 * The recorder's level and duration, read only while `live` (recording,
 * paused included). expo-audio's `useAudioRecorderState` polls
 * `getStatus()` all the time, and that call is synchronous: while
 * `prepareToRecordAsync` holds the recorder (on the iOS Simulator CoreAudio
 * can hold it forever) every poll blocks the JS thread, so the whole app
 * froze on "Getting the mic ready…" and the prepare timeout never fired.
 */
export function useRecorderStatus(recorder: AudioRecorder, live: boolean, intervalMs = 80): RecorderStatus {
  const [status, setStatus] = useState<RecorderStatus>(IDLE);
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => {
      const current = recorder.getStatus();
      setStatus({ isRecording: current.isRecording, durationMillis: current.durationMillis, metering: current.metering });
    }, intervalMs);
    return () => clearInterval(timer);
  }, [recorder, live, intervalMs]);
  // Out of the recording phase the last reading stays (a paused clock), but it isn't live.
  return live || !status.isRecording ? status : { ...status, isRecording: false };
}
