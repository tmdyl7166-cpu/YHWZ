'use strict';
const crypto = require('node:crypto');

const ROLES = {
  super: {
    label: '超级管理员',
    read: ['dashboard', 'pages', 'columns', 'banners', 'media', 'links', 'components', 'forms', 'members', 'visitors', 'analytics', 'notifications', 'sessions', 'publish', 'admins', 'settings', 'audit'],
    write: ['pages', 'columns', 'banners', 'media', 'links', 'components', 'forms', 'members', 'visitors', 'analytics', 'notifications', 'sessions', 'publish', 'admins', 'settings']
  },
  editor: {
    label: '内容编辑',
    read: ['dashboard', 'pages', 'columns', 'banners', 'media', 'links', 'components', 'forms', 'members', 'device_info', 'visitors', 'analytics', 'notifications', 'publish', 'audit'],
    write: ['pages', 'columns', 'banners', 'media', 'links', 'components', 'forms', 'members', 'device_info', 'publish']
  },
  viewer: {
    label: '只读查看',
    read: ['dashboard', 'pages', 'columns', 'banners', 'media', 'links', 'components', 'forms', 'members', 'device_info', 'visitors', 'analytics', 'notifications', 'publish', 'audit'],
    write: []
  },
  security: {
    label: '安全运营',
    read: ['dashboard', 'analytics', 'notifications', 'members', 'device_info', 'sessions', 'audit'],
    write: ['analytics', 'notifications', 'sessions']
  },
  analyst: {
    label: '数据分析',
    read: ['dashboard', 'analytics', 'notifications', 'device_info'],
    write: []
  }
};

const PERMISSIONS = ROLES;
const MODULES = [
  { key: 'dashboard', label: '工作台', icon: '◧' },
  { key: 'pages', label: '页面管理', icon: '▤' },
  { key: 'columns', label: '栏目管理', icon: '☰' },
  { key: 'banners', label: '首页 Banner', icon: '▭' },
  { key: 'media', label: '图片 / 视频', icon: '▣' },
  { key: 'links', label: '链接管理', icon: '↗' },
  { key: 'components', label: '组件管理', icon: '◇' },
  { key: 'forms', label: '表单 / 留言', icon: '✉' },
  { key: 'members', label: '会员管理', icon: '☺' },
  { key: 'device_info', label: '信息查看', icon: '◈' },
  { key: 'visitors', label: '访问记录', icon: '◉' },
  { key: 'analytics', label: '行为分析', icon: '⌁' },
  { key: 'notifications', label: '告警通知', icon: '♢' },
  { key: 'publish', label: '发布与回滚', icon: '⤴' },
  { key: 'admins', label: '管理员', icon: '⚇' },
  { key: 'settings', label: '系统设置', icon: '⚙' },
  { key: 'audit', label: '操作日志', icon: '◷' }
];
const MODULE_KEYS = new Set(MODULES.map((module) => module.key));

function permissionsFor(admin) {
  if (!admin || !ROLES[admin.role]) return { read: [], write: [] };
  if (admin.role === 'super') return { read: MODULES.map((module) => module.key), write: MODULES.map((module) => module.key) };
  if (admin.permissions_json == null || admin.permissions_json === '') {
    return { read: [...ROLES[admin.role].read], write: [...ROLES[admin.role].write] };
  }
  try {
    const stored = JSON.parse(admin.permissions_json);
    const read = Array.isArray(stored.read) ? [...new Set(stored.read.filter((key) => MODULE_KEYS.has(key)))] : [];
    const write = Array.isArray(stored.write)
      ? [...new Set(stored.write.filter((key) => MODULE_KEYS.has(key) && read.includes(key)))]
      : [];
    return {
      read: read.filter((key) => key !== 'admins'),
      write: write.filter((key) => key !== 'admins')
    };
  } catch (_) {
    return { read: [], write: [] };
  }
}

function normalizePermissions(input, role) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('权限配置格式无效');
  }
  const normalize = (list) => {
    if (!Array.isArray(list) || list.some((key) => typeof key !== 'string' || !MODULE_KEYS.has(key))) {
      throw new Error('权限模块无效');
    }
    return [...new Set(list)];
  };
  const read = normalize(input.read);
  const write = normalize(input.write);
  if (write.some((key) => !read.includes(key))) throw new Error('有管理权限的模块必须同时拥有查看权限');
  if (role !== 'super' && (read.includes('admins') || write.includes('admins'))) {
    throw new Error('只有超级管理员可以拥有管理员管理权限');
  }
  return { read, write };
}

function hashPassword(password, salt) {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), s, 64).toString('hex');
  return { hash, salt: s };
}

function verifyPassword(password, hash, salt) {
  const calc = crypto.scryptSync(String(password), salt, 64);
  const target = Buffer.from(hash, 'hex');
  if (target.length !== calc.length) return false;
  return crypto.timingSafeEqual(calc, target);
}

function tokenHash(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function can(admin, moduleKey, mode = 'read') {
  if (!admin || !admin.role) return false;
  const permissions = permissionsFor(admin);
  const list = mode === 'write' ? permissions.write : permissions.read;
  return list.includes(moduleKey);
}

module.exports = { ROLES, PERMISSIONS, MODULES, permissionsFor, normalizePermissions, hashPassword, verifyPassword, tokenHash, can };