// For spreadsheet viewing: the protective tab remains in programmatic imports.
export function spreadsheetCsv(rows: readonly (readonly (string | null | undefined)[])[]): string {
  return '\ufeff' + rows.map(row => row.map(field => {
    const value = field ?? '';
    const text = /^\s*[=+\-@＝＋－＠]/u.test(value) || /^[\t\r\n]/.test(value) ? '\t' + value : value;
    return `"${text.replace(/"/g, '""')}"`;
  }).join(',')).join('\r\n') + '\r\n';
}
