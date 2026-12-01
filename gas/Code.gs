/**
 * 모두의 서식 (modu_template) — Google Apps Script 백엔드
 *
 * - DB: Google Spreadsheet (admins, templates, submissions 시트 자동 생성)
 * - 파일 저장소: Google Drive ('모두의 서식 데이터' 폴더 자동 생성)
 * - 메일 발송: MailApp / GmailApp 내장 발송
 *
 * [Script Properties (프로젝트 설정 → 스크립트 속성) 선택 설정]
 * - ADMIN_USERNAME : 최초 최고 관리자 아이디 (기본: admin)
 * - ADMIN_PASSWORD : 최초 최고 관리자 비밀번호 (기본: changeme)
 * - ADMIN_EMAIL    : 최초 최고 관리자 이메일
 * - APP_URL        : 프론트엔드(GitHub Pages) 공개 주소 (알림 메일 링크용)
 * - SPREADSHEET_ID : 기존 스프레드시트 ID (비워두면 자동 생성)
 * - ROOT_FOLDER_ID : 기존 드라이브 폴더 ID (비워두면 자동 생성)
 * - GOOGLE_CLIENT_ID / GOOGLE_API_KEY / GOOGLE_APP_ID : 구글 드라이브 선택창용
 */

const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12시간
const MAX_TEMPLATE_MB = 20;
const ROLES = ['super', 'admin'];
const FIELD_TYPES = ['text', 'textarea', 'date', 'checkbox', 'signature'];
const ALIGNS = ['left', 'center', 'right'];
const DATE_FORMATS = ['YYYY년 M월 D일', 'YYYY. MM. DD.', 'YYYY-MM-DD'];
const EXT_MAP = {
  'application/pdf': '.pdf',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
};
const DEFAULT_SETTINGS = {
  fontFamily: 'Noto Sans KR',
  fontSize: 12,
  color: '#111111',
  description: '',
  thankYou: '제출이 완료되었습니다. 감사합니다.',
  allowDownload: true,
  notifyEmails: '',
  notifyAttachPdf: true,
};

// ============================================================
// Entry points
// ============================================================

function doGet(e) {
  try {
    const p = (e && e.parameter) || {};
    const action = p.action || 'healthz';
    if (action === 'healthz') {
      return jsonOut({ ok: true, service: 'modu_template_gas' });
    }
    return handleAction(action, p);
  } catch (err) {
    return errorOut(err);
  }
}

function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) || '{}';
    let body = {};
    try {
      body = JSON.parse(raw);
    } catch (_) {
      throw httpError(400, '잘못된 JSON 요청입니다.');
    }
    const action = body.action || '';
    return handleAction(action, body);
  } catch (err) {
    return errorOut(err);
  }
}

/**
 * 최초 1회 수동 실행용 초기화 함수 (실행하지 않아도 첫 요청 시 자동 실행됩니다).
 */
function setup() {
  ensureInitialized_();
  writeLog_('INFO', 'setup', 'system', getProp_('SPREADSHEET_ID'), '수동 초기화 실행', 'OK');
  Logger.log('초기화 완료! Spreadsheet ID: ' + getProp_('SPREADSHEET_ID'));
  Logger.log('Root Folder ID: ' + getProp_('ROOT_FOLDER_ID'));
}

// ============================================================
// Router
// ============================================================

function handleAction(action, body) {
  ensureInitialized_();

  const LOGGABLE = {
    createTemplate: true,
    importDrive: true,
    updateTemplate: true,
    replaceTemplateFile: true,
    duplicateTemplate: true,
    deleteTemplate: true,
    submitForm: true,
    deleteSubmission: true,
    updateMe: true,
    updateMyPassword: true,
    sendTestMail: true,
    createUser: true,
    updateUser: true,
    deleteUser: true,
  };

  let result;
  switch (action) {
    // ---- public / auth ----
    case 'healthz':
      return jsonOut({ ok: true });
    case 'login':
      return jsonOut(apiLogin_(body));
    case 'logout': {
      const admin = readSession_(body);
      if (admin) writeLog_('INFO', 'logout', admin.username, '', '로그아웃', 'OK');
      return jsonOut({ ok: true });
    }
    case 'getForm':
      return jsonOut(apiGetForm_(body));
    case 'getFormFile':
      return jsonOut(apiGetFormFile_(body));
    case 'submitForm':
      result = apiSubmitForm_(body);
      break;
    case 'getReceiptPdf':
      return jsonOut(apiGetReceiptPdf_(body));

    // ---- admin ----
    case 'me': {
      const admin = requireAdmin_(body);
      return jsonOut(Object.assign({}, adminPublic_(admin), { mailEnabled: true }));
    }
    case 'config': {
      requireAdmin_(body);
      return jsonOut({
        google: {
          clientId: getSetting_('GOOGLE_CLIENT_ID', ''),
          apiKey: getSetting_('GOOGLE_API_KEY', ''),
          appId: getSetting_('GOOGLE_APP_ID', ''),
        },
      });
    }
    case 'listTemplates':
      return jsonOut(apiListTemplates_(requireAdmin_(body), body));
    case 'createTemplate':
      result = apiCreateTemplate_(requireAdmin_(body), body);
      break;
    case 'importDrive':
      result = apiImportDrive_(requireAdmin_(body), body);
      break;
    case 'getTemplate':
      return jsonOut(adminView_(getTemplateOr404_(body.id, requireAdmin_(body))));
    case 'getTemplateFile':
      return jsonOut(apiGetTemplateFile_(requireAdmin_(body), body));
    case 'updateTemplate':
      result = apiUpdateTemplate_(requireAdmin_(body), body);
      break;
    case 'replaceTemplateFile':
      result = apiReplaceTemplateFile_(requireAdmin_(body), body);
      break;
    case 'duplicateTemplate':
      result = apiDuplicateTemplate_(requireAdmin_(body), body);
      break;
    case 'deleteTemplate':
      result = apiDeleteTemplate_(requireAdmin_(body), body);
      break;

    // ---- submissions ----
    case 'listSubmissions':
      return jsonOut(apiListSubmissions_(requireAdmin_(body), body));
    case 'getSubmissionsCsv':
      return jsonOut(apiGetSubmissionsCsv_(requireAdmin_(body), body));
    case 'getSubmissionPdf':
      return jsonOut(apiGetSubmissionPdf_(requireAdmin_(body), body));
    case 'deleteSubmission':
      result = apiDeleteSubmission_(requireAdmin_(body), body);
      break;

    // ---- my account ----
    case 'updateMe':
      result = apiUpdateMe_(requireAdmin_(body), body);
      break;
    case 'updateMyPassword':
      result = apiUpdateMyPassword_(requireAdmin_(body), body);
      break;
    case 'sendTestMail':
      result = apiSendTestMail_(requireAdmin_(body), body);
      break;

    // ---- manage admins (super) ----
    case 'listUsers':
      requireSuper_(body);
      return jsonOut(apiListUsers_());
    case 'createUser':
      requireSuper_(body);
      result = apiCreateUser_(body);
      break;
    case 'updateUser':
      result = apiUpdateUser_(requireSuper_(body), body);
      break;
    case 'deleteUser':
      result = apiDeleteUser_(requireSuper_(body), body);
      break;

    default:
      throw httpError(404, '없는 API입니다: ' + action);
  }

  if (LOGGABLE[action]) {
    const actorObj = readSession_(body);
    const actor = actorObj ? actorObj.username : (action === 'submitForm' ? 'public' : 'unknown');
    const target = (result && (result.title || result.username || result.id || result.to)) || body.id || body.slug || '';
    writeLog_('INFO', action, actor, target, action + ' 처리 완료', 'OK');
  }
  return jsonOut(result);
}

