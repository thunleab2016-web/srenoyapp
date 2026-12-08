// AI-guided ID Card Portrait Studio Engine
// Uses Gemini Vision facial/shoulder landmarks to standardize a full-face portrait into
// official Cambodian ID Card format (3:4 ratio, clean studio blue background, tailored white collared shirt)
// while preserving 100% of the person's authentic facial identity.

export interface IdPhotoFaceBox {
  x: number; // 0..1000
  y: number; // 0..1000
  width: number; // 0..1000
  height: number; // 0..1000
}

export interface IdPhotoAnalysis {
  hasFullFace: boolean;
  faceCount: number;
  hasWhiteShirt: boolean;
  hasBlueBackground: boolean;
  compliant: boolean;
  faceBox: IdPhotoFaceBox;
  chinY: number;
  neckCenterX: number;
  shoulderY: number;
  shoulderSpan: number;
  detectedGender: 'male' | 'female' | 'unknown';
  reasonKh: string;
}

export type OutfitStyle = 'white_shirt' | 'white_blouse' | 'white_shirt_tie' | 'suit_white_shirt_tie';
export type BlueBackdropShade = 'classic_blue' | 'royal_blue';

/**
 * Default centered 3:4 portrait landmark preset so users can optionally run the
 * ID Studio outfit & blue backdrop generator directly without requiring remote AI verification.
 */
export function createDefaultIdPhotoAnalysis(
  detectedGender: 'male' | 'female' | 'unknown' = 'unknown'
): IdPhotoAnalysis {
  return {
    hasFullFace: true,
    faceCount: 1,
    hasWhiteShirt: false,
    hasBlueBackground: false,
    compliant: true,
    faceBox: { x: 250, y: 115, width: 500, height: 430 },
    chinY: 545,
    neckCenterX: 500,
    shoulderY: 635,
    shoulderSpan: 760,
    detectedGender,
    reasonKh: '',
  };
}

export interface StudioStandardizeOptions {
  analysis: IdPhotoAnalysis;
  outfitStyle: OutfitStyle;
  backdropShade: BlueBackdropShade;
  collarOffsetY?: number; // -24 .. +24 px fine adjustment
  bgTolerance?: number; // 28 .. 65 color distance threshold
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('មិនអាចផ្ទុករូបភាពដើមបានទេ'));
    img.src = src;
  });
}

function colorDist(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  // Perceptual weighted Euclidean RGB distance
  const rm = (r1 + r2) * 0.5;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(((2 + rm / 256) * dr * dr) + 4 * dg * dg + ((2 + (255 - rm) / 256) * db * db));
}

function isLikelySkin(r: number, g: number, b: number): boolean {
  // Broad skin tone guard so border matting never eats into ears, cheeks, or neck
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  return (
    r > 70 &&
    g > 35 &&
    b > 20 &&
    r > g &&
    r > b &&
    maxC - minC > 14 &&
    Math.abs(r - g) > 10 &&
    r - b > 15
  );
}

/**
 * Crops any photo or live camera frame into a clean 3:4 portrait ID card data URL (480x640 JPEG).
 */
