import { requireNativeModule } from 'expo';

export interface RecognizedLine {
  text: string;
  /** 0–1, as reported by the recognizer. */
  confidence: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RecognizedText {
  text: string;
  imageWidth: number;
  imageHeight: number;
  lines: RecognizedLine[];
}

interface NativeTextRecognition {
  recognizeAsync(uri: string): Promise<RecognizedText>;
  /** Android only. */
  readPacketAsync?(uri: string, region: number[] | null, quick: boolean): Promise<RecognizedText[]>;
}

/** Part of a picture, as fractions (0–1) of its upright width and height. */
export interface Region { x: number; y: number; width: number; height: number }

/**
 * Reads one picture several times, each time prepared differently, because printed dots, faint ink and
 * shiny film each need something else. Compare the readings to find the date. `quick` does fewer.
 */
export async function readPacket(uri: string, region: Region | null = null, quick = false): Promise<RecognizedText[]> {
  const native = requireNativeModule<NativeTextRecognition>('TextRecognition');
  if (!native.readPacketAsync) return [await native.recognizeAsync(uri)];
  return native.readPacketAsync(uri, region && [region.x, region.y, region.width, region.height], quick);
}

/** Runs ML Kit (Android) / Vision (iOS) on the device. Images never leave the phone. */
export function recognizeText(uri: string): Promise<RecognizedText> {
  return requireNativeModule<NativeTextRecognition>('TextRecognition').recognizeAsync(uri);
}