// ============================================================
// Initialization (Spreadsheet + Drive Folders + Bootstrap Admin)
// ============================================================

function getProp_(key, fallback) {
  const v = PropertiesService.getScriptProperties().getProperty(key);
  return v !== null && v !== '' ? v : (fallback !== undefined ? fallback : '');
}

function setProp_(key, val) {
  PropertiesService.getScriptProperties().setProperty(key, String(val));
}

function getSecret_() {
  let s = getProp_('SESSION_SECRET');
  if (!s) {
    s = randomHex_(32);
    setProp_('SESSION_SECRET', s);
  }
  return s;
}

function ensureInitialized_() {
  if (
    getProp_('SPREADSHEET_ID') &&
    getProp_('FILES_FOLDER_ID') &&
    getProp_('SUBMISSIONS_FOLDER_ID') &&
    getProp_('SHEETS_VERSION') === '2'
  ) {
    return;
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    // Drive folders
    let rootId = getProp_('ROOT_FOLDER_ID');
    let rootFolder;
    if (rootId) {
      rootFolder = DriveApp.getFolderById(rootId);
    } else {
      rootFolder = DriveApp.createFolder('모두의 서식 데이터');
      rootId = rootFolder.getId();
      setProp_('ROOT_FOLDER_ID', rootId);
    }

    if (!getProp_('FILES_FOLDER_ID')) {
      const f = getOrCreateSubfolder_(rootFolder, 'files');
      setProp_('FILES_FOLDER_ID', f.getId());
    }
    if (!getProp_('SUBMISSIONS_FOLDER_ID')) {
      const f = getOrCreateSubfolder_(rootFolder, 'submissions');
      setProp_('SUBMISSIONS_FOLDER_ID', f.getId());
    }

    // Spreadsheet (use bound sheet if present, else existing ID, else create new)
    let ssId = getProp_('SPREADSHEET_ID');
    let ss;
    if (ssId) {
      ss = SpreadsheetApp.openById(ssId);
    } else {
      ss = SpreadsheetApp.getActiveSpreadsheet();
      if (!ss) {
        ss = SpreadsheetApp.create('모두의 서식 DB');
        try {
          DriveApp.getFileById(ss.getId()).moveTo(rootFolder);
        } catch (_) {}
      }
      ssId = ss.getId();
      setProp_('SPREADSHEET_ID', ssId);
    }

    ensureSheet_(ss, 'admins', [
      'id', 'username', 'name', 'email', 'password_hash', 'role', 'password_version', 'created_at', 'last_login_at',
    ]);
    ensureSheet_(ss, 'templates', [
      'id', 'title', 'slug', 'file_name', 'file_mime', 'file_id', 'fields', 'settings', 'published', 'owner_id', 'created_at', 'updated_at',
    ]);
    ensureSheet_(ss, 'submissions', [
      'id', 'template_id', 'field_values', 'pdf_file_id', 'user_agent', 'created_at',
    ]);
    ensureSheet_(ss, 'settings', [
      'key', 'value', 'description', 'updated_at',
    ]);
    ensureSheet_(ss, 'logs', [
      'timestamp', 'level', 'action', 'actor', 'target', 'detail', 'status',
    ]);

    // Remove default 'Sheet1' / '시트1' if extra
    const def = ss.getSheetByName('Sheet1') || ss.getSheetByName('시트1');
    if (def && ss.getSheets().length > 1) {
      ss.deleteSheet(def);
    }

    // Populate default settings rows if missing
    syncDefaultSettings_(ss);

    // Bootstrap super admin if empty
    const adminsSheet = ss.getSheetByName('admins');
    if (adminsSheet.getLastRow() <= 1) {
      const username = getProp_('ADMIN_USERNAME', 'admin');
      const password = getProp_('ADMIN_PASSWORD', 'changeme');
      const email = getProp_('ADMIN_EMAIL', '');
      const id = randomId_(9);
      const now = nowIso_();
      adminsSheet.appendRow([
        id, username, '최고 관리자', email, hashPassword_(password), 'super', 1, now, '',
      ]);
      writeLogToSheet_(ss, 'INFO', 'bootstrap', 'system', username, '최초 최고 관리자 계정 생성', 'OK');
    }

    setProp_('SHEETS_VERSION', '2');
  } finally {
    lock.releaseLock();
  }
}

let SETTINGS_CACHE_ = null;

function syncDefaultSettings_(ss) {
  const sh = ss.getSheetByName('settings');
  const existing = {};
  const vals = sh.getDataRange().getValues();
  for (let i = 1; i < vals.length; i++) {
    if (vals[i][0]) existing[String(vals[i][0])] = true;
  }
  const now = kstNow_();
  const defaults = [
    ['APP_URL', getProp_('APP_URL', ''), '프론트엔드(GitHub Pages) 공개 주소 (알림 메일 링크용)'],
    ['MAX_TEMPLATE_MB', getProp_('MAX_TEMPLATE_MB', String(MAX_TEMPLATE_MB)), '서식 파일 최대 업로드 용량 (MB)'],
    ['ROOT_FOLDER_ID', getProp_('ROOT_FOLDER_ID', ''), '구글 드라이브 데이터 루트 폴더 ID'],
    ['FILES_FOLDER_ID', getProp_('FILES_FOLDER_ID', ''), '원본 서식 파일 저장 폴더 ID'],
    ['SUBMISSIONS_FOLDER_ID', getProp_('SUBMISSIONS_FOLDER_ID', ''), '제출 PDF 저장 폴더 ID'],
    ['GOOGLE_CLIENT_ID', getProp_('GOOGLE_CLIENT_ID', ''), '구글 드라이브 선택창 Client ID'],
    ['GOOGLE_API_KEY', getProp_('GOOGLE_API_KEY', ''), '구글 드라이브 선택창 API Key'],
    ['GOOGLE_APP_ID', getProp_('GOOGLE_APP_ID', ''), '구글 드라이브 선택창 App ID'],
  ];
  defaults.forEach((d) => {
    if (!existing[d[0]]) {
      sh.appendRow([d[0], d[1], d[2], now]);
    }
  });
}

function getSetting_(key, fallback) {
  if (!SETTINGS_CACHE_) {
    SETTINGS_CACHE_ = {};
    try {
      const sh = getDb_().getSheetByName('settings');
      if (sh) {
        const vals = sh.getDataRange().getValues();
        for (let i = 1; i < vals.length; i++) {
          if (vals[i][0]) SETTINGS_CACHE_[String(vals[i][0])] = String(vals[i][1] || '');
        }
      }
    } catch (_) {}
  }
  const v = SETTINGS_CACHE_[key];
  if (v !== undefined && v !== '') return v;
  return getProp_(key, fallback);
}

