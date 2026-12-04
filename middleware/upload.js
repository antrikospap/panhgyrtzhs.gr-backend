import multer from 'multer';
import { EventImageRules } from '../config/constants.js';
import { AppError } from './errorHandler.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: EventImageRules.MAX_FILE_SIZE_BYTES,
    files: 1,
  },
  fileFilter: (req, file, cb) => {
    if (!EventImageRules.ALLOWED_MIME_TYPES.includes(file.mimetype)) {
      return cb(new AppError('Only JPEG, PNG, and WebP images are supported.', 400, 'INVALID_IMAGE'));
    }
    return cb(null, true);
  },
});

const singleUpload = upload.single('image');

/**
 * Parses a single uploaded image file from the `image` multipart/form-data field into `req.file`
 * (in memory), mapping Multer errors into AppErrors for the centralized error handler.
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
export function uploadSingleEventImage(req, res, next) {
  singleUpload(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return next(new AppError('Image file is too large (maximum 5 MB).', 413, 'PAYLOAD_TOO_LARGE'));
      }
      return next(new AppError('Upload a single image file in the "image" field.', 400, 'VALIDATION_ERROR'));
    }
    return next(err);
  });
}
