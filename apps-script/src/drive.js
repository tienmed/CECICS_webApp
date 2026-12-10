/**
 * Tìm kiếm và đọc metadata (100% read-only) trên Google Drive của tài khoản deploy (cecics@pnt.edu.vn).
 * Yêu cầu scope: https://www.googleapis.com/auth/drive.readonly
 */

function escapeDriveQuery_(value) {
  return String(value || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function getParentNames_(item) {
  var names = [];
  try {
    var parents = item.getParents();
    while (parents.hasNext()) {
      names.push(parents.next().getName());
    }
  } catch (e) {
    // Bỏ qua nếu không đọc được thư mục cha
  }
  return names;
}

function serializeDriveFile_(file, matchedKeyword) {
  var ownerEmail = '';
  try {
    var owner = file.getOwner();
    ownerEmail = owner ? owner.getEmail() : '';
  } catch (e) {
    ownerEmail = '';
  }
  return {
    id: file.getId(),
    name: file.getName(),
    kind: 'file',
    mimeType: file.getMimeType(),
    url: file.getUrl(),
    size: typeof file.getSize === 'function' ? file.getSize() : 0,
    createdDate: file.getDateCreated ? file.getDateCreated().toISOString() : '',
    lastUpdated: file.getLastUpdated ? file.getLastUpdated().toISOString() : '',
    parents: getParentNames_(file),
    owner: ownerEmail,
    matchedKeyword: matchedKeyword || '',
  };
}

function serializeDriveFolder_(folder, matchedKeyword) {
  var ownerEmail = '';
  try {
    var owner = folder.getOwner();
    ownerEmail = owner ? owner.getEmail() : '';
  } catch (e) {
    ownerEmail = '';
  }
  return {
    id: folder.getId(),
    name: folder.getName(),
    kind: 'folder',
    mimeType: 'application/vnd.google-apps.folder',
    url: folder.getUrl(),
    size: 0,
    createdDate: folder.getDateCreated ? folder.getDateCreated().toISOString() : '',
    lastUpdated: folder.getLastUpdated ? folder.getLastUpdated().toISOString() : '',
    parents: getParentNames_(folder),
    owner: ownerEmail,
    matchedKeyword: matchedKeyword || '',
  };
}

function searchDriveFiles_(payload) {
  var opts = payload || {};
  var limit = Math.min(Math.max(Number(opts.limit || 80), 1), 200);
  var includeFolders = opts.includeFolders !== false;
  var fullText = Boolean(opts.fullText);
  var rawKeywords = Array.isArray(opts.keywords) ? opts.keywords : [];
  var customQuery = opts.query ? String(opts.query).trim() : '';

  var seen = {};
  var items = [];
  var truncated = false;

  function addItem_(entry) {
    if (!entry || !entry.id || seen[entry.id]) return;
    if (items.length >= limit) {
      truncated = true;
      return;
    }
    seen[entry.id] = true;
    items.push(entry);
  }

  function runFileQuery_(q, kw) {
    var iter = DriveApp.searchFiles(q);
    while (iter.hasNext()) {
      if (items.length >= limit) {
        truncated = true;
        break;
      }
      addItem_(serializeDriveFile_(iter.next(), kw));
    }
  }

  function runFolderQuery_(q, kw) {
    var iter = DriveApp.searchFolders(q);
    while (iter.hasNext()) {
      if (items.length >= limit) {
        truncated = true;
        break;
      }
      addItem_(serializeDriveFolder_(iter.next(), kw));
    }
  }

  if (customQuery) {
    runFileQuery_(customQuery, customQuery);
    if (includeFolders && items.length < limit) {
      runFolderQuery_(customQuery, customQuery);
    }
  } else if (rawKeywords.length > 0) {
    for (var i = 0; i < rawKeywords.length; i++) {
      if (items.length >= limit) {
        truncated = true;
        break;
      }
      var kw = String(rawKeywords[i] || '').trim();
      if (!kw) continue;
      var esc = escapeDriveQuery_(kw);
      var field = fullText ? 'fullText' : 'title';
      var q = 'trashed = false and ' + field + " contains '" + esc + "'";
      runFileQuery_(q, kw);
      if (includeFolders && items.length < limit) {
        runFolderQuery_("trashed = false and title contains '" + esc + "'", kw);
      }
    }
  } else {
    // Mặc định liệt kê các thư mục và tệp gần nhất ở gốc Drive
    var root = DriveApp.getRootFolder();
    if (includeFolders) {
      var folders = root.getFolders();
      while (folders.hasNext() && items.length < limit) {
        addItem_(serializeDriveFolder_(folders.next(), 'root'));
      }
    }
    var files = root.getFiles();
    while (files.hasNext() && items.length < limit) {
      addItem_(serializeDriveFile_(files.next(), 'root'));
    }
  }

  items.sort(function (a, b) {
    return String(b.lastUpdated || '').localeCompare(String(a.lastUpdated || ''));
  });

  return {
    total: items.length,
    truncated: truncated,
    account: Session.getActiveUser ? Session.getActiveUser().getEmail() : '',
    items: items,
  };
}

function inspectDriveItem_(payload) {
  var opts = payload || {};
  var id = String(opts.id || '').trim();
  if (!id) throw new Error('MISSING_ID: Cần truyền id của tệp hoặc thư mục Drive');
  var maxRows = Math.min(Math.max(Number(opts.maxRows || 15), 1), 50);
  var maxChars = Math.min(Math.max(Number(opts.maxChars || 2500), 100), 10000);
  var limit = Math.min(Math.max(Number(opts.limit || 100), 1), 200);

  // Thử mở như thư mục trước nếu caller chỉ định kind === 'folder' hoặc fallback từ getFileById
  var isFolder = opts.kind === 'folder';
  var file = null;
  if (!isFolder) {
    try {
      file = DriveApp.getFileById(id);
      if (file.getMimeType() === 'application/vnd.google-apps.folder') {
        isFolder = true;
      }
    } catch (e) {
      isFolder = true;
    }
  }

  if (isFolder) {
    var folder = DriveApp.getFolderById(id);
    var children = [];
    var subFolders = folder.getFolders();
    while (subFolders.hasNext() && children.length < limit) {
      children.push(serializeDriveFolder_(subFolders.next(), folder.getName()));
    }
    var subFiles = folder.getFiles();
    while (subFiles.hasNext() && children.length < limit) {
      children.push(serializeDriveFile_(subFiles.next(), folder.getName()));
    }
    children.sort(function (a, b) {
      return String(b.lastUpdated || '').localeCompare(String(a.lastUpdated || ''));
    });
    return {
      item: serializeDriveFolder_(folder, ''),
      childrenCount: children.length,
      children: children,
    };
  }

  var meta = serializeDriveFile_(file, '');
  var preview = null;

  if (meta.mimeType === 'application/vnd.google-apps.spreadsheet') {
    var ss = SpreadsheetApp.openById(id);
    var sheets = ss.getSheets();
    var sheetSummaries = [];
    for (var s = 0; s < Math.min(sheets.length, 15); s++) {
      var sh = sheets[s];
      var lastRow = sh.getLastRow();
      var lastCol = Math.min(sh.getLastColumn(), 15);
      var sample = [];
      if (lastRow > 0 && lastCol > 0) {
        sample = sh.getRange(1, 1, Math.min(lastRow, maxRows), lastCol).getDisplayValues();
      }
      sheetSummaries.push({
        name: sh.getName(),
        rows: lastRow,
        cols: sh.getLastColumn(),
        sample: sample,
      });
    }
    preview = { type: 'spreadsheet', sheets: sheetSummaries };
  } else if (meta.mimeType === 'application/vnd.google-apps.document') {
    var doc = DocumentApp.openById(id);
    var text = doc.getBody().getText() || '';
    preview = {
      type: 'document',
      length: text.length,
      excerpt: text.slice(0, maxChars),
    };
  } else {
    preview = { type: 'binary_or_other', note: 'Chỉ đọc metadata cho định dạng ' + meta.mimeType };
  }

  return {
    item: meta,
    preview: preview,
  };
}

function downloadDriveFileBase64_(payload) {
  var opts = payload || {};
  var id = String(opts.id || '').trim();
  if (!id) throw new Error('MISSING_ID: Cần truyền id tệp Drive');
  var file = DriveApp.getFileById(id);
  var size = typeof file.getSize === 'function' ? file.getSize() : 0;
  var maxBytes = 8 * 1024 * 1024;
  if (size > maxBytes) {
    throw new Error('FILE_TOO_LARGE: Tệp vượt quá 8MB (' + size + ' bytes)');
  }
  var blob = file.getBlob();
  return {
    id: file.getId(),
    name: file.getName(),
    mimeType: file.getMimeType(),
    size: size,
    lastUpdated: file.getLastUpdated ? file.getLastUpdated().toISOString() : '',
    base64: Utilities.base64Encode(blob.getBytes()),
  };
}

/**
 * Hàm chạy trực tiếp trên thanh công cụ Apps Script Editor (không có dấu _ ở cuối)
 * để cấp quyền OAuth drive.readonly cho tài khoản cecics@pnt.edu.vn và kiểm tra nhanh.
 */
function testSearchDriveCecics() {
  var bnc = searchDriveFiles_({
    keywords: ['BNC', 'bệnh nhân chuẩn', 'người bệnh chuẩn'],
    includeFolders: true,
    fullText: true,
    limit: 30,
  });
  var cme = searchDriveFiles_({
    keywords: ['giải chi', 'quyết toán', 'CME'],
    includeFolders: true,
    fullText: false,
    limit: 30,
  });
  Logger.log('=== KẾT QUẢ BNC (' + bnc.total + ') ===');
  Logger.log(JSON.stringify(bnc.items.map(function (x) { return x.name + ' [' + x.kind + ']'; }), null, 2));
  Logger.log('=== KẾT QUẢ GIẢI CHI / CME (' + cme.total + ') ===');
  Logger.log(JSON.stringify(cme.items.map(function (x) { return x.name + ' [' + x.kind + ']'; }), null, 2));
}
