'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const IMAGE_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg', 'image/avif': 'avif' };
const VIDEO_EXT = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'video/x-msvideo': 'avi' };
const MAX_IMAGE = 12 * 1024 * 1024;
const MAX_VIDEO = 300 * 1024 * 1024;
const MAX_PACKAGE = 500 * 1024 * 1024;

function extFor(mime, filename) {
  if (IMAGE_EXT[mime] || VIDEO_EXT[mime]) return IMAGE_EXT[mime] || VIDEO_EXT[mime];
  const fromName = path.extname(filename || '').toLowerCase().replace('.', '');
  const allowed = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg', 'avif', 'mp4', 'webm', 'mov', 'apk', 'exe', 'msi'];
  return allowed.includes(fromName) ? (fromName === 'jpeg' ? 'jpg' : fromName) : '';
}

function kindFor(mime, ext) {
  if (['apk', 'exe', 'msi'].includes(ext)) return 'package';
  if ((mime || '').startsWith('video/')) return 'video';
  if ((mime || '').startsWith('image/')) return 'image';
  if (['mp4', 'webm', 'mov'].includes(ext)) return 'video';
  return 'image';
}

/**
 * Streaming multipart/form-data parser.
 * Writes file parts straight to disk, keeps text fields in memory.
 */
class MultipartParser {
  constructor(boundary, opts) {
    this.boundary = Buffer.from('\r\n--' + boundary);
    this.buf = Buffer.from('\r\n');
    this.state = 'preamble';
    this.fields = {};
    this.files = [];
    this.total = 0;
    this.limit = opts.limit;
    this.uploadDir = opts.uploadDir;
    this.maxFileSize = opts.maxFileSize;
    this.prefix = opts.prefix || '';
    this.allowPackages = Boolean(opts.allowPackages);
    this.finished = false;
    this.error = null;
    this.current = null;
  }

  feed(chunk) {
    if (this.finished) return;
    this.total += chunk.length;
    if (this.total > this.limit) { this.error = '请求体超过大小限制'; this.cleanup(); return; }
    this.buf = Buffer.concat([this.buf, chunk]);
    this._drain();
  }

  _drain() {
    let guard = 0;
    while (!this.finished && guard++ < 10000) {
      if (this.state === 'preamble' || this.state === 'between') {
        const idx = this.buf.indexOf(this.boundary);
        if (idx < 0) {
          if (this.buf.length > this.boundary.length) this.buf = this.buf.slice(this.buf.length - this.boundary.length);
          return;
        }
        const after = idx + this.boundary.length;
        if (this.buf.length < after + 2) { this.buf = this.buf.slice(idx); return; }
        const mark = this.buf.slice(after, after + 2).toString();
        this.buf = this.buf.slice(after + 2);
        if (mark === '--') { this._finish(); return; }
        if (mark !== '\r\n') { this.buf = this.buf.slice(1); continue; }
        this.state = 'headers';
      } else if (this.state === 'headers') {
        const idx = this.buf.indexOf('\r\n\r\n');
        if (idx < 0) {
          if (this.buf.length > 64 * 1024) { this.error = '分段头部过大'; this.cleanup(); }
          return;
        }
        const head = this.buf.slice(0, idx).toString('utf8');
        this.buf = this.buf.slice(idx + 4);
        this._startPart(head);
      } else if (this.state === 'body') {
        const idx = this.buf.indexOf(this.boundary);
        if (idx < 0) {
          const keep = this.boundary.length - 1;
          if (this.buf.length > keep) {
            const out = this.buf.slice(0, this.buf.length - keep);
            this.buf = this.buf.slice(this.buf.length - keep);
            this._writeBody(out);
          }
          return;
        }
        const out = this.buf.slice(0, idx);
        this.buf = this.buf.slice(idx);
        this._writeBody(out);
        this._endPart();
        this.state = 'between';
      }
    }
  }

  _startPart(head) {
    const nameMatch = /name="([^"]*)"/i.exec(head);
    const fileMatch = /filename="([^"]*)"/i.exec(head);
    const typeMatch = /content-type:\s*([^\r\n]+)/i.exec(head);
    const name = nameMatch ? nameMatch[1] : '';
    const filename = fileMatch ? fileMatch[1] : null;
    if (filename !== null) {
      const mime = typeMatch ? typeMatch[1].trim() : '';
      const ext = extFor(mime, filename);
      if (!ext) {
        this.error = `不支持的文件类型：${mime || path.extname(filename)}`;
        this.cleanup();
        return;
      }
      if (['apk', 'exe', 'msi'].includes(ext) && !this.allowPackages) {
        this.error = '安装包只能通过软件下载管理上传';
        this.cleanup();
        return;
      }
      const kind = kindFor(mime, ext);
      const cap = kind === 'package' ? Math.min(this.maxFileSize, MAX_PACKAGE)
        : kind === 'video' ? Math.min(this.maxFileSize, MAX_VIDEO) : Math.min(this.maxFileSize, MAX_IMAGE);
      const stored = `${this.prefix}${Date.now().toString(36)}-${crypto.randomBytes(6).toString('hex')}.${ext}`;
      const full = path.join(this.uploadDir, stored);
      const fd = fs.openSync(full, 'w');
      this.current = { name, filename, mime, ext, kind, stored, full, fd, size: 0, cap, tooBig: false };
    } else {
      this.current = { name, field: true, chunks: [] };
    }
    this.state = 'body';
  }

  _writeBody(buf) {
    if (!this.current || buf.length === 0) return;
    if (this.current.field) { this.current.chunks.push(buf); return; }
    this.current.size += buf.length;
    if (this.current.size > this.current.cap) {
      this.current.tooBig = true;
      return;
    }
    fs.writeSync(this.current.fd, buf);
  }

  _endPart() {
    const cur = this.current;
    this.current = null;
    if (!cur) return;
    if (cur.field) {
      this.fields[cur.name] = Buffer.concat(cur.chunks).toString('utf8');
      return;
    }
    try { fs.closeSync(cur.fd); } catch (_) { /* ignore */ }
    if (cur.tooBig) {
      try { fs.unlinkSync(cur.full); } catch (_) { /* ignore */ }
      this.error = `文件超过大小限制：${cur.filename}`;
      return;
    }
    this.files.push({ field: cur.name, filename: cur.filename, mime: cur.mime, kind: cur.kind, stored: cur.stored, path: `/uploads/${cur.stored}`, size: cur.size });
  }

  _finish() {
    this.finished = true;
    // trailing part may not have hit _endPart if body ended exactly at boundary
    this.buf = Buffer.alloc(0);
  }

  cleanup() {
    this.finished = true;
    if (this.current && !this.current.field && this.current.fd) {
      try { fs.closeSync(this.current.fd); } catch (_) { /* ignore */ }
      try { fs.unlinkSync(this.current.full); } catch (_) { /* ignore */ }
      this.current = null;
    }
  }

  end() {
    if (!this.finished) {
      if (!this.error) this.error = '表单数据不完整';
      this.cleanup();
    }
    if (this.current && this.current.field) this._endPart();
    return { fields: this.fields, files: this.files, error: this.error };
  }
}

module.exports = { MultipartParser, MAX_IMAGE, MAX_VIDEO, MAX_PACKAGE };