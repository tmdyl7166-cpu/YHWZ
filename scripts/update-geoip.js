'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const SOURCE = 'https://raw.githubusercontent.com/P3TERX/GeoLite.mmdb/2de9597fb088c087846e0210c1019fc811180538/GeoLite2-Country.mmdb';
const EXPECTED_SIZE = 3434397;
const EXPECTED_GIT_BLOB_SHA1 = '8bb04b91941a08050766e09959ba683a83c64aff';
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
const TARGET = process.env.GEOIP_COUNTRY_DB
  ? path.resolve(process.env.GEOIP_COUNTRY_DB)
  : path.join(DATA_DIR, 'GeoLite2-Country.mmdb');

async function main() {
  const response = await fetch(SOURCE, { signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error(`GeoIP download failed with HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length !== EXPECTED_SIZE) throw new Error(`Unexpected GeoIP database size: ${bytes.length}`);

  const gitHeader = Buffer.from(`blob ${bytes.length}\0`);
  const gitBlobSha1 = crypto.createHash('sha1').update(gitHeader).update(bytes).digest('hex');
  if (gitBlobSha1 !== EXPECTED_GIT_BLOB_SHA1) throw new Error('GeoIP database checksum does not match the pinned GitHub version');

  const maxmind = require('maxmind');
  const reader = new maxmind.Reader(bytes);
  if (!String(reader.metadata.databaseType || '').startsWith('GeoLite2-Country')) {
    throw new Error('Downloaded file is not a GeoLite2-Country database');
  }

  fs.mkdirSync(path.dirname(TARGET), { recursive: true });
  const temporary = `${TARGET}.tmp`;
  fs.writeFileSync(temporary, bytes, { mode: 0o600 });
  fs.renameSync(temporary, TARGET);
  console.info(`Installed local GeoLite2 country database at ${TARGET}`);
  console.info('Data: MaxMind, Inc. GeoLite2; distributed under the GeoLite2 EULA and CC BY-SA 4.0.');
  console.info('Source mirror: P3TERX/GeoLite.mmdb; update the pinned commit and checksum to refresh it.');
}

main().catch((error) => {
  console.error('[geoip:update] failed:', error.message);
  process.exitCode = 1;
});
