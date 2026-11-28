import * as fs from 'fs';
import * as path from 'path';
import * as zlib from 'zlib';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const uploadedLogoPath =
  'C:/Users/colch/.gemini/antigravity/brain/a5130109-35ee-4846-a694-1e63fe658b8e/.user_uploaded/media_1795873696749_389fbaed.png';

const publicDir = path.resolve(__dirname, '../apps/web/public');
const brandDir = path.join(publicDir, 'brand');
const iconsDir = path.join(publicDir, 'icons');

fs.mkdirSync(brandDir, { recursive: true });
fs.mkdirSync(iconsDir, { recursive: true });

if (fs.existsSync(uploadedLogoPath)) {
  fs.copyFileSync(uploadedLogoPath, path.join(brandDir, 'logo-full.png'));
  console.log('Logo adjunto copiado a apps/web/public/brand/logo-full.png');
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcVal = crc32(Buffer.concat([typeBuf, data]));
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crcVal, 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

/**
 * Genera el icono PNG del símbolo "b" con la bolita dorada sobre fondo marfil (#FAF9F5),
 * dejando margen de seguridad amplio (>20% safe zone) para que Android adaptive/maskable
 * icons jamás recorten el símbolo.
 */
function renderBrandSymbolPng(size, maskable = false) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  const cx = size / 2;
  const cy = size / 2;
  const scale = size / 512;

  // Geometría del símbolo "b" con margen amplio dentro del lienzo 512x512
  const ringCx = 266 * scale;
  const ringCy = 294 * scale;
  const ringOuterR = 112 * scale;
  const ringInnerR = 62 * scale;
  const ballR = 54 * scale;

  // Tallo vertical izquierdo de la "b"
  const stemX = 179 * scale;
  const stemTopY = 128 * scale;
  const stemBottomY = 294 * scale;
  const stemRadius = 25 * scale;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      const idx = rowStart + 1 + x * 4;
      const dx = x - cx;
      const dy = y - cy;

      // Fondo marfil cálido (#FAF9F5)
      let r = 250;
      let g = 249;
      let b = 245;
      let a = 255;

      if (!maskable) {
        const cornerRadius = 108 * scale;
        const qx = Math.abs(dx) - (cx - cornerRadius);
        const qy = Math.abs(dy) - (cy - cornerRadius);
        if (qx > 0 && qy > 0 && Math.sqrt(qx * qx + qy * qy) > cornerRadius) {
          a = 0;
        }
      }

      if (a > 0) {
        const distRing = Math.sqrt(
          (x - ringCx) * (x - ringCx) + (y - ringCy) * (y - ringCy),
        );

        // Distancia al segmento vertical del tallo de la "b"
        const clampedY = Math.max(stemTopY, Math.min(stemBottomY, y));
        const distStem = Math.sqrt(
          (x - stemX) * (x - stemX) + (y - clampedY) * (y - clampedY),
        );

        const inGreenRing =
          distRing <= ringOuterR && distRing >= ringInnerR;
        const inGreenStem = distStem <= stemRadius;

        if (distRing <= ballR) {
          // Bolita dorada (#F2B44C) con volumen 3D suave
          const normX = (x - (ringCx - 14 * scale)) / ballR;
          const normY = (y - (ringCy - 16 * scale)) / ballR;
          const highlight = Math.max(
            0,
            1 - Math.sqrt(normX * normX + normY * normY),
          );
          r = Math.min(255, Math.round(234 + highlight * 21));
          g = Math.min(255, Math.round(168 + highlight * 55));
          b = Math.min(255, Math.round(62 + highlight * 75));
        } else if (inGreenRing || inGreenStem) {
          // Cuerpo verde menta 3D (#28C77F -> #19A463)
          const lightFactor = Math.max(
            0,
            1 - (x - 140 * scale) / (260 * scale),
          );
          r = Math.round(24 + lightFactor * 26);
          g = Math.round(168 + lightFactor * 42);
          b = Math.round(104 + lightFactor * 30);
        }
      }

      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = a;
    }
  }

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idatData = zlib.deflateSync(raw);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idatData),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

fs.writeFileSync(
  path.join(iconsDir, 'icon-192.png'),
  renderBrandSymbolPng(192, false),
);
fs.writeFileSync(
  path.join(iconsDir, 'icon-512.png'),
  renderBrandSymbolPng(512, false),
);
fs.writeFileSync(
  path.join(iconsDir, 'icon-maskable-512.png'),
  renderBrandSymbolPng(512, true),
);
console.log('Iconos PWA en modo claro con margen seguro generados.');
