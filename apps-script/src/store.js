/**
 * Triển khai DataStore chạy trực tiếp trên Google Sheets (bên trong LockService).
 */
function createSheetsStore_(spreadsheet) {
  var core = CECICS_CORE;

  function getSheet_(tableName) {
    var cols = core.columnsOf(tableName);
    var sheet = spreadsheet.getSheetByName(tableName);
    if (!sheet) {
      sheet = spreadsheet.insertSheet(tableName);
      sheet.appendRow(cols);
      return sheet;
    }
    // Tự động bổ sung tên cột mới ở cuối header khi schema mở rộng (vd: khach_moi_emails)
    if (sheet.getLastRow() >= 1) {
      if (sheet.getMaxColumns() < cols.length) {
        sheet.insertColumnsAfter(sheet.getMaxColumns(), cols.length - sheet.getMaxColumns());
      }
      var lastCol = sheet.getLastColumn();
      if (lastCol < cols.length) {
        var missingHeaders = cols.slice(lastCol);
        sheet.getRange(1, lastCol + 1, 1, missingHeaders.length).setValues([missingHeaders]);
      }
    }
    return sheet;
  }

  function readTable_(tableName) {
    var sheet = getSheet_(tableName);
    var lastRow = sheet.getLastRow();
    var cols = core.columnsOf(tableName);
    if (lastRow <= 1) return [];
    var values = sheet.getRange(2, 1, lastRow - 1, cols.length).getValues();
    var out = [];
    for (var i = 0; i < values.length; i++) {
      var row = values[i];
      if (!row[0] && row[0] !== 0) continue;
      out.push(core.fromRow(tableName, row));
    }
    return out;
  }

  function writeRowPreserveText_(sheet, rowIndex, cols, rowValues) {
    var range = sheet.getRange(rowIndex, 1, 1, cols.length);
    for (var c = 0; c < cols.length; c++) {
      var colName = String(cols[c] || '').toLowerCase();
      if (colName.indexOf('ngay') === 0 || colName.indexOf('gio_') === 0) {
        sheet.getRange(rowIndex, c + 1).setNumberFormat('@');
      }
    }
    range.setValues([rowValues]);
  }

  return {
    getAll: function () {
      var snap = {};
      var names = core.TABLE_NAMES;
      for (var i = 0; i < names.length; i++) {
        snap[names[i]] = readTable_(names[i]);
      }
      return snap;
    },

    append: function (tableName, record) {
      var sheet = getSheet_(tableName);
      var cols = core.columnsOf(tableName);
      var nextRow = Math.max(2, sheet.getLastRow() + 1);
      writeRowPreserveText_(sheet, nextRow, cols, core.toRow(tableName, record));
    },

    update: function (tableName, id, patch) {
      var sheet = getSheet_(tableName);
      var cols = core.columnsOf(tableName);
      var idColIdx = cols.indexOf(core.idFieldOf(tableName));
      var lastRow = sheet.getLastRow();
      if (lastRow <= 1) throw new Error('NOT_FOUND:' + tableName + ':' + id);
      var values = sheet.getRange(2, 1, lastRow - 1, cols.length).getValues();
      for (var i = 0; i < values.length; i++) {
        if (String(values[i][idColIdx]) === String(id)) {
          var current = core.fromRow(tableName, values[i]);
          var merged = Object.assign({}, current, patch);
          writeRowPreserveText_(sheet, i + 2, cols, core.toRow(tableName, merged));
          return merged;
        }
      }
      throw new Error('NOT_FOUND:' + tableName + ':' + id);
    },

    removeByPredicate: function (tableName, predicate) {
      var sheet = getSheet_(tableName);
      var cols = core.columnsOf(tableName);
      var lastRow = sheet.getLastRow();
      if (lastRow <= 1) return;
      var values = sheet.getRange(2, 1, lastRow - 1, cols.length).getValues();
      // Xóa từ dưới lên để không lệch chỉ số dòng
      for (var i = values.length - 1; i >= 0; i--) {
        var rec = core.fromRow(tableName, values[i]);
        if (predicate(rec)) {
          sheet.deleteRow(i + 2);
        }
      }
    },
  };
}
