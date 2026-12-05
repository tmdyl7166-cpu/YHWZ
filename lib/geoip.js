'use strict';

const fs = require('node:fs');
const path = require('node:path');

let reader = null;
let maxmindLibrary = null;
let status = { ready: false, message: 'GeoIP 数据库尚未加载' };

function initialize(dataDir) {
  const databasePath = process.env.GEOIP_COUNTRY_DB
    ? path.resolve(process.env.GEOIP_COUNTRY_DB)
    : path.join(dataDir, 'GeoLite2-Country.mmdb');

  if (!fs.existsSync(databasePath)) {
    status = { ready: false, message: '未找到本地国家数据库；请运行 npm run geoip:update' };
    console.warn(`[geoip] ${status.message}`);
    return;
  }

  try {
    maxmindLibrary = require('maxmind');
    reader = new maxmindLibrary.Reader(fs.readFileSync(databasePath));
    if (!String(reader.metadata.databaseType || '').startsWith('GeoLite2-Country')) {
      reader = null;
      throw new Error('数据库类型不是 GeoLite2-Country');
    }
    status = { ready: true, message: '本地国家数据库已加载' };
    console.info(`[geoip] loaded local country database: ${databasePath}`);
  } catch (error) {
    reader = null;
    status = { ready: false, message: `本地国家数据库加载失败：${error.message}` };
    console.error(`[geoip] ${status.message}`);
  }
}

function lookup(ip) {
  if (!reader || !ip) return null;
  try {
    const address = String(ip).replace(/^::ffff:/i, '');
    if (!maxmindLibrary.validate(address)) return null;
    const result = reader.get(address);
    const country = result && (result.country || result.registered_country);
    const code = country && country.iso_code;
    if (!code || !/^[A-Z]{2}$/.test(code)) return null;
    return { code, name: country.names && (country.names['zh-CN'] || country.names.en) || code };
  } catch (error) {
    console.warn('[geoip] country lookup failed', error.message);
    return null;
  }
}

function getStatus() {
  return { ...status };
}

module.exports = { initialize, lookup, getStatus };