export function cropToIdPortraitDataUrl(
  source: HTMLVideoElement | HTMLImageElement,
  naturalW: number,
  naturalH: number,
  mirrorX = false,
  targetW = 480,
  targetH = 640
): string {
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context unavailable');

  const targetRatio = targetW / targetH; // 0.75
  const srcRatio = naturalW / naturalH;

  let sx = 0;
  let sy = 0;
  let sw = naturalW;
  let sh = naturalH;

  if (srcRatio > targetRatio) {
    sw = naturalH * targetRatio;
    sx = (naturalW - sw) / 2;
  } else {
    sh = naturalW / targetRatio;
    sy = Math.max(0, (naturalH - sh) * 0.35); // slightly favor upper head area
  }

  ctx.save();
  if (mirrorX) {
    ctx.translate(targetW, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, targetW, targetH);
  ctx.restore();

  return canvas.toDataURL('image/jpeg', 0.88);
}

/**
 * Draws a tailored, studio-shaded Cambodian formal white collared shirt onto the 480x640 ID canvas.
 */
function drawTailoredWhiteShirt(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  neckX: number,
  collarTopY: number,
  headW: number,
  style: OutfitStyle
): void {
  const shoulderW = Math.min(w * 0.96, Math.max(w * 0.76, headW * 2.15));
  const halfShoulder = shoulderW / 2;
  const neckHalf = Math.max(24, Math.min(46, headW * 0.255));
  const collarBaseY = collarTopY + Math.max(26, headW * 0.19);
  const shoulderDropY = collarTopY + Math.max(38, headW * 0.26);

  ctx.save();

  // 1. Main white torso + shoulders silhouette
  ctx.beginPath();
  ctx.moveTo(neckX - neckHalf - 8, collarTopY - 4);
  ctx.quadraticCurveTo(neckX - halfShoulder * 0.52, collarTopY + 14, neckX - halfShoulder, shoulderDropY + 12);
  ctx.quadraticCurveTo(neckX - halfShoulder - 18, h * 0.84, neckX - halfShoulder - 28, h + 10);
  ctx.lineTo(neckX + halfShoulder + 28, h + 10);
  ctx.quadraticCurveTo(neckX + halfShoulder + 18, h * 0.84, neckX + halfShoulder, shoulderDropY + 12);
  ctx.quadraticCurveTo(neckX + halfShoulder * 0.52, collarTopY + 14, neckX + neckHalf + 8, collarTopY - 4);
  // Inner neck V opening
  ctx.quadraticCurveTo(neckX, collarBaseY + (style === 'white_blouse' ? 20 : 12), neckX - neckHalf - 8, collarTopY - 4);
  ctx.closePath();

  // Soft studio lighting gradient across white fabric
  const shirtGrad = ctx.createLinearGradient(neckX - halfShoulder, collarTopY, neckX + halfShoulder, h);
  shirtGrad.addColorStop(0, '#eef3f9');
  shirtGrad.addColorStop(0.22, '#ffffff');
  shirtGrad.addColorStop(0.55, '#fafcff');
  shirtGrad.addColorStop(0.84, '#edf2f8');
  shirtGrad.addColorStop(1, '#dfe7f1');
  ctx.fillStyle = shirtGrad;
  ctx.fill();

  // Subtle fabric outer edge definition against blue backdrop
  ctx.strokeStyle = 'rgba(20, 48, 92, 0.22)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // 2. Soft shoulder creases & collarbone studio shading (clipped to shirt)
  ctx.save();
  ctx.clip();

  // Left & right subtle sleeve seam shadows
  const leftSeamX = neckX - halfShoulder * 0.66;
  const rightSeamX = neckX + halfShoulder * 0.66;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.26)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(leftSeamX, shoulderDropY - 6);
  ctx.quadraticCurveTo(leftSeamX - 10, h * 0.85, leftSeamX - 16, h + 4);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(rightSeamX, shoulderDropY - 6);
  ctx.quadraticCurveTo(rightSeamX + 10, h * 0.85, rightSeamX + 16, h + 4);
  ctx.stroke();

  // Subtle center button placket
  const placketW = 18;
  const placketTop = collarBaseY + (style === 'white_blouse' ? 14 : 6);
  const placketGrad = ctx.createLinearGradient(neckX - placketW / 2, 0, neckX + placketW / 2, 0);
  placketGrad.addColorStop(0, 'rgba(148, 163, 184, 0.14)');
  placketGrad.addColorStop(0.25, 'rgba(255, 255, 255, 0.7)');
  placketGrad.addColorStop(0.85, 'rgba(226, 232, 240, 0.25)');
  placketGrad.addColorStop(1, 'rgba(148, 163, 184, 0.24)');
  ctx.fillStyle = placketGrad;
  ctx.fillRect(neckX - placketW / 2, placketTop, placketW, h - placketTop + 4);

  // Subtle placket stitching lines
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.34)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(neckX - placketW / 2, placketTop);
  ctx.lineTo(neckX - placketW / 2, h);
  ctx.moveTo(neckX + placketW / 2, placketTop);
  ctx.lineTo(neckX + placketW / 2, h);
  ctx.stroke();

  const hasTie = style === 'white_shirt_tie' || style === 'suit_white_shirt_tie';
  const hasSuitJacket = style === 'suit_white_shirt_tie';

  // Optional neat formal navy tie (for white_shirt_tie & suit_white_shirt_tie)
  if (hasTie) {
    const knotTop = collarBaseY - 4;
    const knotH = 22;
    const tieGrad = ctx.createLinearGradient(neckX - 18, knotTop, neckX + 18, h);
    if (hasSuitJacket) {
      // Deep formal burgundy-navy executive silk tie for suit jacket
      tieGrad.addColorStop(0, '#1e3a8a');
      tieGrad.addColorStop(0.45, '#172554');
      tieGrad.addColorStop(1, '#0c1638');
    } else {
      tieGrad.addColorStop(0, '#1e3a6d');
      tieGrad.addColorStop(0.5, '#152c54');
      tieGrad.addColorStop(1, '#0f2140');
    }

    // Tie blade
    ctx.beginPath();
    ctx.moveTo(neckX - 9, knotTop + knotH - 2);
    ctx.lineTo(neckX + 9, knotTop + knotH - 2);
    ctx.lineTo(neckX + 19, h + 4);
    ctx.lineTo(neckX - 19, h + 4);
    ctx.closePath();
    ctx.fillStyle = tieGrad;
    ctx.fill();

    // Subtle diagonal silk highlight stripes on tie
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 2;
    for (let y = knotTop + 34; y < h; y += 22) {
      ctx.beginPath();
      ctx.moveTo(neckX - 18, y + 10);
      ctx.lineTo(neckX + 18, y - 6);
      ctx.stroke();
    }

    // Tie knot
    ctx.beginPath();
    ctx.moveTo(neckX - 13, knotTop);
    ctx.lineTo(neckX + 13, knotTop);
    ctx.lineTo(neckX + 9, knotTop + knotH);
    ctx.lineTo(neckX - 9, knotTop + knotH);
    ctx.closePath();
    ctx.fillStyle = hasSuitJacket ? '#1d377d' : '#193362';
    ctx.fill();
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.38)';
    ctx.lineWidth = 1;
    ctx.stroke();
  } else {
    // Neat white pearl buttons along placket
    const firstBtnY = placketTop + 26;
    for (let by = firstBtnY; by < h - 10; by += 42) {
      ctx.beginPath();
      ctx.arc(neckX, by, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = '#f8fafc';
      ctx.fill();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.65)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(neckX - 1.2, by, 0.8, 0, Math.PI * 2);
      ctx.arc(neckX + 1.2, by, 0.8, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(148, 163, 184, 0.65)';
      ctx.fill();
    }
  }

  // Soft shadow cast directly beneath collars onto chest
  const chestShadow = ctx.createRadialGradient(neckX, collarBaseY + 12, 8, neckX, collarBaseY + 26, neckHalf * 2.2);
  chestShadow.addColorStop(0, 'rgba(30, 41, 59, 0.14)');
  chestShadow.addColorStop(1, 'rgba(30, 41, 59, 0)');
  ctx.fillStyle = chestShadow;
  ctx.fillRect(neckX - halfShoulder, collarTopY, shoulderW, 85);

  ctx.restore(); // end shirt clip

  // 3. Left & Right Structured White Collar Lapels
  const lapelDrop = style === 'white_blouse' ? 42 : 48;
  const lapelSpread = style === 'white_blouse' ? neckHalf + 26 : neckHalf + 22;

  const drawCollarWing = (dir: -1 | 1) => {
    ctx.save();
    ctx.shadowColor = 'rgba(15, 23, 42, 0.16)';
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 3;

    ctx.beginPath();
    // Start at neck inner side
    ctx.moveTo(neckX + dir * (neckHalf + 6), collarTopY - 8);
    // Curve along outer collar edge
    ctx.quadraticCurveTo(
      neckX + dir * (neckHalf + 18),
      collarTopY + 6,
      neckX + dir * lapelSpread,
      collarBaseY + (style === 'white_blouse' ? 16 : 20)
    );
    // Collar point / tip
    ctx.quadraticCurveTo(
      neckX + dir * (lapelSpread * 0.68),
      collarBaseY + lapelDrop * 0.62,
      neckX + dir * (hasTie ? 11 : 7),
      collarBaseY + (style === 'white_blouse' ? 18 : 10)
    );
    // Back up along inner collar band toward neck
    ctx.quadraticCurveTo(
      neckX + dir * (neckHalf * 0.72),
      collarTopY + 12,
      neckX + dir * (neckHalf + 6),
      collarTopY - 8
    );
    ctx.closePath();

    const cGrad = ctx.createLinearGradient(
      neckX,
      collarTopY - 8,
      neckX + dir * lapelSpread,
      collarBaseY + 26
    );
    cGrad.addColorStop(0, '#f1f5f9');
    cGrad.addColorStop(0.38, '#ffffff');
    cGrad.addColorStop(1, '#f4f7fb');
    ctx.fillStyle = cGrad;
    ctx.fill();

    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
    ctx.lineWidth = 1.25;
    ctx.stroke();
    ctx.restore();
  };

  drawCollarWing(-1);
  drawCollarWing(1);

  // 4. Tailored Formal Dark Blazer / Suit Jacket (អាវធំ ក្រៅអាវសខាងក្នុង ពាក់ក្រវ៉ាត់ក)
  if (hasSuitJacket) {
    const suitHalfShoulder = Math.min(w * 0.495, halfShoulder + 12);
    const vBottomY = Math.min(h + 12, collarBaseY + Math.max(150, (h - collarBaseY) * 0.96));
    const drawSuitSide = (dir: -1 | 1) => {
      ctx.save();
      // Main blazer side body + shoulder silhouette
      ctx.beginPath();
      ctx.moveTo(neckX + dir * (neckHalf + 10), collarTopY - 6);
      ctx.quadraticCurveTo(
        neckX + dir * (suitHalfShoulder * 0.56),
        collarTopY + 10,
        neckX + dir * suitHalfShoulder,
        shoulderDropY + 8
      );
      ctx.quadraticCurveTo(
        neckX + dir * (suitHalfShoulder + 20),
        h * 0.84,
        neckX + dir * (suitHalfShoulder + 32),
        h + 12
      );
      ctx.lineTo(neckX + dir * 2, h + 12);
      ctx.lineTo(neckX + dir * 2, vBottomY);
      // Clean executive V opening revealing white inner shirt + tie
      ctx.quadraticCurveTo(
        neckX + dir * (neckHalf * 0.82),
        collarBaseY + (vBottomY - collarBaseY) * 0.52,
        neckX + dir * (neckHalf + 10),
        collarTopY - 6
      );
      ctx.closePath();

      const suitGrad = ctx.createLinearGradient(
        neckX,
        collarTopY,
        neckX + dir * suitHalfShoulder,
        h
      );
      suitGrad.addColorStop(0, '#1e293b');
      suitGrad.addColorStop(0.32, '#172033');
      suitGrad.addColorStop(0.7, '#111827');
      suitGrad.addColorStop(1, '#0b1120');
      ctx.fillStyle = suitGrad;
      ctx.fill();

      // Subtle shoulder seam & fabric contour highlight
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
      ctx.lineWidth = 1.3;
      ctx.stroke();

      // Sleeve seam on outer arm
      ctx.beginPath();
      const armSeamX = neckX + dir * (suitHalfShoulder * 0.72);
      ctx.moveTo(armSeamX, shoulderDropY + 4);
      ctx.quadraticCurveTo(armSeamX + dir * 10, h * 0.84, armSeamX + dir * 14, h + 6);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Structured notched suit lapel
      ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetX = dir * 2;
      ctx.shadowOffsetY = 3;

      ctx.beginPath();
      ctx.moveTo(neckX + dir * (neckHalf + 10), collarTopY - 6);
      // Upper collar roll
      ctx.lineTo(neckX + dir * (neckHalf + 30), collarTopY + 12);
      // Lapel notch indentation
      ctx.lineTo(neckX + dir * (neckHalf + 24), collarBaseY + 18);
      ctx.lineTo(neckX + dir * (neckHalf + 48), collarBaseY + 34);
      // Sweeping lapel belly down to center V
      ctx.quadraticCurveTo(
        neckX + dir * (neckHalf + 34),
        collarBaseY + 95,
        neckX + dir * 6,
        vBottomY
      );
      // Inner roll line back up to collar
      ctx.quadraticCurveTo(
        neckX + dir * (neckHalf * 0.86),
        collarBaseY + (vBottomY - collarBaseY) * 0.48,
        neckX + dir * (neckHalf + 10),
        collarTopY - 6
      );
      ctx.closePath();

      const lapelGrad = ctx.createLinearGradient(
        neckX + dir * (neckHalf + 6),
        collarTopY,
        neckX + dir * (neckHalf + 50),
        vBottomY
      );
      lapelGrad.addColorStop(0, '#273449');
      lapelGrad.addColorStop(0.5, '#1b2538');
      lapelGrad.addColorStop(1, '#121a2b');
      ctx.fillStyle = lapelGrad;
      ctx.fill();

      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.24)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Left chest welt pocket detail (wearer's left = right side of portrait, dir === 1)
      if (dir === 1 && collarBaseY + 105 < h - 14) {
        const px = neckX + suitHalfShoulder * 0.42;
        const py = collarBaseY + 96;
        ctx.beginPath();
        ctx.moveTo(px - 22, py + 3);
        ctx.lineTo(px + 22, py - 3);
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.22)';
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }

      ctx.restore();
    };

    drawSuitSide(-1);
    drawSuitSide(1);
  }

  ctx.restore();
}