function kstNow_() {
  return Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss');
}

function writeLogToSheet_(ss, level, action, actor, target, detail, status) {
  try {
    const sh = ss.getSheetByName('logs');
    if (!sh) return;
    sh.appendRow([
      kstNow_(),
      String(level || 'INFO'),
      String(action || ''),
      String(actor || ''),
      String(target || ''),
      String(detail || '').slice(0, 500),
      String(status || ''),
    ]);
  } catch (_) {}
}

function writeLog_(level, action, actor, target, detail, status) {
  try {
    const ssId = getProp_('SPREADSHEET_ID');
    if (!ssId) return;
    writeLogToSheet_(SpreadsheetApp.openById(ssId), level, action, actor, target, detail, status);
  } catch (_) {}
}

function getOrCreateSubfolder_(parent, name) {
  const it = parent.getFoldersByName(name);
  if (it.hasNext()) return it.next();
  return parent.createFolder(name);
}

function ensureSheet_(ss, name, headers) {
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(headers);
    sh.setFrozenRows(1);
  } else if (sh.getLastRow() === 0) {
    sh.appendRow(headers);
    sh.setFrozenRows(1);
  }
  return sh;
}

function getDb_() {
  return SpreadsheetApp.openById(getProp_('SPREADSHEET_ID'));
}

// ============================================================
// Sheet Helpers
// ============================================================

function readAllRows_(sheetName) {
  const sh = getDb_().getSheetByName(sheetName);
  const vals = sh.getDataRange().getValues();
  if (vals.length <= 1) return [];
  const headers = vals[0];
  const out = [];
  for (let i = 1; i < vals.length; i++) {
    const row = vals[i];
    if (!row[0]) continue;
    const obj = { _row: i + 1 };
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]] = row[c];
    }
    out.push(obj);
  }
  return out;
}

function findRow_(sheetName, colName, value) {
  const rows = readAllRows_(sheetName);
  const target = String(value);
  return rows.find((r) => String(r[colName]) === target) || null;
}

function updateRowByIndex_(sheetName, rowIndex, obj) {
  const sh = getDb_().getSheetByName(sheetName);
  const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  const current = sh.getRange(rowIndex, 1, 1, headers.length).getValues()[0];
  for (let c = 0; c < headers.length; c++) {
    const h = headers[c];
    if (Object.prototype.hasOwnProperty.call(obj, h)) {
      current[c] = obj[h];
    }
  }
  sh.getRange(rowIndex, 1, 1, headers.length).setValues([current]);
}

function appendRowObj_(sheetName, obj) {
  const sh = getDb_().getSheetByName(sheetName);
  const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  const row = headers.map((h) => (obj[h] !== undefined ? obj[h] : ''));
  sh.appendRow(row);
}

function deleteRowByIndex_(sheetName, rowIndex) {
  getDb_().getSheetByName(sheetName).deleteRow(rowIndex);
}

// ============================================================
// Auth & Security
// ============================================================

function hashPassword_(password) {
  const salt = randomHex_(16);
  const iter = 5000;
  const derived = pbkdf2Hex_(String(password), salt, iter);
  return 'pbkdf2$' + iter + '$' + salt + '$' + derived;
}

function verifyPassword_(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts[0] !== 'pbkdf2' || parts.length !== 4) return false;
  const iter = Number(parts[1]);
  const salt = parts[2];
  const expected = parts[3];
  if (!iter || !salt || !expected) return false;
  const actual = pbkdf2Hex_(String(password), salt, iter);
  return safeEqual_(actual, expected);
}

function pbkdf2Hex_(password, salt, iterations) {
  let acc = Utilities.computeHmacSha256Signature(salt + ':' + password, password);
  for (let i = 1; i < iterations; i++) {
    acc = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, acc);
  }
  return bytesToHex_(acc);
}

function signHmac_(value) {
  const sig = Utilities.computeHmacSha256Signature(String(value), getSecret_());
  return Utilities.base64EncodeWebSafe(sig).replace(/=+$/, '');
}

