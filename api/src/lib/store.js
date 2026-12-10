const { TableClient, odata } = require('@azure/data-tables');
const { HttpError } = require('./http');

const clients = {};
const ready = {};

async function table(name) {
  const conn = process.env.STORAGE_CONNECTION_STRING;
  if (!conn) throw new HttpError(500, 'Paramètre STORAGE_CONNECTION_STRING manquant');
  if (!clients[name]) {
    const local = /UseDevelopmentStorage|127\.0\.0\.1|localhost/i.test(conn);
    clients[name] = TableClient.fromConnectionString(conn, name, { allowInsecureConnection: local });
    ready[name] = clients[name].createTable().catch((e) => {
      if (e.statusCode !== 409) {
        delete clients[name];
        throw e;
      }
    });
  }
  await ready[name];
  return clients[name];
}

async function listAll(name, partitionKey) {
  const t = await table(name);
  const out = [];
  const iter = t.listEntities({ queryOptions: { filter: odata`PartitionKey eq ${partitionKey}` } });
  for await (const e of iter) out.push(e);
  return out;
}

async function getOne(name, partitionKey, rowKey) {
  const t = await table(name);
  try {
    return await t.getEntity(partitionKey, rowKey);
  } catch (e) {
    if (e.statusCode === 404) return null;
    throw e;
  }
}

async function upsert(name, entity) {
  const t = await table(name);
  await t.upsertEntity(clean(entity), 'Replace');
}

async function replaceIfMatch(name, entity, etag) {
  const t = await table(name);
  await t.updateEntity(clean(entity), 'Replace', { etag });
}

async function removeOne(name, partitionKey, rowKey) {
  const t = await table(name);
  try {
    await t.deleteEntity(partitionKey, rowKey);
  } catch (e) {
    if (e.statusCode !== 404) throw e;
  }
}

// Table Storage n'accepte pas null/undefined : on retire ces propriétés.
function clean(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== null && v !== undefined) out[k] = v;
  }
  return out;
}

module.exports = { listAll, getOne, upsert, replaceIfMatch, removeOne };
