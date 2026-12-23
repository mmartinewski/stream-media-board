import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface VideoDimensions {
  width: number;
  height: number;
}

export async function probeVideoDimensions(
  ffprobeExe: string,
  filePath: string,
): Promise<VideoDimensions> {
  const { stdout } = await execFileAsync(ffprobeExe, [
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-show_entries',
    'stream=width,height',
    '-of',
    'csv=p=0:s=x',
    filePath,
  ]);
  const line = stdout.trim().split('\n')[0] ?? '';
  const [widthRaw, heightRaw] = line.split('x');
  const width = Number(widthRaw);
  const height = Number(heightRaw);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error(`ffprobe returned invalid dimensions: "${stdout}"`);
  }
  return { width, height };
}

function parseFrameRate(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const [numRaw, denRaw] = value.split('/');
  const numerator = Number(numRaw);
  const denominator = denRaw == null ? 1 : Number(denRaw);
  if (
    !Number.isFinite(numerator) ||
    !Number.isFinite(denominator) ||
    numerator <= 0 ||
    denominator <= 0
  ) {
    return null;
  }
  const fps = numerator / denominator;
  if (!Number.isFinite(fps) || fps < 1 || fps > 240) return null;
  return fps;
}

export interface VideoFrameInfo {
  frameRate: number;
  /** Exact video-track frame count when the container reports it. */
  frameCount: number | null;
}

/** Frame rate and frame count used by the client for frame stepping. */
export async function probeVideoFrameInfo(
  ffprobeExe: string,
  filePath: string,
): Promise<VideoFrameInfo | null> {
  const { stdout } = await execFileAsync(ffprobeExe, [
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-show_entries',
    'stream=avg_frame_rate,r_frame_rate,nb_frames,duration',
    '-of',
    'json',
    filePath,
  ]);
  const parsed = JSON.parse(stdout) as {
    streams?: Array<{
      avg_frame_rate?: unknown;
      r_frame_rate?: unknown;
      nb_frames?: unknown;
      duration?: unknown;
    }>;
  };
  const stream = parsed.streams?.[0];
  if (!stream) return null;
  const frameRate =
    parseFrameRate(stream.avg_frame_rate) ?? parseFrameRate(stream.r_frame_rate);
  if (frameRate == null) return null;

  const nbFrames = Number(stream.nb_frames);
  if (Number.isFinite(nbFrames) && nbFrames >= 1) {
    return { frameRate, frameCount: Math.round(nbFrames) };
  }

  // Some containers omit nb_frames. The video stream duration is still more
  // reliable than the container duration, which may be extended by audio.
  const streamDuration = Number(stream.duration);
  if (Number.isFinite(streamDuration) && streamDuration > 0) {
    return { frameRate, frameCount: Math.max(1, Math.round(streamDuration * frameRate)) };
  }
  return { frameRate, frameCount: null };
}

export async function probeDurationSeconds(
  ffprobeExe: string,
  filePath: string,
): Promise<number> {
  const { stdout } = await execFileAsync(ffprobeExe, [
    '-v',
    'error',
    '-show_entries',
    'format=duration',
    '-of',
    'default=noprint_wrappers=1:nokey=1',
    filePath,
  ]);
  const value = Number(stdout.trim());
  if (!Number.isFinite(value)) {
    throw new Error(`ffprobe returned an invalid duration: "${stdout}"`);
  }
  return value;
}
