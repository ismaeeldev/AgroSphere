// Module 14.6 restore helper. Usage: BACKUP_ENCRYPTION_KEY=<base64> npx tsx scripts/ops/backup-restore-decrypt.mts <file.dump.enc> <manifest.json> <out.dump>
// Verifies manifest sha256 of the ciphertext, decrypts, verifies plaintext sha256, writes the .dump for pg_restore.
import { readFile, writeFile } from "node:fs/promises";
import { decryptBackup, parseKey, sha256Hex } from "../../lib/backup/crypto";

const [enc, manifestPath, out] = process.argv.slice(2);
if (!enc || !manifestPath || !out) { console.error("usage: backup-restore-decrypt <file.dump.enc> <manifest.json> <out.dump>"); process.exit(2); }
const blob = await readFile(enc);
const m = JSON.parse(await readFile(manifestPath, "utf8")) as { sha256: string; plaintextSha256: string };
if (sha256Hex(blob) !== m.sha256) { console.error("FAIL: ciphertext sha256 does not match manifest"); process.exit(1); }
const plain = decryptBackup(blob, parseKey(process.env.BACKUP_ENCRYPTION_KEY));
if (sha256Hex(plain) !== m.plaintextSha256) { console.error("FAIL: plaintext sha256 does not match manifest"); process.exit(1); }
await writeFile(out, plain);
console.log(`OK: wrote ${out} (${plain.length} bytes). Next: pg_restore --no-owner --clean --if-exists -d "<target url>" ${out}`);
