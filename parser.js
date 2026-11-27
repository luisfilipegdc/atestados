/*
 * Leitura dos relatórios de atestados (Mannesoft "Abono de Faltas") e
 * cruzamento com as datas de prova.
 *
 * Funciona no navegador (window.Atestados) e no Node (module.exports),
 * para poder ser testado fora da página.
 */
(function (root) {
  'use strict';

  var DATE_RE = /^(\d{2})\/(\d{2})\/(\d{4})$/;

  /** "dd/mm/aaaa" -> número aaaammdd (fácil de comparar). null se inválida. */
  function parseDate(s) {
    var m = DATE_RE.exec(String(s || '').trim());
    if (!m) return null;
    var d = +m[1], mo = +m[2], y = +m[3];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return y * 10000 + mo * 100 + d;
  }

  /** "aaaa-mm-dd" (input type=date) -> aaaammdd */
  function parseIsoDate(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    return m ? +m[1] * 10000 + +m[2] * 100 + +m[3] : null;
  }

  function formatDate(n) {
    if (n == null) return '';
    var s = String(n);
    return s.slice(6, 8) + '/' + s.slice(4, 6) + '/' + s.slice(0, 4);
  }

  function clean(s) {
    return String(s || '').replace(/\s+/g, ' ').trim();
  }

  /** Normaliza nome para comparação (sem acento, maiúsculo). */
  function normName(s) {
    return clean(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
  }

  /**
   * Agrupa os itens de texto de uma página (pdf.js getTextContent) em linhas.
   * Cada linha: [{str, x}], ordenada pela posição horizontal.
   */
  function groupLines(items) {
    var rows = [];
    items.forEach(function (it) {
      if (!it.str || !it.str.trim()) return;
      var x = it.transform[4], y = it.transform[5];
      var row = null;
      for (var i = 0; i < rows.length; i++) {
        if (Math.abs(rows[i].y - y) < 2.5) { row = rows[i]; break; }
      }
      if (!row) { row = { y: y, cells: [] }; rows.push(row); }
      row.cells.push({ str: it.str, x: x });
    });
    rows.sort(function (a, b) { return b.y - a.y; });
    rows.forEach(function (r) { r.cells.sort(function (a, b) { return a.x - b.x; }); });
    return rows.map(function (r) { return r.cells; });
  }

  var RECORD_RE = /^(\d{6,})\s+(.+?)\s*(\d{2}\/\d{2}\/\d{4})\s+(\d{2}\/\d{2}\/\d{4})\s*(.*)$/;

  /**
   * Converte as linhas de todas as páginas em registros de atestado.
   * pages: array de páginas; cada página é array de linhas (saída de groupLines).
   */
  function parseReportLines(pages, sourceName) {
    var records = [];
    var turma = '';
    var justX = null;
    pages.forEach(function (lines, pageIdx) {
      lines.forEach(function (cells) {
        var text = clean(cells.map(function (c) { return c.str; }).join(' '));
        var mt = /^Turma:\s*(.+)$/i.exec(text);
        if (mt) { turma = clean(mt[1]); return; }
        if (/^C[óo]digo\b/i.test(text)) {
          cells.forEach(function (c) { if (/^Justificativa/i.test(c.str.trim())) justX = c.x; });
          return;
        }
        var m = RECORD_RE.exec(text);
        if (!m) return;
        var de = parseDate(m[3]), ate = parseDate(m[4]);
        if (de == null || ate == null) return;
        var disciplina = '', justificativa = '';
        // Separa Disciplina x Justificativa pela posição da coluna no cabeçalho.
        var dateCount = 0, after = [];
        cells.forEach(function (c) {
          if (dateCount >= 2) { after.push(c); return; }
          var found = c.str.match(/\d{2}\/\d{2}\/\d{4}/g);
          if (found) dateCount += found.length;
        });
        if (after.length && justX != null) {
          disciplina = clean(after.filter(function (c) { return c.x < justX - 3; }).map(function (c) { return c.str; }).join(' '));
          justificativa = clean(after.filter(function (c) { return c.x >= justX - 3; }).map(function (c) { return c.str; }).join(' '));
        } else {
          var rest = clean(m[5]);
          var md = /^(Todas as Disciplinas)\s*(.*)$/i.exec(rest);
          if (md) { disciplina = md[1]; justificativa = md[2]; } else { justificativa = rest; }
        }
        records.push({
          turma: turma,
          codigo: m[1],
          aluno: clean(m[2]),
          de: Math.min(de, ate),
          ate: Math.max(de, ate),
          disciplina: disciplina,
          justificativa: justificativa,
          origem: sourceName + ' (pág. ' + (pageIdx + 1) + ')'
        });
      });
    });
    return records;
  }

  /** Lê um PDF (ArrayBuffer) usando o pdf.js já carregado. */
  function parsePdf(pdfjsLib, data, sourceName) {
    return pdfjsLib.getDocument({ data: new Uint8Array(data), isEvalSupported: false }).promise.then(function (doc) {
      var pages = [];
      var chain = Promise.resolve();
      for (var p = 1; p <= doc.numPages; p++) {
        (function (n) {
          chain = chain.then(function () {
            return doc.getPage(n).then(function (page) { return page.getTextContent(); })
              .then(function (tc) { pages.push(groupLines(tc.items)); });
          });
        })(p);
      }
      return chain.then(function () { return parseReportLines(pages, sourceName); });
    });
  }

  /* ---------------- CSV (planilha exportada) ---------------- */

  function decodeText(buffer) {
    var bytes = new Uint8Array(buffer);
    var text;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (e) {
      text = new TextDecoder('windows-1252').decode(bytes);
    }
    return text.replace(/^﻿/, '');
  }

  function parseCsvText(text) {
    var firstLine = text.split(/\r?\n/, 1)[0];
    var sep = (firstLine.split(';').length >= firstLine.split(',').length) ? ';' : ',';
    var rows = [], row = [], field = '', inQ = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (inQ) {
        if (ch === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false;
        } else field += ch;
      } else if (ch === '"') inQ = true;
      else if (ch === sep) { row.push(field); field = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(field); rows.push(row); row = []; field = '';
      } else field += ch;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows;
  }

  function parseCsv(buffer, sourceName) {
    var rows = parseCsvText(decodeText(buffer));
    if (!rows.length) return [];
    var head = rows[0].map(normName);
    function col(re) { for (var i = 0; i < head.length; i++) if (re.test(head[i])) return i; return -1; }
    var iTurma = col(/^TURMA/), iAluno = col(/^ALUNO|^NOME/), iCod = col(/^CODIGO|^MATRICULA/),
        iDe = col(/^DATA DE$|^DATA INICIO|^DE$/), iAte = col(/^DATA ATE|^DATA FIM|^ATE$/),
        iDisc = col(/^DISCIPLINA/), iJust = col(/^JUSTIFICATIVA/);
    if (iAluno < 0 || iDe < 0 || iAte < 0) {
      throw new Error('CSV sem as colunas esperadas (Aluno, Data de, Data até).');
    }
    var out = [];
    for (var r = 1; r < rows.length; r++) {
      var x = rows[r];
      var de = parseDate(x[iDe]), ate = parseDate(x[iAte]);
      if (!clean(x[iAluno]) || de == null || ate == null) continue;
      out.push({
        turma: iTurma >= 0 ? clean(x[iTurma]) : '',
        codigo: iCod >= 0 ? clean(x[iCod]) : '',
        aluno: clean(x[iAluno]),
        de: Math.min(de, ate),
        ate: Math.max(de, ate),
        disciplina: iDisc >= 0 ? clean(x[iDisc]) : '',
        justificativa: iJust >= 0 ? clean(x[iJust]) : '',
        origem: sourceName + ' (linha ' + (r + 1) + ')'
      });
    }
    return out;
  }

  /* ---------------- Cruzamento ---------------- */

  /** "EF8, em1" -> ["EF8","EM1"]; vazio = todas as turmas */
  function parseTurmaFilter(s) {
    return clean(s).split(/[,;]+/).map(function (t) { return normName(t).replace(/\s+/g, ''); }).filter(Boolean);
  }

  function turmaMatches(turma, filters) {
    if (!filters.length) return true;
    var t = normName(turma).replace(/\s+/g, '');
    return filters.some(function (f) { return t.indexOf(f) === 0; });
  }

  /**
   * provas: [{data: aaaammdd, turmas: "EF8, EF9", descricao: "..."}]
   * Retorna uma linha por (aluno, prova) com os atestados que cobrem a data.
   */
  function crossCheck(records, provas) {
    var results = [];
    provas.forEach(function (prova, idx) {
      if (prova.data == null) return;
      var filters = parseTurmaFilter(prova.turmas);
      var byStudent = {};
      records.forEach(function (r) {
        if (r.de > prova.data || r.ate < prova.data) return;
        if (!turmaMatches(r.turma, filters)) return;
        var key = (r.codigo || normName(r.aluno)) + '|' + r.turma;
        if (!byStudent[key]) {
          byStudent[key] = {
            provaIndex: idx, provaData: prova.data, provaDescricao: prova.descricao || '',
            turma: r.turma, codigo: r.codigo, aluno: r.aluno, atestados: []
          };
          results.push(byStudent[key]);
        }
        var dup = byStudent[key].atestados.some(function (a) { return a.de === r.de && a.ate === r.ate; });
        if (!dup) byStudent[key].atestados.push(r);
      });
    });
    results.sort(function (a, b) {
      return (a.provaData - b.provaData) || a.provaIndex - b.provaIndex ||
        a.turma.localeCompare(b.turma, 'pt-BR') || a.aluno.localeCompare(b.aluno, 'pt-BR');
    });
    return results;
  }

  var api = {
    parseDate: parseDate, parseIsoDate: parseIsoDate, formatDate: formatDate,
    groupLines: groupLines, parseReportLines: parseReportLines, parsePdf: parsePdf,
    parseCsv: parseCsv, parseCsvText: parseCsvText, decodeText: decodeText,
    parseTurmaFilter: parseTurmaFilter, turmaMatches: turmaMatches, crossCheck: crossCheck
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Atestados = api;
})(typeof window !== 'undefined' ? window : this);
