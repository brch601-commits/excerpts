/**
 * Collision-resistant local ids for media file names and editor blocks.
 * No crypto dependency needed: these only have to be unique on one phone.
 */
let counter = 0;

export function uid(prefix = ''): string {
  counter = (counter + 1) % 1_000_000;
  const time = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}${time}-${rand}-${counter.toString(36)}`;
}