/**
 * Generates an official 3:4 Cambodian ID card portrait (480x640) with:
 *  - Authentic face & hair preserved 100% from original photo
 *  - Official studio blue backdrop replacing original background
 *  - Tailored formal white collared shirt aligned using Gemini Vision landmarks
 */
export async function generateStandardizedIdPhoto(
  sourceDataUrl: string,
  options: StudioStandardizeOptions
): Promise<string> {
  const { analysis, outfitStyle, backdropShade, collarOffsetY = 0, bgTolerance = 44 } = options;
  if (!analysis.hasFullFace) {
    throw new Error('រូបភាពមិនមានផ្ទៃមុខពេញលេញទេ មិនអាចកែសម្រួលដោយ AI បានឡើយ!');
  }

  const img = await loadImage(sourceDataUrl);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;

  const outW = 480;
  const outH = 640;

  // Convert normalized 0..1000 Gemini landmarks to source pixel coords
  const fbX = (analysis.faceBox.x / 1000) * srcW;
  const fbY = (analysis.faceBox.y / 1000) * srcH;
  const fbW = Math.max(40, (analysis.faceBox.width / 1000) * srcW);
  const fbH = Math.max(50, (analysis.faceBox.height / 1000) * srcH);
  const headCenterX = fbX + fbW / 2;
  const srcChinY = Math.max(fbY + fbH * 0.72, (analysis.chinY / 1000) * srcH);
  const srcNeckX = (analysis.neckCenterX / 1000) * srcW;
  const srcShoulderY = (analysis.shoulderY / 1000) * srcH;

  // Compute ideal official 3:4 ID scale: head height ~ 44% of output height (~280px)
  const desiredHeadH = outH * 0.43;
  const rawScale = desiredHeadH / fbH;
  // Clamp scale so we don't distort extremely close/far photos
  const minScale = Math.max(outW / srcW, outH / srcH) * 0.82;
  const maxScale = Math.max(minScale * 2.4, 3.2);
  const scale = Math.min(maxScale, Math.max(minScale, rawScale));

  const desiredHeadTopY = outH * 0.115;
  const drawW = srcW * scale;
  const drawH = srcH * scale;
  const offsetX = outW / 2 - ((headCenterX * 0.6 + srcNeckX * 0.4) * scale);
  const offsetY = desiredHeadTopY - fbY * scale;

  // Step 1: Draw aligned source portrait onto working canvas
  const fgCanvas = document.createElement('canvas');
  fgCanvas.width = outW;
  fgCanvas.height = outH;
  const fgCtx = fgCanvas.getContext('2d', { willReadFrequently: true });
  if (!fgCtx) throw new Error('Canvas unavailable');

  fgCtx.imageSmoothingEnabled = true;
  fgCtx.imageSmoothingQuality = 'high';
  fgCtx.drawImage(img, offsetX, offsetY, drawW, drawH);

  // Mapped landmark positions on the 480x640 canvas
  const mappedHeadCx = headCenterX * scale + offsetX;
  const mappedHeadTopY = fbY * scale + offsetY;
  const mappedHeadW = fbW * scale;
  const mappedHeadH = fbH * scale;
  const mappedHeadCy = mappedHeadTopY + mappedHeadH * 0.52;
  const mappedChinY = srcChinY * scale + offsetY;
  const mappedNeckX = Math.min(outW * 0.62, Math.max(outW * 0.38, srcNeckX * scale + offsetX));
  const rawCollarY = Math.max(
    mappedChinY + mappedHeadH * 0.13,
    Math.min(outH * 0.74, srcShoulderY * scale + offsetY)
  );
  const collarTopY = Math.min(outH * 0.78, Math.max(mappedChinY + 14, rawCollarY + collarOffsetY));

  // Step 2: Border-seeded AI-landmark-protected background matting
  const imgData = fgCtx.getImageData(0, 0, outW, outH);
  const data = imgData.data;

  // Protected interior face + hair core ellipse & neck rectangle (never erased)
  const coreRx = mappedHeadW * 0.42;
  const coreRy = mappedHeadH * 0.44;
  const neckGuardHalfW = mappedHeadW * 0.23;

  const isInsideProtectedCore = (px: number, py: number): boolean => {
    // Inner face/hair ellipse
    const dx = (px - mappedHeadCx) / coreRx;
    const dy = (py - mappedHeadCy) / coreRy;
    if (dx * dx + dy * dy <= 1.0) return true;
    // Neck column between chin and collar
    if (
      py >= mappedHeadCy &&
      py <= collarTopY + 18 &&
      Math.abs(px - mappedNeckX) <= neckGuardHalfW
    ) {
      return true;
    }
    return false;
  };

  // Sample background palette from top, left, right borders (outside protected core)
  const bgSamples: Array<[number, number, number]> = [];
  const pushSample = (x: number, y: number) => {
    if (x < 0 || x >= outW || y < 0 || y >= outH) return;
    if (isInsideProtectedCore(x, y)) return;
    const idx = (y * outW + x) * 4;
    if (data[idx + 3] < 20) return;
    bgSamples.push([data[idx], data[idx + 1], data[idx + 2]]);
  };
  for (let x = 2; x < outW - 2; x += 14) {
    pushSample(x, 3);
    pushSample(x, 12);
  }
  for (let y = 12; y < Math.min(outH - 10, Math.round(collarTopY + 30)); y += 14) {
    pushSample(3, y);
    pushSample(12, y);
    pushSample(outW - 4, y);
    pushSample(outW - 13, y);
  }

  // Deduplicate background samples into compact color clusters (~12–24 representative swatches)
  const bgSwatches: Array<[number, number, number]> = [];
  for (const s of bgSamples) {
    const close = bgSwatches.some((sw) => colorDist(s[0], s[1], s[2], sw[0], sw[1], sw[2]) < 26);
    if (!close) {
      bgSwatches.push(s);
      if (bgSwatches.length >= 24) break;
    }
  }

  const totalPixels = outW * outH;
  const bgMask = new Uint8Array(totalPixels); // 1 = background, 0 = foreground
  const visited = new Uint8Array(totalPixels);
  const queue = new Int32Array(totalPixels);
  let qHead = 0;
  let qTail = 0;

  const enqueueIfBg = (x: number, y: number) => {
    if (x < 0 || x >= outW || y < 0 || y >= outH) return;
    const p = y * outW + x;
    if (visited[p]) return;
    if (isInsideProtectedCore(x, y)) return;
    const idx = p * 4;
    // Out-of-bounds transparent border pixels (if zoomed out) are automatically background
    if (data[idx + 3] < 25) {
      visited[p] = 1;
      bgMask[p] = 1;
      queue[qTail++] = p;
      return;
    }
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    // Protect skin pixels near face/neck
    const nearHead =
      Math.abs(x - mappedHeadCx) < mappedHeadW * 0.72 &&
      y >= mappedHeadTopY - 20 &&
      y <= collarTopY + 24;
    if (nearHead && isLikelySkin(r, g, b)) return;

    let minDist = 9999;
    for (let i = 0; i < bgSwatches.length; i++) {
      const sw = bgSwatches[i];
      const d = colorDist(r, g, b, sw[0], sw[1], sw[2]);
      if (d < minDist) minDist = d;
    }

    // Tighter tolerance near hair/head boundary so dark hair is preserved cleanly
    const effectiveTol = nearHead ? bgTolerance * 0.92 : bgTolerance * 1.18;
    if (minDist <= effectiveTol) {
      visited[p] = 1;
      bgMask[p] = 1;
      queue[qTail++] = p;
    }
  };

  // Seed flood fill from all 4 outer edges (mostly top, left, right, and lower corners)
  for (let x = 0; x < outW; x++) {
    enqueueIfBg(x, 0);
    enqueueIfBg(x, 1);
  }
  for (let y = 0; y < outH; y++) {
    enqueueIfBg(0, y);
    enqueueIfBg(outW - 1, y);
  }

  // BFS flood fill with neighbor similarity check (stops cleanly at strong hair/body edges)
  while (qHead < qTail) {
    const p = queue[qHead++];
    const px = p % outW;
    const py = (p - px) / outW;
    const baseIdx = p * 4;
    const br = data[baseIdx];
    const bg = data[baseIdx + 1];
    const bb = data[baseIdx + 2];

    const neighbors = [
      [px - 1, py],
      [px + 1, py],
      [px, py - 1],
      [px, py + 1],
    ];

    for (let n = 0; n < 4; n++) {
      const nx = neighbors[n][0];
      const ny = neighbors[n][1];
      if (nx < 0 || nx >= outW || ny < 0 || ny >= outH) continue;
      const np = ny * outW + nx;
      if (visited[np]) continue;
      if (isInsideProtectedCore(nx, ny)) continue;

      const nIdx = np * 4;
      if (data[nIdx + 3] < 25) {
        visited[np] = 1;
        bgMask[np] = 1;
        queue[qTail++] = np;
        continue;
      }

      const nr = data[nIdx];
      const ng = data[nIdx + 1];
      const nb = data[nIdx + 2];

      const nearHead =
        Math.abs(nx - mappedHeadCx) < mappedHeadW * 0.72 &&
        ny >= mappedHeadTopY - 24 &&
        ny <= collarTopY + 20;
      if (nearHead && isLikelySkin(nr, ng, nb)) continue;

      // Neighbor local smoothness OR close match to sampled backdrop swatch
      const localDiff = colorDist(br, bg, bb, nr, ng, nb);
      let swatchDist = 9999;
      for (let i = 0; i < bgSwatches.length; i++) {
        const sw = bgSwatches[i];
        const d = colorDist(nr, ng, nb, sw[0], sw[1], sw[2]);
        if (d < swatchDist) swatchDist = d;
      }

      const swatchLimit = nearHead ? bgTolerance * 0.9 : bgTolerance * 1.15;
      const localLimit = nearHead ? 26 : 36;
      if (swatchDist <= swatchLimit || (localDiff <= localLimit && swatchDist <= swatchLimit * 1.55)) {
        visited[np] = 1;
        bgMask[np] = 1;
        queue[qTail++] = np;
      }
    }
  }

  // Also clear any leftover non-shirt clothing/background below the collar line outside neck
  const clearBelowY = Math.round(collarTopY + 12);
  for (let y = clearBelowY; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const p = y * outW + x;
      // Keep central V-neck skin slightly below collarTopY so collar laps smoothly over real neck
      const inNeckV = y < collarTopY + 34 && Math.abs(x - mappedNeckX) < mappedHeadW * 0.22;
      if (!inNeckV) {
        bgMask[p] = 1;
      }
    }
  }

  // Feather mask edge smoothly (3x3 box blur on alpha around foreground boundary)
  const alphaFloat = new Float32Array(totalPixels);
  for (let i = 0; i < totalPixels; i++) {
    alphaFloat[i] = bgMask[i] ? 0 : 1;
  }

  const smoothAlpha = new Float32Array(totalPixels);
  for (let y = 1; y < outH - 1; y++) {
    for (let x = 1; x < outW - 1; x++) {
      const p = y * outW + x;
      let sum = 0;
      sum += alphaFloat[p - outW - 1] + alphaFloat[p - outW] + alphaFloat[p - outW + 1];
      sum += alphaFloat[p - 1] + alphaFloat[p] * 2 + alphaFloat[p + 1];
      sum += alphaFloat[p + outW - 1] + alphaFloat[p + outW] + alphaFloat[p + outW + 1];
      smoothAlpha[p] = sum / 10;
    }
  }

  // Apply feathered alpha & subtle studio exposure polish to foreground
  for (let i = 0; i < totalPixels; i++) {
    const idx = i * 4;
    const origA = data[idx + 3] / 255;
    data[idx + 3] = Math.round(origA * smoothAlpha[i] * 255);
  }
  fgCtx.putImageData(imgData, 0, 0);

  // Step 3: Compose final studio portrait canvas
  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const ctx = outCanvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  // 3A. Official Cambodian ID Card Studio Blue Background (subtle radial studio illumination)
  const bgGrad = ctx.createRadialGradient(
    outW * 0.5,
    outH * 0.36,
    outW * 0.08,
    outW * 0.5,
    outH * 0.45,
    outH * 0.72
  );
  if (backdropShade === 'royal_blue') {
    bgGrad.addColorStop(0, '#1d5eb8');
    bgGrad.addColorStop(0.55, '#154a99');
    bgGrad.addColorStop(1, '#0e3778');
  } else {
    bgGrad.addColorStop(0, '#2782e6');
    bgGrad.addColorStop(0.58, '#1b69c9');
    bgGrad.addColorStop(1, '#1453a8');
  }
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, outW, outH);

  // 3B. Draw real matted head, hair, face, and neck
  ctx.drawImage(fgCanvas, 0, 0);

  // 3C. Draw tailored formal white collared shirt over shoulders & collar line
  drawTailoredWhiteShirt(ctx, outW, outH, mappedNeckX, collarTopY, mappedHeadW, outfitStyle);

  return outCanvas.toDataURL('image/jpeg', 0.9);
}
