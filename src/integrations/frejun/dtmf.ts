const ROW_FREQS = [697, 770, 852, 941] as const;
const COL_FREQS = [1209, 1336, 1477] as const;
const KEYPAD: readonly (readonly string[])[] = [
  ["1", "2", "3"],
  ["4", "5", "6"],
  ["7", "8", "9"],
  ["*", "0", "#"],
];

function goertzelPower(samples: Int16Array, offset: number, length: number, targetFreq: number, sampleRate: number): number {
  const k = (length * targetFreq) / sampleRate;
  const omega = (2 * Math.PI * k) / length;
  const coeff = 2 * Math.cos(omega);
  let q0 = 0;
  let q1 = 0;
  let q2 = 0;
  for (let i = 0; i < length; i++) {
    const sample = (samples[offset + i] ?? 0) / 32768;
    q0 = coeff * q1 - q2 + sample;
    q2 = q1;
    q1 = q0;
  }
  return q1 * q1 + q2 * q2 - q1 * q2 * coeff;
}

/**
 * Detects a single DTMF digit in a PCM16 mono buffer using Goertzel filters
 * over 40ms windows. Returns the first strong digit found, or null.
 */
export function detectDtmfInPcm16(pcmBuffer: Buffer, sampleRate: number): string | null {
  const totalSamples = Math.floor(pcmBuffer.length / 2);
  const windowSize = Math.floor(sampleRate * 0.04); // 40ms window
  if (totalSamples < windowSize) return null;

  const samples = new Int16Array(pcmBuffer.buffer, pcmBuffer.byteOffset, totalSamples);
  const step = Math.floor(windowSize / 2);

  for (let offset = 0; offset + windowSize <= totalSamples; offset += step) {
    let energy = 0;
    for (let i = 0; i < windowSize; i++) {
      const s = (samples[offset + i] ?? 0) / 32768;
      energy += s * s;
    }
    const rms = Math.sqrt(energy / windowSize);
    if (rms < 0.008) continue; // ignore silence / quiet line hiss

    let bestRow = -1;
    let bestRowPower = 0;
    let secondRowPower = 0;
    for (let r = 0; r < ROW_FREQS.length; r++) {
      const freq = ROW_FREQS[r] ?? 0;
      const p = goertzelPower(samples, offset, windowSize, freq, sampleRate);
      if (p > bestRowPower) {
        secondRowPower = bestRowPower;
        bestRowPower = p;
        bestRow = r;
      } else if (p > secondRowPower) {
        secondRowPower = p;
      }
    }

    let bestCol = -1;
    let bestColPower = 0;
    let secondColPower = 0;
    for (let c = 0; c < COL_FREQS.length; c++) {
      const freq = COL_FREQS[c] ?? 0;
      const p = goertzelPower(samples, offset, windowSize, freq, sampleRate);
      if (p > bestColPower) {
        secondColPower = bestColPower;
        bestColPower = p;
        bestCol = c;
      } else if (p > secondColPower) {
        secondColPower = p;
      }
    }

    const totalFramePower = (energy * windowSize) / 2;
    const dtmfSum = bestRowPower + bestColPower;
    const minTone = Math.min(bestRowPower, bestColPower);
    const maxTone = Math.max(bestRowPower, bestColPower);

    if (
      bestRow >= 0 &&
      bestCol >= 0 &&
      minTone > 0 &&
      maxTone / minTone < 12 &&
      bestRowPower > secondRowPower * 2.0 &&
      bestColPower > secondColPower * 2.0 &&
      dtmfSum >= totalFramePower * 0.15
    ) {
      return KEYPAD[bestRow]?.[bestCol] ?? null;
    }
  }

  return null;
}
