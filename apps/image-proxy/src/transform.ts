import sharp, { type Metadata, type SharpOptions } from 'sharp';
import { HttpError } from './errors.js';
import type { Config } from './config.js';
import type { OutputFormat, TransformParams } from './params.js';

const CONTENT_TYPES: Record<OutputFormat, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
  gif: 'image/gif',
};

export interface TransformedImage {
  data: Buffer;
  contentType: string;
}

/** Maps Sharp's metadata().format to one of our output formats. */
function detectSourceFormat(meta: Metadata): OutputFormat {
  // Sharp reports AVIF as 'heif' (with compression 'av1'); without this it
  // would fall through to the jpeg default and silently transcode AVIF->JPEG.
  if (meta.format === 'heif' && meta.compression === 'av1') return 'avif';
  if (meta.format && meta.format in CONTENT_TYPES) return meta.format as OutputFormat;
  return 'jpeg';
}

export async function transformImage(
  input: Buffer,
  params: TransformParams,
  cfg: Config,
): Promise<TransformedImage> {
  const sharpOpts: SharpOptions = { limitInputPixels: cfg.maxInputPixels };
  let img = sharp(input, { ...sharpOpts, animated: true });

  let meta: Metadata;
  try {
    meta = await img.metadata();
  } catch (err) {
    // sharp enforces limitInputPixels itself (across all frames) and throws
    // before the explicit check below can run: same answer, 413.
    if (err instanceof Error && /pixel limit/i.test(err.message)) {
      throw new HttpError(413, 'source image has too many pixels');
    }
    throw new HttpError(502, 'upstream returned an unreadable image');
  }

  // Opened with `animated: true`, `height` is already every frame stacked
  // (pageHeight × pages): multiplying by pages again counted each frame
  // `pages` times and rejected ordinary animated GIFs.
  const frameHeight = meta.pageHeight ?? meta.height ?? 0;
  const totalPixels = (meta.width ?? 0) * frameHeight * (meta.pages ?? 1);
  if (totalPixels > cfg.maxInputPixels) {
    throw new HttpError(413, 'source image has too many pixels');
  }

  const sourceFormat = detectSourceFormat(meta);
  const outFormat = params.format ?? sourceFormat;
  const isJpeg = outFormat === 'jpeg';

  // Animation survives only into gif/webp; for stills-only output formats,
  // reload without `animated` so the first frame is used instead of failing.
  const isAnimated = (meta.pages ?? 1) > 1;
  if (isAnimated && outFormat !== 'gif' && outFormat !== 'webp') {
    img = sharp(input, sharpOpts);
  }

  img.timeout({ seconds: cfg.transformTimeoutSeconds }); // bound worst-case CPU per request
  img.rotate(); // apply EXIF orientation, then strip it
  img.keepIccProfile(); // preserve colour (e.g. Display P3) while stripping other metadata

  if (params.width !== undefined || params.height !== undefined) {
    // Padding colour: white for JPEG (no alpha), transparent otherwise, so
    // fit=contain never letterboxes with opaque black.
    const background = isJpeg
      ? { r: 255, g: 255, b: 255 }
      : { r: 0, g: 0, b: 0, alpha: 0 };

    let { width, height } = params;
    // For cover/fill with both dimensions, cap to the source ratio ourselves so
    // an undersized source yields a smaller image of the REQUESTED aspect ratio
    // rather than an off-ratio crop (which withoutEnlargement would produce).
    if ((params.fit === 'cover' || params.fit === 'fill') && width !== undefined && height !== undefined) {
      let srcW = meta.width ?? 0;
      let srcH = meta.height ?? 0;
      if ((meta.orientation ?? 1) >= 5) [srcW, srcH] = [srcH, srcW];
      if (srcW > 0 && srcH > 0) {
        const scale = Math.min(1, srcW / width, srcH / height);
        if (scale < 1) {
          width = Math.max(1, Math.round(width * scale));
          height = Math.max(1, Math.round(height * scale));
        }
      }
    }

    img.resize({ width, height, fit: params.fit, background, withoutEnlargement: true });
  }

  // JPEG has no alpha; flatten transparency onto white so it does not composite
  // to black at encode time.
  if (isJpeg && meta.hasAlpha) {
    img.flatten({ background: { r: 255, g: 255, b: 255 } });
  }

  const quality =
    params.quality ?? (outFormat === 'avif' ? cfg.defaultAvifQuality : cfg.defaultQuality);

  switch (outFormat) {
    case 'jpeg':
      img.jpeg({ quality, mozjpeg: true });
      break;
    case 'webp':
      img.webp({ quality });
      break;
    case 'avif':
      img.avif({ quality });
      break;
    case 'png':
      // png quality implies palette quantization; only apply when asked for
      img.png(params.quality !== undefined ? { quality: params.quality } : {});
      break;
    case 'gif':
      // gif() has no quality option; map q onto the palette size so a caller's
      // q actually affects output (and distinct q values are not identical bytes).
      img.gif(params.quality !== undefined ? { colours: Math.max(2, Math.round((params.quality / 100) * 256)) } : {});
      break;
  }

  let data: Buffer;
  try {
    data = await img.toBuffer();
  } catch (err) {
    console.error('sharp processing failed:', err);
    throw new HttpError(500, 'image processing failed');
  }

  return { data, contentType: CONTENT_TYPES[outFormat] };
}
