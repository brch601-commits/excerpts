#!/usr/bin/env node
/**
 * Generates an Excerpts cloud-backup activation code.
 *
 *   node tools/make-activation-code.js            → valid for 3 months from today
 *   node tools/make-activation-code.js 6          → valid for 6 months
 *   node tools/make-activation-code.js 2027-03-31 → valid until that date
 *
 * The secret comes from src/config/premium.json — change it before you sell
 * codes, and keep that file private (it is compiled into the APK, so treat the
 * scheme as "good enough for a small app", not as DRM).
 */
const crypto = require('crypto');
const path = require('path');

const config = require(path.join(__dirname, '..', 'src', 'config', 'premium.json'));

function pad(n) {
  return n < 10 ? `0${n}` : `${n}`;
}

function expiryFromArg(arg) {
  const today = new Date();
  if (arg && /^\d{4}-\d{2}-\d{2}$/.test(arg)) return arg;
  const months = arg ? parseInt(arg, 10) : config.months || 3;
  if (!Number.isFinite(months) || months <= 0) throw new Error('Pass a number of months or a YYYY-MM-DD date.');
  const d = new Date(today.getFullYear(), today.getMonth() + months, today.getDate());
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const expires = expiryFromArg(process.argv[2]);
const expiryDigits = expires.replace(/-/g, '');
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
let nonce = '';
for (let i = 0; i < 4; i += 1) nonce += alphabet[crypto.randomInt(alphabet.length)];
const sig = crypto
  .createHash('sha256')
  .update(`${config.licenseSecret}|${expiryDigits}|${nonce}`)
  .digest('hex')
  .slice(0, 8)
  .toUpperCase();

console.log(`EXC-${expiryDigits}-${nonce}-${sig}`);
console.log(`(cloud backup active until ${expires})`);
