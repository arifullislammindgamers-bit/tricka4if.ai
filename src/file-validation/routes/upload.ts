import Fastify from 'fastify';
import multipart from '@fastify/multipart';
import {
  defaultDomPurifySvgSanitizer,
  extractNormalizedExtension,
  generateServerStorageId,
  SIZE_LIMITS,
  validateBackendFileBuffer,
} from '../file-validation';

const app = Fastify({
  logger: true,
});

// Enforce hard transport body ceiling at Fastify / multipart level before buffering
app.register(multipart, {
  limits: {
    fileSize: SIZE_LIMITS.VIDEO_BYTES, // 50 MB hard ceiling
    files: 1,
  },
});

app.post('/api/upload', async (request, reply) => {
  const part = await request.file();
  if (!part) {
    return reply.code(400).send({ error: 'No multipart file provided' });
  }

  let buffer: ArrayBuffer;
  try {
    const nodeBuf = await part.toBuffer();
    buffer = nodeBuf.buffer.slice(
      nodeBuf.byteOffset,
      nodeBuf.byteOffset + nodeBuf.byteLength
    ) as ArrayBuffer;
  } catch {
    return reply.code(413).send({ error: 'Uploaded file exceeds size limit' });
  }

  const validation = await validateBackendFileBuffer(buffer, {
    filename: part.filename,
    claimedMimeType: part.mimetype,
    svgSanitizer: defaultDomPurifySvgSanitizer,
  });

  if (!validation.valid) {
    return reply.code(415).send({
      error: 'File validation failed',
      reason: validation.reason,
      detectedType: validation.detectedType,
    });
  }

  // Generate opaque server-side storage key (never trust client filename for storage path)
  const ext = extractNormalizedExtension(validation.normalizedFilename);
  const storageId = generateServerStorageId(ext);

  const payloadToStore =
    validation.detectedType === 'image/svg+xml' && validation.sanitizedSvg
      ? Buffer.from(validation.sanitizedSvg, 'utf8')
      : Buffer.from(buffer);

  // Save payloadToStore to isolated object storage under key `uploads/${storageId}`
  // with Content-Type: application/octet-stream (or safe type) and Content-Disposition: attachment
  return reply.code(200).send({
    ok: true,
    storageId,
    displayName: validation.normalizedFilename,
    detectedType: validation.detectedType,
    sizeBytes: payloadToStore.byteLength,
  });
});

export default app;
