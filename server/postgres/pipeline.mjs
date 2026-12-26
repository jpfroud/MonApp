/** Plusieurs instructions préparées dans un même envoi, au-dessus du protocole de « pg ». */
const numbers = new Set([20, 21, 23, 700, 701, 1700]);
function decode(value, type) {
  if (value === null) return null;
  if (numbers.has(type)) {
    const number = Number(value);
    return type === 20 && !Number.isSafeInteger(number) ? BigInt(value) : number;
  }
  if (type === 16) return value === 't' ? 1 : 0;
  if (type === 17) return new Uint8Array(Buffer.from(value.slice(2), 'hex'));
  return value;
}

/** Plusieurs instructions en un seul aller-retour. Hors transaction, PostgreSQL les valide ou les annule ensemble. */
export class Pipeline {
  constructor(steps, named, done) { this.steps = steps; this.named = named; this.done = done; this.results = []; this.current = { rows: [], count: 0 }; }
  submit(connection) {
    this.fresh = [];
    this.accepted = 0; // Une requête acceptée puis refusée à l’exécution reste préparée.
    this.connection = connection;
    connection.on('parseComplete', this.count_ = () => { this.accepted++; });
    connection.stream.cork();
    for (const { name = '', text, values = [] } of this.steps) {
      if (!name || !this.named.has(name)) { connection.parse({ name, text, types: [] }); this.fresh.push(name); if (name) this.named.add(name); }
      connection.bind({ statement: name, values: values.map(value => value instanceof Uint8Array ? Buffer.from(value) : value), binary: false, valueMapper: value => value });
      connection.describe({ type: 'P', name: '' });
      connection.execute({ portal: '' });
    }
    connection.sync();
    connection.stream.uncork();
  }
  handleRowDescription({ fields }) { this.types = fields.map(field => field.dataTypeID); }
  handleDataRow({ fields }) { this.current.rows.push(fields.map((value, index) => decode(value, this.types[index]))); }
  handleCommandComplete({ text }) {
    this.current.count = Number(/(\d+)$/u.exec(text)?.[1] ?? 0);
    this.results.push(this.current);
    this.current = { rows: [], count: 0 };
  }
  handleEmptyQuery() { this.results.push(this.current); }
  handleError(error) {
    this.failed = true;
    // Encore en attente derrière une autre quand la liaison tombe : rien n’est parti.
    if (this.connection) { this.connection.off('parseComplete', this.count_); for (const name of this.fresh.slice(this.accepted)) this.named.delete(name); }
    this.done(Object.assign(error, { rank: this.results.length }));
  }
  handleReadyForQuery() { this.connection.off('parseComplete', this.count_); if (!this.failed) this.done(null, this.results); }
}

