export interface AudioDnaResult {
  rms_energy: number;
  dynamic_range: number;
  silence_ratio: number;
  vocal_density: number;
  peak_start_sec: number;
  peak_end_sec: number;
}

/**
 * Client-side Web Audio API Audio DNA extractor (safe fallback if codec is unsupported).
 * Finds average RMS loudness, dynamic range, silence ratio, and highest-energy contiguous 35s window.
 */
export async function extractAudioDna(
  file: File,
  fallbackDurationSec = 0
): Promise<AudioDnaResult> {
  const safeFallbackStart = Math.max(0, Math.round(fallbackDurationSec * 0.2));
  const fallback: AudioDnaResult = {
    rms_energy: 0.28,
    dynamic_range: 0.45,
    silence_ratio: 0.12,
    vocal_density: 0.65,
    peak_start_sec: safeFallbackStart,
    peak_end_sec: Math.min(Math.max(fallbackDurationSec, 35), safeFallbackStart + 35),
  };

  if (typeof window === 'undefined') return fallback;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return fallback;

  try {
    // Cap decoding for ultra-large files to prevent OOM on mobile browsers
    if (file.size > 65 * 1024 * 1024) return fallback;
    const arrayBuf = await file.arrayBuffer();
    const ctx = new AudioCtx();
    const audioBuffer = await ctx.decodeAudioData(arrayBuf.slice(0));
    await ctx.close().catch(() => {});

    const sr = audioBuffer.sampleRate || 44100;
    const data = audioBuffer.getChannelData(0);
    const totalSeconds = Math.floor(data.length / sr);
    if (totalSeconds <= 1) return fallback;

    const perSecRms: number[] = [];
    let silentSecs = 0;
    let maxRms = 0;
    let minRms = 1;
    let rmsSum = 0;

    for (let sec = 0; sec < totalSeconds; sec += 1) {
      const start = sec * sr;
      const end = Math.min(data.length, start + sr);
      const step = Math.max(1, Math.floor((end - start) / 200));
      let sumSq = 0;
      let n = 0;
      for (let i = start; i < end; i += step) {
        const s = data[i];
        sumSq += s * s;
        n += 1;
      }
      const rms = n > 0 ? Math.sqrt(sumSq / n) : 0;
      perSecRms.push(rms);
      rmsSum += rms;
      if (rms < 0.015) silentSecs += 1;
      if (rms > maxRms) maxRms = rms;
      if (rms < minRms) minRms = rms;
    }

    const avgRms = rmsSum / totalSeconds;
    const silenceRatio = silentSecs / totalSeconds;
    const dynamicRange = Math.max(0, Math.min(1, maxRms - minRms));

    // Slide 35-second window for peak contiguous energy
    const winSize = Math.min(35, totalSeconds);
    let winSum = 0;
    for (let i = 0; i < winSize; i += 1) winSum += perSecRms[i];
    let bestSum = winSum;
    let bestStart = 0;

    for (let i = winSize; i < totalSeconds; i += 1) {
      winSum += perSecRms[i] - perSecRms[i - winSize];
      if (winSum > bestSum) {
        bestSum = winSum;
        bestStart = i - winSize + 1;
      }
    }

    return {
      rms_energy: Number(avgRms.toFixed(4)),
      dynamic_range: Number(dynamicRange.toFixed(4)),
      silence_ratio: Number(silenceRatio.toFixed(4)),
      vocal_density: Number(Math.max(0, 1 - silenceRatio).toFixed(4)),
      peak_start_sec: bestStart,
      peak_end_sec: Math.min(totalSeconds, bestStart + 35),
    };
  } catch {
    return fallback;
  }
}