function safeEqual_(a, b) {
  const sa = String(a);
  const sb = String(b);
  if (sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

function createSessionToken_(admin) {
  const payloadObj = {
    uid: admin.id,
    pv: Number(admin.passwordVersion),
    exp: Date.now() + SESSION_TTL_MS,
  };
  const payload = Utilities.base64EncodeWebSafe(JSON.stringify(payloadObj)).replace(/=+$/, '');
  return payload + '.' + signHmac_(payload);
}

function readSession_(body) {
  const token = body && body.token ? String(body.token) : '';
  if (!token) return null;
  const dot = token.indexOf('.');
  if (dot < 0) return null;
  const payload = token.slice(0, dot);
  const mac = token.slice(dot + 1);
  if (!payload || !mac || !safeEqual_(signHmac_(payload), mac)) return null;
  let data;
  try {
    const jsonStr = Utilities.newBlob(Utilities.base64DecodeWebSafe(payload)).getDataAsString('UTF-8');
    data = JSON.parse(jsonStr);
  } catch (_) {
    return null;
  }
  if (!data || !data.exp || data.exp < Date.now()) return null;
  const row = findRow_('admins', 'id', String(data.uid));
  if (!row) return null;
  const admin = rowToAdmin_(row);
  if (Number(admin.passwordVersion) !== Number(data.pv)) return null;
  return admin;
}

function requireAdmin_(body) {
  const admin = readSession_(body);
  if (!admin) throw httpError(401, '로그인이 필요합니다.');
  return admin;
}

function requireSuper_(body) {
  const admin = requireAdmin_(body);
  if (admin.role !== 'super') throw httpError(403, '최고 관리자만 할 수 있습니다.');
  return admin;
}

function validatePassword_(pw) {
  if (typeof pw !== 'string' || pw.length < 8) return '비밀번호는 8자 이상이어야 합니다.';
  if (pw.length > 200) return '비밀번호가 너무 깁니다.';
  return null;
}

function validateUsername_(u) {
  if (typeof u !== 'string' || !/^[a-zA-Z0-9._@-]{3,40}$/.test(u)) {
    return '아이디는 영문·숫자·._@- 3~40자로 입력하세요.';
  }
  return null;
}

function receiptToken_(submissionId) {
  return signHmac_('receipt:' + submissionId).slice(0, 32);
}

function checkReceiptToken_(submissionId, token) {
  return safeEqual_(receiptToken_(submissionId), token || '');
}

// Rate limit using CacheService (per username)
function checkLoginRateLimit_(username) {
  const cache = CacheService.getScriptCache();
  const key = 'login_fail_' + String(username || '').toLowerCase();
  const count = Number(cache.get(key) || '0');
  if (count >= 10) throw httpError(429, '로그인 시도가 너무 많습니다. 15분 후 다시 시도하세요.');
}

function recordLoginFail_(username) {
  const cache = CacheService.getScriptCache();
  const key = 'login_fail_' + String(username || '').toLowerCase();
  const count = Number(cache.get(key) || '0');
  cache.put(key, String(count + 1), 15 * 60);
}

function clearLoginFail_(username) {
  const cache = CacheService.getScriptCache();
  cache.remove('login_fail_' + String(username || '').toLowerCase());
}

function apiLogin_(body) {
  const username = String(body.username || '').trim();
  const password = String(body.password || '');
  checkLoginRateLimit_(username);

  const rows = readAllRows_('admins');
  const row = rows.find((r) => String(r.username).toLowerCase() === username.toLowerCase());
  const ok = row ? verifyPassword_(password, row.password_hash) : false;
  if (!row || !ok) {
    recordLoginFail_(username);
    writeLog_('WARN', 'login', username || 'unknown', '', '로그인 실패', '401');
    throw httpError(401, '아이디 또는 비밀번호가 올바르지 않습니다.');
  }
  clearLoginFail_(username);
  updateRowByIndex_('admins', row._row, { last_login_at: nowIso_() });
  const admin = rowToAdmin_(row);
  const token = createSessionToken_(admin);
  writeLog_('INFO', 'login', admin.username, admin.role, '로그인 성공', 'OK');
  return { ok: true, token: token, user: adminPublic_(admin) };
}

// ============================================================
// Templates API
// ============================================================

function apiListTemplates_(admin, body) {
  const allTemplates = readAllRows_('templates');
  const allSubs = readAllRows_('submissions');
  const allAdmins = readAllRows_('admins');

  const subCounts = {};
  allSubs.forEach((s) => {
    subCounts[s.template_id] = (subCounts[s.template_id] || 0) + 1;
  });
  const adminNames = {};
  allAdmins.forEach((a) => {
    adminNames[a.id] = a.name || a.username;
  });

  const mineOnly = body && body.mine === '1';
  const filtered = admin.role === 'super' && !mineOnly
    ? allTemplates
    : allTemplates.filter((t) => String(t.owner_id) === String(admin.id));

  filtered.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
  return filtered.map((r) => {
    const t = rowToTemplate_(r);
    t.submissionCount = subCounts[t.id] || 0;
    t.ownerName = adminNames[t.ownerId] || '';
    return adminView_(t);
  });
}

function apiCreateTemplate_(admin, body) {
  if (!body.fileBase64) throw httpError(400, '파일을 선택하세요.');
  const bytes = Utilities.base64Decode(body.fileBase64);
  const t = createTemplateFromBytes_({
    title: body.title,
    bytes: bytes,
    originalName: body.fileName || 'document',
    owner: admin,
  });
  return adminView_(t);
}

function apiImportDrive_(admin, body) {
  const rawId = body.fileId || '';
  const url = body.url || '';
  const accessToken = body.accessToken || '';
  const title = body.title || '';

  const fileId = rawId || extractDriveId_(url);
  if (!fileId || !/^[\w-]{10,}$/.test(fileId)) {
    throw httpError(400, '올바른 구글 드라이브 파일 ID 또는 링크가 아닙니다.');
  }

  let bytes;
  let name = title || '';

  if (accessToken) {
    const headers = { Authorization: 'Bearer ' + accessToken };
    const metaRes = UrlFetchApp.fetch(
      'https://www.googleapis.com/drive/v3/files/' + fileId + '?fields=name,mimeType,size&supportsAllDrives=true',
      { headers: headers, muteHttpExceptions: true }
    );
    if (metaRes.getResponseCode() >= 400) {
      throw httpError(400, '드라이브 파일 정보를 가져오지 못했습니다. (' + metaRes.getResponseCode() + ')');
    }
    const meta = JSON.parse(metaRes.getContentText());
    name = name || meta.name || 'document';
    const isGoogleDoc = String(meta.mimeType).indexOf('application/vnd.google-apps.') === 0;
    const dlUrl = isGoogleDoc
      ? 'https://www.googleapis.com/drive/v3/files/' + fileId + '/export?mimeType=application/pdf'
      : 'https://www.googleapis.com/drive/v3/files/' + fileId + '?alt=media&supportsAllDrives=true';
    if (isGoogleDoc && !/\.pdf$/i.test(name)) name += '.pdf';
    const dlRes = UrlFetchApp.fetch(dlUrl, { headers: headers, muteHttpExceptions: true });
    if (dlRes.getResponseCode() >= 400) {
      throw httpError(400, '파일 다운로드에 실패했습니다. (' + dlRes.getResponseCode() + ')');
    }
    bytes = dlRes.getContent();
  } else {
    // Try DriveApp first (if owned/shared with GAS owner), else public download URL
    let loaded = false;
    try {
      const f = DriveApp.getFileById(fileId);
      name = name || f.getName();
      const mime = f.getMimeType();
      if (mime.indexOf('application/vnd.google-apps.') === 0) {
        bytes = f.getAs('application/pdf').getBytes();
        if (!/\.pdf$/i.test(name)) name += '.pdf';
      } else {
        bytes = f.getBlob().getBytes();
      }
      loaded = true;
    } catch (_) {}

    if (!loaded) {
      const dlRes = UrlFetchApp.fetch('https://drive.google.com/uc?export=download&id=' + fileId, {
        followRedirects: true,
        muteHttpExceptions: true,
      });
      if (dlRes.getResponseCode() >= 400) {
        throw httpError(400, '파일을 내려받지 못했습니다. 공유 설정을 확인하세요.');
      }
      bytes = dlRes.getContent();
      if (!sniffMimeBytes_(bytes)) {
        throw httpError(400, '파일을 내려받지 못했습니다. 링크 공유가 "링크가 있는 모든 사용자"로 설정되어 있는지 확인하거나, "드라이브에서 선택"을 사용하세요.');
      }
    }
  }

  const t = createTemplateFromBytes_({ title: title, bytes: bytes, originalName: name, owner: admin });
  return adminView_(t);
}

function createTemplateFromBytes_({ title, bytes, originalName, owner }) {
  if (bytes.length > MAX_TEMPLATE_MB * 1024 * 1024) {
    throw httpError(413, '파일이 너무 큽니다. (최대 ' + MAX_TEMPLATE_MB + 'MB)');
  }
  const mime = sniffMimeBytes_(bytes);
  if (!mime) throw httpError(400, 'PDF, PNG, JPG, WEBP 파일만 업로드할 수 있습니다.');

  const id = randomId_(12);
  const slug = randomSlug_();
  const ext = EXT_MAP[mime];
  const fileName = String(originalName || ('document' + ext)).slice(0, 200);
  const cleanTitle = String(title || originalName || '새 문서')
    .replace(/\.(pdf|png|jpe?g|webp)$/i, '')
    .slice(0, 200) || '새 문서';

  const blob = Utilities.newBlob(bytes, mime, id + ext);
  const file = DriveApp.getFolderById(getProp_('FILES_FOLDER_ID')).createFile(blob);

  const settings = Object.assign({}, DEFAULT_SETTINGS, {
    notifyEmails: owner && owner.email ? owner.email : '',
  });
  const now = nowIso_();

  const rowObj = {
    id: id,
    title: cleanTitle,
    slug: slug,
    file_name: fileName,
    file_mime: mime,
    file_id: file.getId(),
    fields: '[]',
    settings: JSON.stringify(settings),
    published: 0,
    owner_id: owner ? owner.id : '',
    created_at: now,
    updated_at: now,
  };
  appendRowObj_('templates', rowObj);
  return rowToTemplate_(rowObj);
}

function getTemplateOr404_(id, admin) {
  const row = findRow_('templates', 'id', String(id));
  const t = rowToTemplate_(row);
  if (!t || (admin.role !== 'super' && String(t.ownerId) !== String(admin.id))) {
    throw httpError(404, '문서를 찾을 수 없습니다.');
  }
  t._row = row._row;
  return t;
}

function apiGetTemplateFile_(admin, body) {
  const t = getTemplateOr404_(body.id, admin);
  return readDriveFileBase64_(t.fileId, t.fileMime, t.fileName);
}

function apiUpdateTemplate_(admin, body) {
  const t = getTemplateOr404_(body.id, admin);
  const title = typeof body.title === 'string' && body.title.trim()
    ? body.title.trim().slice(0, 200)
    : t.title;
  const fields = body.fields ? sanitizeFields_(body.fields) : t.fields;
  const settings = body.settings ? sanitizeSettings_(body.settings) : t.settings;
  const published = typeof body.published === 'boolean' ? body.published : t.published;

  let ownerId = t.ownerId;
  if (body.ownerId && String(body.ownerId) !== String(t.ownerId)) {
    if (admin.role !== 'super') throw httpError(403, '담당자 변경은 최고 관리자만 할 수 있습니다.');
    if (!findRow_('admins', 'id', String(body.ownerId))) throw httpError(400, '없는 관리자입니다.');
    ownerId = String(body.ownerId);
  }

  const now = nowIso_();
  updateRowByIndex_('templates', t._row, {
    title: title,
    fields: JSON.stringify(fields),
    settings: JSON.stringify(settings),
    published: published ? 1 : 0,
    owner_id: ownerId,
    updated_at: now,
  });

  return adminView_(getTemplateOr404_(t.id, admin));
}

function apiReplaceTemplateFile_(admin, body) {
  const t = getTemplateOr404_(body.id, admin);
  if (!body.fileBase64) throw httpError(400, '파일을 선택하세요.');
  const bytes = Utilities.base64Decode(body.fileBase64);
  if (bytes.length > MAX_TEMPLATE_MB * 1024 * 1024) {
    throw httpError(413, '파일이 너무 큽니다. (최대 ' + MAX_TEMPLATE_MB + 'MB)');
  }
  const mime = sniffMimeBytes_(bytes);
  if (!mime) throw httpError(400, 'PDF, PNG, JPG, WEBP 파일만 업로드할 수 있습니다.');

  const ext = EXT_MAP[mime];
  const fileName = String(body.fileName || ('document' + ext)).slice(0, 200);
  const blob = Utilities.newBlob(bytes, mime, t.id + '_' + Date.now() + ext);
  const newFile = DriveApp.getFolderById(getProp_('FILES_FOLDER_ID')).createFile(blob);

  try {
    DriveApp.getFileById(t.fileId).setTrashed(true);
  } catch (_) {}

  updateRowByIndex_('templates', t._row, {
    file_name: fileName,
    file_mime: mime,
    file_id: newFile.getId(),
    updated_at: nowIso_(),
  });
  return adminView_(getTemplateOr404_(t.id, admin));
}

function apiDuplicateTemplate_(admin, body) {
  const t = getTemplateOr404_(body.id, admin);
  const oldFile = DriveApp.getFileById(t.fileId);
  const bytes = oldFile.getBlob().getBytes();
  const copy = createTemplateFromBytes_({
    title: t.title + ' (사본)',
    bytes: bytes,
    originalName: t.fileName,
    owner: admin,
  });
  const copyRow = findRow_('templates', 'id', copy.id);
  updateRowByIndex_('templates', copyRow._row, {
    fields: JSON.stringify(t.fields),
    settings: JSON.stringify(t.settings),
    published: 0,
    updated_at: nowIso_(),
  });
  return adminView_(getTemplateOr404_(copy.id, admin));
}

function apiDeleteTemplate_(admin, body) {
  const t = getTemplateOr404_(body.id, admin);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const subs = readAllRows_('submissions').filter((s) => String(s.template_id) === String(t.id));
    // Delete from bottom up so row indices stay valid
    subs.sort((a, b) => b._row - a._row);
    for (const s of subs) {
      try { DriveApp.getFileById(s.pdf_file_id).setTrashed(true); } catch (_) {}
      deleteRowByIndex_('submissions', s._row);
    }
    try { DriveApp.getFileById(t.fileId).setTrashed(true); } catch (_) {}
    const freshRow = findRow_('templates', 'id', t.id);
    if (freshRow) deleteRowByIndex_('templates', freshRow._row);
  } finally {
    lock.releaseLock();
  }
  return { ok: true };
}

// ============================================================
// Submissions API
// ============================================================

function apiListSubmissions_(admin, body) {
  const t = getTemplateOr404_(body.id, admin);
  const subs = readAllRows_('submissions')
    .filter((s) => String(s.template_id) === String(t.id))
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
    .map((r) => {
      const s = rowToSubmission_(r);
      delete s.pdfFileId;
      return s;
    });
  return { template: adminView_(t), submissions: subs };
}

function apiGetSubmissionsCsv_(admin, body) {
  const t = getTemplateOr404_(body.id, admin);
  const cols = t.fields.filter((f) => f.type !== 'signature');
  const sigs = t.fields.filter((f) => f.type === 'signature');
  const header = ['제출일시']
    .concat(cols.map((f, i) => f.label || (typeLabel_(f.type) + ' ' + (i + 1))))
    .concat(sigs.map((f, i) => (f.label || ('서명 ' + (i + 1))) + '(서명여부)'));

  const lines = [header.map(csvCell_).join(',')];
  const subs = readAllRows_('submissions')
    .filter((s) => String(s.template_id) === String(t.id))
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));

  for (const r of subs) {
    const s = rowToSubmission_(r);
    const v = s.values || {};
    const dt = Utilities.formatDate(new Date(s.createdAt), 'Asia/Seoul', 'yyyy. MM. dd. HH:mm:ss');
    const row = [dt]
      .concat(cols.map((f) => (f.type === 'checkbox' ? (v[f.id] ? 'V' : '') : (v[f.id] !== undefined ? v[f.id] : ''))))
      .concat(sigs.map((f) => (v[f.id] ? 'O' : '')));
    lines.push(row.map(csvCell_).join(','));
  }

  return {
    ok: true,
    fileName: t.title + '_submissions.csv',
    csv: '\uFEFF' + lines.join('\r\n'),
  };
}

