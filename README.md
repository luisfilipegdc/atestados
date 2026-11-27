# Atestados × Datas de Prova

Página web que lê o relatório **"Abono de Faltas"** (PDF do Mannesoft Prime) e mostra
quais alunos tinham atestado cobrindo o dia da prova.

## Como usar

1. Baixe o projeto (botão **Code → Download ZIP** no GitHub) e descompacte.
2. Abra o arquivo `index.html` com dois cliques (Chrome, Edge ou Firefox). Não precisa instalar nada nem ter internet.
3. Arraste o PDF do relatório (pode ser mais de um: EF, EM…). Também aceita a planilha em CSV.
4. Informe as datas de prova. Em **Turmas** deixe vazio para todas ou digite o início do código
   (ex.: `EF8`, `EF9AM`, `EM1, EM2`).
5. A lista aparece na hora, agrupada por prova. Dá para filtrar, **exportar para Excel (CSV)** ou **imprimir**.

Regra do cruzamento: o aluno entra na lista quando `Data de ≤ data da prova ≤ Data até`.
Vários atestados do mesmo aluno que cobrem a mesma prova aparecem numa linha só.

## Privacidade

- Os arquivos são lidos **somente no seu navegador**; nada é enviado para servidor.
- Nada é salvo (nem no navegador): ao fechar ou recarregar a página, os dados somem.
- O `.gitignore` impede que PDFs/CSVs/planilhas com dados de alunos sejam enviados ao repositório.

## Arquivos

- `index.html`, `style.css`, `app.js` – interface.
- `parser.js` – leitura do PDF/CSV e cruzamento com as datas.
- `vendor/` – [pdf.js](https://mozilla.github.io/pdf.js/) 3.11.174 (licença Apache 2.0), incluído para funcionar offline.
