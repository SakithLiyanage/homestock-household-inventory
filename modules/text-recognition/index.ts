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
}

/** Runs ML Kit (Android) / Vision (iOS) on the device. Images never leave the phone. */
export function recognizeText(uri: string): Promise<RecognizedText> {
  return requireNativeModule<NativeTextRecognition>('TextRecognition').recognizeAsync(uri);
}