function extractSubmitterName_(fields, values) {
  if (!Array.isArray(fields) || !values) return '';
  const nameRe = /제출자|작성자|신청자|신청인|성명|성함|이름|학생명|본인|name/i;
  for (let i = 0; i < fields.length; i++) {
    const f = fields[i];
    if (f.type === 'text' && nameRe.test(String(f.label || ''))) {
      const v = String(values[f.id] || '').trim();
      if (v) return v.replace(/[\\/:*?"<>|\r\n]+/g, '_').slice(0, 40);
    }
  }
  return '';
}

function buildSubmissionPdfName_(template, values, createdAt) {
  const title = (template && template.title ? String(template.title) : 'submission')
    .replace(/[\\/:*?"<>|\r\n]+/g, '_');
  const stamp = Utilities.formatDate(new Date(createdAt), 'Asia/Seoul', 'yyyyMMdd_HHmmss');
  const subName = extractSubmitterName_(template && template.fields, values);
  return (subName ? subName + '_' + title + '_' + stamp : title + '_' + stamp) + '.pdf';
}

function apiGetSubmissionPdf_(admin, body) {
  const sRow = findRow_('submissions', 'id', String(body.id));
  if (!sRow) throw httpError(404, '제출본을 찾을 수 없습니다.');
  const s = rowToSubmission_(sRow);
  const t = getTemplateOr404_(s.templateId, admin);
  const name = buildSubmissionPdfName_(t, s.values, s.createdAt);
  return readDriveFileBase64_(s.pdfFileId, 'application/pdf', name);
}

function apiDeleteSubmission_(admin, body) {
  const sRow = findRow_('submissions', 'id', String(body.id));
  if (!sRow) throw httpError(404, '제출본을 찾을 수 없습니다.');
  const s = rowToSubmission_(sRow);
  getTemplateOr404_(s.templateId, admin);
  try { DriveApp.getFileById(s.pdfFileId).setTrashed(true); } catch (_) {}
  deleteRowByIndex_('submissions', sRow._row);
  return { ok: true };
}

// ============================================================
// Public Form API
// ============================================================

function getForFill_(body) {
  const slug = String(body.slug || '');
  const row = findRow_('templates', 'slug', slug);
  const t = rowToTemplate_(row);
  if (t && (t.published || readSession_(body))) {
    return t;
  }
  throw httpError(404, '문서를 찾을 수 없거나 아직 배포되지 않았습니다.');
}

function apiGetForm_(body) {
  const t = getForFill_(body);
  return {
    title: t.title,
    slug: t.slug,
    fileMime: t.fileMime,
    fields: t.fields,
    settings: t.settings,
    preview: !t.published,
  };
}

function apiGetFormFile_(body) {
  const t = getForFill_(body);
  return readDriveFileBase64_(t.fileId, t.fileMime, t.fileName);
}

function apiSubmitForm_(body) {
  const slug = String(body.slug || '');
  const row = findRow_('templates', 'slug', slug);
  const t = rowToTemplate_(row);
  if (!t || !t.published) throw httpError(404, '문서를 찾을 수 없거나 아직 배포되지 않았습니다.');

  if (!body.pdfBase64) throw httpError(400, 'PDF 데이터가 누락되었습니다.');
  const pdfBytes = Utilities.base64Decode(body.pdfBase64);
  if (sniffMimeBytes_(pdfBytes) !== 'application/pdf') {
    throw httpError(400, '올바른 PDF 형식이 아닙니다.');
  }

  // Validate values
  const values = {};
  const raw = body.values && typeof body.values === 'object' ? body.values : {};
  const missing = [];
  for (const f of t.fields) {
    let v = raw[f.id];
    if (f.type === 'checkbox' || f.type === 'signature') v = !!v;
    else v = typeof v === 'string' ? v.slice(0, f.maxLength || 5000) : '';
    values[f.id] = v;
    if (f.required && !v) missing.push(f.label || typeLabel_(f.type));
  }
  if (missing.length) throw httpError(400, '필수 항목을 입력하세요: ' + missing.join(', '));

  const sid = randomId_(12);
  const createdAt = nowIso_();
  const pdfFileName = buildSubmissionPdfName_(t, values, createdAt);
  const pdfBlob = Utilities.newBlob(pdfBytes, 'application/pdf', pdfFileName);
  const file = DriveApp.getFolderById(getProp_('SUBMISSIONS_FOLDER_ID')).createFile(pdfBlob);

  appendRowObj_('submissions', {
    id: sid,
    template_id: t.id,
    field_values: JSON.stringify(values),
    pdf_file_id: file.getId(),
    user_agent: String(body.userAgent || '').slice(0, 300),
    created_at: createdAt,
  });

  // Email notification (never fails the submission)
  const to = parseEmails_(t.settings.notifyEmails);
  if (to.length) {
    try {
      const appUrl = getSetting_('APP_URL', '').replace(/\/$/, '');
      const viewUrl = appUrl ? appUrl + '/submissions.html?id=' + encodeURIComponent(t.id) : '';
      const rows = t.fields.map((f, i) => ({
        label: f.label || (typeLabel_(f.type) + ' ' + (i + 1)),
        value: f.type === 'signature'
          ? (values[f.id] ? '서명함' : '-')
          : f.type === 'checkbox'
            ? (values[f.id] ? '✔' : '-')
            : (values[f.id] || '-'),
      }));
      const attach = t.settings.notifyAttachPdf && pdfBytes.length < 15 * 1024 * 1024;
      const attachBlob = attach ? Utilities.newBlob(pdfBytes, 'application/pdf', pdfFileName) : null;
      sendSubmissionEmail_(to, t, rows, createdAt, viewUrl, attachBlob);
    } catch (mailErr) {
      Logger.log('알림 메일 발송 실패: ' + mailErr.message);
      writeLog_('WARN', 'notifyMail', 'system', t.title, '알림 메일 발송 실패: ' + mailErr.message, 'FAIL');
    }
  }

  return {
    ok: true,
    id: sid,
    fileName: pdfFileName,
    receiptToken: t.settings.allowDownload ? receiptToken_(sid) : null,
  };
}

function apiGetReceiptPdf_(body) {
  const sid = String(body.id || '');
  const token = String(body.receiptToken || '');
  const sRow = findRow_('submissions', 'id', sid);
  if (!sRow || !checkReceiptToken_(sid, token)) throw httpError(404, '찾을 수 없습니다.');
  const s = rowToSubmission_(sRow);
  const tRow = findRow_('templates', 'id', s.templateId);
  const t = rowToTemplate_(tRow);
  const name = buildSubmissionPdfName_(t, s.values, s.createdAt);
  return readDriveFileBase64_(s.pdfFileId, 'application/pdf', name);
}

// ============================================================
// Account & Users API
// ============================================================

function apiUpdateMe_(admin, body) {
  const row = findRow_('admins', 'id', admin.id);
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 60) : admin.name;
  const email = typeof body.email === 'string' ? body.email.trim() : admin.email;
  if (email && !parseEmails_(email).length) throw httpError(400, '이메일 형식이 올바르지 않습니다.');
  updateRowByIndex_('admins', row._row, { name: name, email: email });
  return adminPublic_(rowToAdmin_(findRow_('admins', 'id', admin.id)));
}

function apiUpdateMyPassword_(admin, body) {
  const row = findRow_('admins', 'id', admin.id);
  if (!verifyPassword_(body.current || '', row.password_hash)) {
    throw httpError(400, '현재 비밀번호가 올바르지 않습니다.');
  }
  const err = validatePassword_(body.next);
  if (err) throw httpError(400, err);
  const nextPv = Number(row.password_version || 1) + 1;
  updateRowByIndex_('admins', row._row, {
    password_hash: hashPassword_(body.next),
    password_version: nextPv,
  });
  const updated = rowToAdmin_(findRow_('admins', 'id', admin.id));
  return { ok: true, token: createSessionToken_(updated) };
}

function apiSendTestMail_(admin, body) {
  const to = parseEmails_((body && body.to) || admin.email)[0];
  if (!to) throw httpError(400, '받을 이메일 주소가 없습니다. 내 계정에서 이메일을 먼저 등록하세요.');
  MailApp.sendEmail({
    to: to,
    subject: '[모두의 서식] 메일 설정 테스트',
    body: '모두의 서식(GAS) 알림 메일 발송이 정상적으로 동작합니다.',
  });
  return { ok: true, to: to };
}

function apiListUsers_() {
  const admins = readAllRows_('admins');
  const templates = readAllRows_('templates');
  const counts = {};
  templates.forEach((t) => {
    counts[t.owner_id] = (counts[t.owner_id] || 0) + 1;
  });
  return admins.map((r) => {
    const a = rowToAdmin_(r);
    a.templateCount = counts[a.id] || 0;
    return adminPublic_(a);
  });
}

function apiCreateUser_(body) {
  const username = String(body.username || '').trim();
  const err = validateUsername_(username) || validatePassword_(body.password);
  if (err) throw httpError(400, err);

  const existing = readAllRows_('admins').find((r) => String(r.username).toLowerCase() === username.toLowerCase());
  if (existing) throw httpError(409, '이미 있는 아이디입니다.');

  const email = String(body.email || '').trim();
  if (email && !parseEmails_(email).length) throw httpError(400, '이메일 형식이 올바르지 않습니다.');

  const role = ROLES.includes(body.role) ? body.role : 'admin';
  const id = randomId_(9);
  const rowObj = {
    id: id,
    username: username,
    name: String(body.name || '').trim().slice(0, 60),
    email: email,
    password_hash: hashPassword_(body.password),
    role: role,
    password_version: 1,
    created_at: nowIso_(),
    last_login_at: '',
  };
  appendRowObj_('admins', rowObj);
  return adminPublic_(rowToAdmin_(rowObj));
}

function apiUpdateUser_(me, body) {
  const row = findRow_('admins', 'id', String(body.id));
  if (!row) throw httpError(404, '없는 관리자입니다.');
  const a = rowToAdmin_(row);

  const role = ROLES.includes(body.role) ? body.role : a.role;
  const superCount = readAllRows_('admins').filter((r) => r.role === 'super').length;
  if (a.role === 'super' && role !== 'super' && superCount <= 1) {
    throw httpError(400, '최고 관리자는 최소 1명 있어야 합니다.');
  }

  const email = typeof body.email === 'string' ? body.email.trim() : a.email;
  if (email && !parseEmails_(email).length) throw httpError(400, '이메일 형식이 올바르지 않습니다.');

  const updates = {
    name: typeof body.name === 'string' ? body.name.trim().slice(0, 60) : a.name,
    email: email,
    role: role,
  };
  let newToken = null;
  if (body.password) {
    const err = validatePassword_(body.password);
    if (err) throw httpError(400, err);
    updates.password_hash = hashPassword_(body.password);
    updates.password_version = Number(a.passwordVersion || 1) + 1;
  }
  updateRowByIndex_('admins', row._row, updates);
  const updated = rowToAdmin_(findRow_('admins', 'id', a.id));
  if (a.id === me.id && body.password) {
    newToken = createSessionToken_(updated);
  }
  const res = adminPublic_(updated);
  if (newToken) res.token = newToken;
  return res;
}

function apiDeleteUser_(me, body) {
  const row = findRow_('admins', 'id', String(body.id));
  if (!row) throw httpError(404, '없는 관리자입니다.');
  const a = rowToAdmin_(row);
  if (a.id === me.id) throw httpError(400, '자기 자신은 삭제할 수 없습니다.');

  const superCount = readAllRows_('admins').filter((r) => r.role === 'super').length;
  if (a.role === 'super' && superCount <= 1) {
    throw httpError(400, '최고 관리자는 최소 1명 있어야 합니다.');
  }

  // Reassign templates to deleting super admin
  const templates = readAllRows_('templates').filter((t) => String(t.owner_id) === String(a.id));
  for (const t of templates) {
    updateRowByIndex_('templates', t._row, { owner_id: me.id });
  }
  deleteRowByIndex_('admins', row._row);
  return { ok: true };
}

// ============================================================
// Email Helper
// ============================================================

function sendSubmissionEmail_(to, template, rows, submittedAt, viewUrl, attachBlob) {
  const when = Utilities.formatDate(new Date(submittedAt), 'Asia/Seoul', 'yyyy. MM. dd. HH:mm:ss');
  const tableRows = rows.map((r) =>
    '<tr><th align="left" style="padding:6px 12px 6px 0;color:#555;font-weight:600;vertical-align:top;white-space:nowrap">' +
    escHtml_(r.label) + '</th><td style="padding:6px 0;white-space:pre-wrap">' + escHtml_(r.value) + '</td></tr>'
  ).join('');
  const html = '<div style="font-family:\'Apple SD Gothic Neo\',\'Malgun Gothic\',sans-serif;font-size:14px;color:#1d2129;max-width:600px">' +
    '<h2 style="font-size:18px;margin:0 0 4px">새 제출: ' + escHtml_(template.title) + '</h2>' +
    '<p style="color:#6b7280;margin:0 0 16px">' + escHtml_(when) + '</p>' +
    '<table style="border-collapse:collapse;margin-bottom:16px">' + tableRows + '</table>' +
    (viewUrl ? '<p><a href="' + escHtml_(viewUrl) + '" style="display:inline-block;background:#2f5bea;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">제출 현황 보기</a></p>' : '') +
    '<p style="color:#9ca3af;font-size:12px">모두의 서식에서 자동으로 보낸 메일입니다.</p></div>';

  const text = ['새 제출: ' + template.title, when, '']
    .concat(rows.map((r) => r.label + ': ' + r.value))
    .concat(['', viewUrl || ''])
    .join('\n');

  const opts = {
    to: to.join(', '),
    subject: '[모두의 서식] ' + String(template.title || '').replace(/[\r\n]+/g, ' ').slice(0, 150) + ' - 새 제출',
    body: text,
    htmlBody: html,
  };
  if (attachBlob) opts.attachments = [attachBlob];
  MailApp.sendEmail(opts);
}

// ============================================================
// Row Mappers & Utilities
// ============================================================

function rowToTemplate_(r) {
  if (!r) return null;
  let fields = [];
  let settings = {};
  try { fields = JSON.parse(r.fields || '[]'); } catch (_) {}
  try { settings = JSON.parse(r.settings || '{}'); } catch (_) {}
  return {
    id: String(r.id),
    title: String(r.title),
    slug: String(r.slug),
    fileName: String(r.file_name),
    fileMime: String(r.file_mime),
    fileId: String(r.file_id),
    fields: fields,
    settings: Object.assign({}, DEFAULT_SETTINGS, settings),
    published: Number(r.published) === 1 || r.published === true || r.published === 'true',
    ownerId: r.owner_id ? String(r.owner_id) : null,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

function rowToSubmission_(r) {
  if (!r) return null;
  let values = {};
  try { values = JSON.parse(r.field_values || '{}'); } catch (_) {}
  return {
    id: String(r.id),
    templateId: String(r.template_id),
    values: values,
    pdfFileId: String(r.pdf_file_id),
    userAgent: String(r.user_agent || ''),
    createdAt: String(r.created_at),
  };
}

function rowToAdmin_(r) {
  if (!r) return null;
  return {
    id: String(r.id),
    username: String(r.username),
    name: String(r.name || ''),
    email: String(r.email || ''),
    role: String(r.role || 'admin'),
    passwordVersion: Number(r.password_version || 1),
    createdAt: String(r.created_at),
    lastLoginAt: r.last_login_at ? String(r.last_login_at) : null,
  };
}

function adminView_(t) {
  const copy = Object.assign({}, t);
  delete copy.fileId;
  delete copy._row;
  return copy;
}

function adminPublic_(a) {
  const copy = Object.assign({}, a);
  delete copy.passwordVersion;
  return copy;
}

function readDriveFileBase64_(fileId, mime, fileName) {
  try {
    const file = DriveApp.getFileById(fileId);
    const bytes = file.getBlob().getBytes();
    return {
      ok: true,
      mime: mime || file.getMimeType(),
      fileName: fileName || file.getName(),
      dataBase64: Utilities.base64Encode(bytes),
    };
  } catch (e) {
    throw httpError(404, '파일을 불러올 수 없습니다.');
  }
}

function sanitizeFields_(input) {
  if (!Array.isArray(input)) return [];
  return input.slice(0, 300).map((f) => {
    const type = FIELD_TYPES.includes(f.type) ? f.type : 'text';
    const out = {
      id: str_(f.id, 40) || randomId_(6),
      type: type,
      page: Math.floor(clamp_(f.page, 0, 9999, 0)),
      x: clamp_(f.x, 0, 1, 0),
      y: clamp_(f.y, 0, 1, 0),
      w: clamp_(f.w, 0.002, 1, 0.2),
      h: clamp_(f.h, 0.002, 1, 0.03),
      label: str_(f.label, 100),
      placeholder: str_(f.placeholder, 100),
      required: !!f.required,
      fontFamily: str_(f.fontFamily, 60),
      fontSize: f.fontSize === '' || f.fontSize == null ? null : clamp_(f.fontSize, 4, 200, null),
      color: color_(f.color),
      align: ALIGNS.includes(f.align) ? f.align : 'left',
      maxLength: f.maxLength ? Math.floor(clamp_(f.maxLength, 1, 5000, 0)) : 0,
    };
    if (type === 'date') {
      out.dateFormat = DATE_FORMATS.includes(f.dateFormat) ? f.dateFormat : DATE_FORMATS[0];
      out.defaultToday = !!f.defaultToday;
    }
    return out;
  });
}

function sanitizeSettings_(s) {
  s = s || {};
  return {
    fontFamily: str_(s.fontFamily, 60) || 'Noto Sans KR',
    fontSize: clamp_(s.fontSize, 4, 200, 12),
    color: color_(s.color) || '#111111',
    description: str_(s.description, 2000),
    thankYou: str_(s.thankYou, 500) || '제출이 완료되었습니다. 감사합니다.',
    allowDownload: s.allowDownload !== false,
    notifyEmails: parseEmails_(s.notifyEmails).join(', '),
    notifyAttachPdf: s.notifyAttachPdf !== false,
  };
}

function sniffMimeBytes_(bytes) {
  if (!bytes || bytes.length < 12) return null;
  const u = bytes.slice(0, 1024).map((b) => (b < 0 ? b + 256 : b));
  const head = String.fromCharCode.apply(null, u.slice(0, 12));
  if (head.slice(0, 5) === '%PDF-') return 'application/pdf';
  const head1k = String.fromCharCode.apply(null, u);
  if (head1k.indexOf('%PDF-') >= 0) return 'application/pdf';
  if (u[0] === 0x89 && u[1] === 0x50 && u[2] === 0x4e && u[3] === 0x47) return 'image/png';
  if (u[0] === 0xff && u[1] === 0xd8 && u[2] === 0xff) return 'image/jpeg';
  if (head.slice(0, 4) === 'RIFF' && head.slice(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

function extractDriveId_(url) {
  const s = String(url || '');
  const m = s.match(/\/d\/([\w-]{10,})/) || s.match(/[?&]id=([\w-]{10,})/);
  if (m) return m[1];
  return /^[\w-]{20,}$/.test(s) ? s : '';
}

function parseEmails_(text) {
  const re = /^[^\s@<>(),;:"\\[\]]+@[^\s@<>(),;:"\\[\]]+\.[^\s@<>(),;:"\\[\]]+$/;
  const seen = {};
  const out = [];
  String(text || '').split(/[\s,;]+/).forEach((part) => {
    const s = part.trim();
    if (s && re.test(s) && s.length <= 254 && !seen[s]) {
      seen[s] = true;
      out.push(s);
    }
  });
  return out.slice(0, 20);
}

function csvCell_(v) {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}

function typeLabel_(t) {
  return { text: '텍스트', textarea: '여러 줄', date: '날짜', checkbox: '체크', signature: '서명' }[t] || t;
}

function clamp_(n, lo, hi, d) {
  n = Number(n);
  if (!isFinite(n)) return d;
  return Math.min(hi, Math.max(lo, n));
}

function str_(v, max) {
  return typeof v === 'string' ? v.slice(0, max || 200) : '';
}

function color_(v) {
  return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : '';
}

function escHtml_(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function nowIso_() {
  return new Date().toISOString();
}

function randomId_(bytes) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let out = '';
  const n = Math.ceil((bytes || 12) * 1.33);
  for (let i = 0; i < n; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

function randomSlug_() {
  const alphabet = 'abcdefghijkmnpqrstuvwxyz23456789';
  let s = '';
  for (let i = 0; i < 10; i++) s += alphabet[Math.floor(Math.random() * alphabet.length)];
  return s;
}

function randomHex_(bytes) {
  let out = '';
  for (let i = 0; i < (bytes || 16) * 2; i++) {
    out += Math.floor(Math.random() * 16).toString(16);
  }
  return out;
}

function bytesToHex_(bytes) {
  return bytes.map((b) => ('0' + (b < 0 ? b + 256 : b).toString(16)).slice(-2)).join('');
}

function httpError(status, msg) {
  const err = new Error(msg);
  err.status = status;
  return err;
}

function jsonOut(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

function errorOut(err) {
  const status = (err && err.status) || 500;
  const msg = (err && err.message) || '서버 오류가 발생했습니다.';
  if (status >= 500) {
    writeLog_('ERROR', 'system', '', '', msg, String(status));
  }
  return jsonOut({ ok: false, status: status, error: msg });
}
