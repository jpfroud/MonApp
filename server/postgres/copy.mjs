/** COPY … FROM STDIN au-dessus de « pg » : le seul chemin assez rapide pour reprendre une base entière. */
const special = /[\\\n\r\t]/gu;
const escapes = { '\\': '\\\\', '\n': '\\n', '\r': '\\r', '\t': '\\t' };
/** Une valeur dans le format texte de COPY. */
function field(value) {
  if (value === null) return '\\N';
  if (value instanceof Uint8Array) return `\\\\x${Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString('hex')}`;
  return String(value).replace(special, found => escapes[found]);
}
const portion = 1 << 20;

class Copy {
  constructor(sql, rows, done) { this.sql = sql; this.rows = rows; this.done = done; }
  submit(connection) { this.connection = connection; connection.query(this.sql); }
  handleCopyInResponse() { this.send().catch(error => { this.failure = error; this.connection.sendCopyFail('lecture interrompue'); }); }
  async send() {
    let lines = [];
    let size = 0;
    const push = async () => {
      this.connection.sendCopyFromChunk(Buffer.from(lines.join('')));
      lines = []; size = 0;
      const { stream } = this.connection;
      if (stream.writableNeedDrain) await new Promise((resolve, reject) => {
        const settle = () => { stream.off('drain', settle); stream.off('close', settle); if (this.refused || stream.destroyed) reject(new Error('COPY interrompu')); else resolve(); };
        stream.on('drain', settle).on('close', settle);
      });
    };
    for (const row of this.rows) {
      if (this.refused) return;
      const line = `${row.map(field).join('\t')}\n`;
      lines.push(line);
      if ((size += line.length) >= portion) await push();
    }
    if (this.refused) return;
    await push();
    this.connection.endCopyFrom();
  }
  handleRowDescription() {}
  handleDataRow() {}
  handleCommandComplete({ text }) { this.count = Number(/(\d+)$/u.exec(text)?.[1] ?? 0); }
  handleError(error) { this.refused = true; this.done(this.failure ?? error); this.done = undefined; }
  handleReadyForQuery() { this.done?.(null, this.count); }
}

/** `rows` : lignes en tableaux, dans l’ordre de `columns`. Rend le nombre de lignes écrites. */
export function copyInto(client, table, columns, rows) {
  const names = columns.map(name => `"${name}"`).join(', ');
  return new Promise((resolve, reject) => {
    client.query(new Copy(`COPY "${table}" (${names}) FROM STDIN`, rows, (error, count) => error ? reject(error) : resolve(count)));
  });
}
