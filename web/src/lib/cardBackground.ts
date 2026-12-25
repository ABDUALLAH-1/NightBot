import { CARD_SIZE } from '@nightbot/shared';

const { WIDTH, HEIGHT } = CARD_SIZE;

/** Cuts a picture to the shape of a card, shrinks it, and returns it as base64. Throws when it is no picture. */
export async function shrinkToCard(file: Blob): Promise<string> {
  const picture = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  // Fills the whole card; what sticks out on the longer side is cut off evenly.
  const scale = Math.max(WIDTH / picture.width, HEIGHT / picture.height);
  const [width, height] = [picture.width * scale, picture.height * scale];
  const ctx = canvas.getContext('2d')!;
  // A JPEG has no transparency, which would turn black.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.drawImage(picture, (WIDTH - width) / 2, (HEIGHT - height) / 2, width, height);
  picture.close();
  return canvas.toDataURL('image/jpeg', 0.85).split(',')[1]!;
}
