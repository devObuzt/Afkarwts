import { Mp3Encoder } from "@breezystack/lamejs";

/**
 * الرسالة الصوتية: من المتصفّح لواتساب.
 *
 * 🔴 **واتساب بيرفض حاويات `MediaRecorder`** — WebM وMP4 المُجزّأ اللي
 * بيطلّعهن المتصفّح. فالتسجيل بينحوّل لـMP3 عادي قبل الإرسال. بلا
 * التحويل الرفع بينجح والرسالة ما بتوصل.
 *
 * والترميز بيصير **بالمتصفّح** مش على السيرفر: الصوت الخام أكبر
 * بمراحل من الـMP3، والسيرفر ما عندو ffmpeg أصلاً.
 */

/** أي حاوية بيقدر يسجّل فيها هاد المتصفّح، أو `null` لما ما بيسجّل أبداً. */
export function recordingMime() {
  if (typeof MediaRecorder === "undefined") {
    return null;
  }
  // أي حاوية بتزبط — كلها بتنحوّل لـMP3 بعدين.
  for (const mime of ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"]) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  // المتصفّح بيسجّل بحاوية ما بيعلن عنها — منخلّيه يختار.
  return "";
}

export async function transcodeToMp3(blob: Blob): Promise<File> {
  const arrayBuffer = await blob.arrayBuffer();
  const AudioContextCtor =
    window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const audioContext = new AudioContextCtor();
  const decoded = await audioContext.decodeAudioData(arrayBuffer);
  void audioContext.close();

  const first = decoded.getChannelData(0);
  let mono = first;
  if (decoded.numberOfChannels > 1) {
    const second = decoded.getChannelData(1);
    mono = new Float32Array(first.length);
    for (let i = 0; i < first.length; i += 1) {
      mono[i] = (first[i] + second[i]) / 2;
    }
  }

  const samples = new Int16Array(mono.length);
  for (let i = 0; i < mono.length; i += 1) {
    const s = Math.max(-1, Math.min(1, mono[i]));
    samples[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }

  const encoder = new Mp3Encoder(1, decoded.sampleRate, 96);
  const chunks: Uint8Array[] = [];
  const blockSize = 1152;
  for (let i = 0; i < samples.length; i += blockSize) {
    const encoded = encoder.encodeBuffer(samples.subarray(i, i + blockSize));
    if (encoded.length) {
      chunks.push(new Uint8Array(encoded));
    }
  }
  const tail = encoder.flush();
  if (tail.length) {
    chunks.push(new Uint8Array(tail));
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  return new File(chunks as BlobPart[], `voice-${stamp}.mp3`, { type: "audio/mpeg" });
}

/** «0:07» — طول التسجيل كما بيبيّن وهو شغّال. */
export function recordClock(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}
