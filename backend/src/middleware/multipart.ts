import multer from 'multer';

const ONE_MB = 1024 * 1024;

/**
 * Multipart configuration used by `POST /api/clips` and `PUT /api/clips/:id`.
 * 1 MB limit per section 4.4. Only the thumbnail is a file; the rest is text.
 */
export const clipMultipart = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: ONE_MB,
    files: 1,
    fields: 20,
  },
});

const TWO_MB = 2 * 1024 * 1024;

/** Checklist group/item thumbnails (<= 1 MB). */
export const todoThumbMultipart = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: ONE_MB,
    files: 1,
    fields: 4,
  },
});

/** Checklist background image (<= 2 MB). */
export const todoBackgroundMultipart = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: TWO_MB,
    files: 1,
    fields: 4,
  },
});

/** Reward/Power-up icons generated client-side (28/56/112 PNG, <= 2 MB each). */
export const commandIconsMultipart = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: TWO_MB,
    files: 3,
    fields: 4,
  },
});

const TEN_MB = 10 * 1024 * 1024;

/** Content panel background image (<= 10 MB). */
export const contentBackgroundMultipart = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: TEN_MB,
    files: 1,
    fields: 4,
  },
});

const FIVE_MB = 5 * 1024 * 1024;

/** Notification cue custom sound upload (<= 5 MB). */
export const cueSoundMultipart = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: FIVE_MB,
    files: 1,
    fields: 4,
  },
});

const FIFTY_MB = 50 * 1024 * 1024;

/** Imported GIF/image upload (<= 50 MB). */
export const mediaGifImportMultipart = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: FIFTY_MB,
    files: 1,
    fields: 8,
  },
});
