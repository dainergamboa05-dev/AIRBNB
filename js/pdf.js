// Generador PDF mínimo (A4, Helvetica), sin librerías
const W = 595, H = 842, M = 48;
const width = (t, size) => [...t].reduce((s, c) => s + (' .,:;·il'.includes(c) ? 278 : '-()fr'.includes(c) ? 333 : c >= 'A' && c <= 'Z' ? 680 : 550), 0) * size / 1000;
const safe = (t) => String(t).replace(/[–—−]/g, '-').replace(/[^\x20-\x7e\xa0-\xff]/g, ' ').replace(/([\\()])/g, '\\$1');

export function createPdf() {
  const pages = [];
  let y;
  const page = () => { pages.push([]); y = H - M; };
  const text = (t, x, size = 10, bold = false, gray = 0.12) => pages.at(-1).push(`BT /F${bold ? 2 : 1} ${size} Tf ${gray} g ${x.toFixed(1)} ${y.toFixed(1)} Td (${safe(t)}) Tj ET`);
  const line = () => pages.at(-1).push(`0.82 G 0.6 w ${M} ${y} m ${W - M} ${y} l S`);
  const space = (n) => { y -= n; if (y < M + 20) page(); };
  const paragraph = (t, size = 9.5, gray = 0.4) => {
    let row = '';
    for (const word of String(t).split(' ')) {
      if (row && width(`${row} ${word}`, size) > W - 2 * M) { text(row, M, size, false, gray); space(size + 4); row = word; }
      else row = row ? `${row} ${word}` : word;
    }
    text(row, M, size, false, gray); space(size + 6);
  };
  const heading = (t) => { if (y < 160) page(); space(14); text(t, M, 13, true); y -= 8; line(); space(16); };
  // cols: [título, ancho, alineado a la derecha]
  const table = (cols, rows) => {
    const draw = (cells, bold, gray) => {
      let x = M;
      cells.forEach((cell, i) => {
        const [, w, right] = cols[i];
        let t = String(cell);
        while (t.length > 3 && width(t, 9) > w - 6) t = `${t.slice(0, -4)}...`;
        text(t, right ? x + w - width(t, 9) : x, 9, bold, gray);
        x += w;
      });
    };
    const head = () => { draw(cols.map((c) => c[0]), true, 0.4); y -= 6; line(); space(14); };
    head();
    if (!rows.length) paragraph('Sin registros en este periodo.');
    for (const r of rows) {
      if (y < M + 34) { page(); head(); }
      draw(r, false, 0.12); space(15);
    }
    space(6);
  };
  const save = (name) => {
    const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'];
    const kids = pages.map((ops, i) => {
      y = 24;
      pages.push(ops);
      text(`Vista Alta · Informe económico · Página ${i + 1} de ${pages.length - 1}`, M, 8, false, 0.55);
      pages.pop();
      const stream = ops.join('\n');
      const id = objects.length + 1;
      objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${id + 1} 0 R >>`, `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
      return `${id} 0 R`;
    });
    objects[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`;
    let out = '%PDF-1.4\n';
    const offsets = objects.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
    const xref = out.length;
    out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
    const blob = new Blob([Uint8Array.from(out, (c) => c.charCodeAt(0))], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  page();
  return { text, paragraph, heading, table, space, save };
}
