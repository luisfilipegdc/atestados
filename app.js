/* Interface. Todos os dados ficam apenas em memória (nada de localStorage/servidor). */
(function () {
  'use strict';
  var A = window.Atestados;
  var pdfjsLib = window.pdfjsLib;
  // O worker é carregado como <script> (vendor/pdf.worker.min.js), o que permite
  // abrir a página direto do computador (file://), sem servidor.

  var state = { files: [], results: [] }; // files: [{name, records, error}]

  var $ = function (id) { return document.getElementById(id); };
  var el = function (tag, attrs, children) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'text') e.textContent = attrs[k];
      else if (k === 'class') e.className = attrs[k];
      else e.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) e.appendChild(c); });
    return e;
  };

  /* ---------- Arquivos ---------- */

  function readFile(file) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(fr.result); };
      fr.onerror = function () { reject(fr.error); };
      fr.readAsArrayBuffer(file);
    });
  }

  function addFiles(fileList) {
    var files = Array.prototype.slice.call(fileList);
    if (!files.length) return;
    $('loadStatus').textContent = 'Lendo arquivo(s)…';
    Promise.all(files.map(function (f) {
      return readFile(f).then(function (buf) {
        var isPdf = /\.pdf$/i.test(f.name) || f.type === 'application/pdf';
        return isPdf ? A.parsePdf(pdfjsLib, buf, f.name) : A.parseCsv(buf, f.name);
      }).then(function (records) {
        return { name: f.name, records: records, error: records.length ? null : 'Nenhum atestado encontrado neste arquivo.' };
      }, function (err) {
        console.error(err);
        return { name: f.name, records: [], error: 'Não foi possível ler: ' + (err && err.message || err) };
      });
    })).then(function (loaded) {
      loaded.forEach(function (l) {
        state.files = state.files.filter(function (x) { return x.name !== l.name; });
        state.files.push(l);
      });
      $('loadStatus').textContent = '';
      renderFiles();
      update();
    });
  }

  function allRecords() {
    return state.files.reduce(function (acc, f) { return acc.concat(f.records); }, []);
  }

  function renderFiles() {
    var ul = $('fileList');
    ul.innerHTML = '';
    state.files.forEach(function (f) {
      var turmas = {};
      f.records.forEach(function (r) { turmas[r.turma] = 1; });
      var info = f.error ? f.error :
        f.records.length + ' atestados · ' + Object.keys(turmas).length + ' turmas';
      var rm = el('button', { type: 'button', class: 'link', title: 'Remover', text: 'remover' });
      rm.onclick = function () {
        state.files = state.files.filter(function (x) { return x !== f; });
        renderFiles(); update();
      };
      ul.appendChild(el('li', { class: f.error ? 'error' : '' }, [
        el('strong', { text: f.name }), el('span', { text: ' — ' + info + ' ' }), rm
      ]));
    });
    var dl = $('turmasList');
    dl.innerHTML = '';
    var set = {};
    allRecords().forEach(function (r) { if (r.turma) set[r.turma.split(' ')[0]] = 1; });
    Object.keys(set).sort().forEach(function (t) { dl.appendChild(el('option', { value: t })); });
  }

  /* ---------- Datas de prova ---------- */

  function addProvaRow(data) {
    var tr = el('tr');
    var date = el('input', { type: 'date' });
    var turmas = el('input', { type: 'text', list: 'turmasList', placeholder: 'Todas' });
    var desc = el('input', { type: 'text', placeholder: 'ex.: Avaliação trimestral' });
    if (data) { date.value = data.date || ''; turmas.value = data.turmas || ''; desc.value = data.desc || ''; }
    var rm = el('button', { type: 'button', class: 'link', title: 'Remover data', text: '✕' });
    rm.onclick = function () { tr.remove(); if (!$('provas').children.length) addProvaRow(); update(); };
    [date, turmas, desc].forEach(function (i) { i.addEventListener('input', update); });
    tr.appendChild(el('td', null, [date]));
    tr.appendChild(el('td', null, [turmas]));
    tr.appendChild(el('td', null, [desc]));
    tr.appendChild(el('td', null, [rm]));
    $('provas').appendChild(tr);
    return date;
  }

  function getProvas() {
    return Array.prototype.map.call($('provas').children, function (tr) {
      var inputs = tr.querySelectorAll('input');
      return { data: A.parseIsoDate(inputs[0].value), turmas: inputs[1].value, descricao: inputs[2].value.trim() };
    });
  }

  /* ---------- Resultado ---------- */

  function provaLabel(r) {
    return A.formatDate(r.provaData) + (r.provaDescricao ? ' — ' + r.provaDescricao : '');
  }

  function periodo(a) {
    return a.de === a.ate ? A.formatDate(a.de) : A.formatDate(a.de) + ' a ' + A.formatDate(a.ate);
  }

  function filtered() {
    var q = $('search').value.trim().normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
    if (!q) return state.results;
    return state.results.filter(function (r) {
      return (r.aluno + ' ' + r.turma + ' ' + r.codigo).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().indexOf(q) >= 0;
    });
  }

  function update() {
    var records = allRecords();
    var provas = getProvas();
    var validProvas = provas.filter(function (p) { return p.data != null; });
    state.results = A.crossCheck(records, provas);
    var list = filtered();
    var box = $('results');
    box.innerHTML = '';
    $('exportCsv').disabled = $('print').disabled = !list.length;

    if (!records.length) { $('summary').textContent = 'Envie o relatório de atestados para começar.'; return; }
    if (!validProvas.length) { $('summary').textContent = 'Informe ao menos uma data de prova.'; return; }

    var alunos = {};
    state.results.forEach(function (r) { alunos[r.codigo || r.aluno] = 1; });
    $('summary').textContent = state.results.length
      ? Object.keys(alunos).length + ' aluno(s) com atestado cobrindo a data da prova' +
        (list.length !== state.results.length ? ' · mostrando ' + list.length + ' pelo filtro' : '') + '.'
      : 'Nenhum aluno com atestado nas datas informadas.';

    // Agrupa por prova
    var groups = [];
    list.forEach(function (r) {
      var g = groups[groups.length - 1];
      if (!g || g.idx !== r.provaIndex) { g = { idx: r.provaIndex, label: provaLabel(r), turmas: provas[r.provaIndex].turmas, rows: [] }; groups.push(g); }
      g.rows.push(r);
    });

    groups.forEach(function (g) {
      var title = 'Prova de ' + g.label + (g.turmas.trim() ? ' · turmas: ' + g.turmas.trim() : '') + ' · ' + g.rows.length + ' aluno(s)';
      var tbody = el('tbody');
      g.rows.forEach(function (r) {
        tbody.appendChild(el('tr', null, [
          el('td', { text: r.turma }),
          el('td', { text: r.codigo }),
          el('td', { text: r.aluno }),
          el('td', { text: r.atestados.map(periodo).join('; ') }),
          el('td', { text: uniq(r.atestados.map(function (a) { return a.disciplina; })).join('; ') }),
          el('td', { class: 'just', text: uniq(r.atestados.map(function (a) { return a.justificativa; })).join('; ') })
        ]));
      });
      box.appendChild(el('h3', { text: title }));
      box.appendChild(el('div', { class: 'table-wrap' }, [el('table', { class: 'results' }, [
        el('thead', null, [el('tr', null, ['Turma', 'Código', 'Aluno', 'Período do atestado', 'Disciplina', 'Justificativa'].map(function (h) { return el('th', { text: h }); }))]),
        tbody
      ])]));
    });
  }

  function uniq(arr) {
    return arr.filter(function (v, i) { return v && arr.indexOf(v) === i; });
  }

  function exportCsv() {
    var list = filtered();
    var q = function (v) { v = String(v == null ? '' : v); return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var lines = [['Data da prova', 'Descrição', 'Turma', 'Código', 'Aluno', 'Período do atestado', 'Disciplina', 'Justificativa'].join(';')];
    list.forEach(function (r) {
      lines.push([A.formatDate(r.provaData), r.provaDescricao, r.turma, r.codigo, r.aluno,
        r.atestados.map(periodo).join(' | '),
        uniq(r.atestados.map(function (a) { return a.disciplina; })).join(' | '),
        uniq(r.atestados.map(function (a) { return a.justificativa; })).join(' | ')].map(q).join(';'));
    });
    // BOM para o Excel reconhecer acentos; ";" é o separador do Excel em português.
    var blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var a = el('a', { href: URL.createObjectURL(blob), download: 'alunos-atestado-dia-da-prova.csv' });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  /* ---------- Eventos ---------- */

  $('files').addEventListener('change', function (e) { addFiles(e.target.files); e.target.value = ''; });
  var drop = $('drop');
  ['dragenter', 'dragover'].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
  ['dragleave', 'drop'].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
  drop.addEventListener('drop', function (e) { addFiles(e.dataTransfer.files); });
  $('addProva').onclick = function () { addProvaRow().focus(); };
  $('search').addEventListener('input', update);
  $('exportCsv').onclick = exportCsv;
  $('print').onclick = function () { window.print(); };

  addProvaRow();
  update();
})();
