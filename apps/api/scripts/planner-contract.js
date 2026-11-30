// Development/test tooling only: canonical OpenAPI schemas, never runtime DTOs.
// Keep this module name and plannerResponses for existing planner consumers.
import { readFileSync } from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import { parse } from 'yaml';

export const contract = parse(readFileSync(new URL('../../../docs/api/openapi.yaml', import.meta.url), 'utf8'));
const ajv = new Ajv2020({ allErrors: true, strict: false });
const base = 'urn:sih:public-api';
const resolve = reference => {
  if (!reference.startsWith('#/')) throw new Error(`Unsupported contract reference: ${reference}`);
  return reference.slice(2).split('/').map(part => part.replace(/~1/g, '/').replace(/~0/g, '~'))
    .reduce((node, part) => {
      if (!node || !Object.hasOwn(node, part)) throw new Error(`Missing contract reference: ${reference}`);
      return node[part];
    }, contract);
};
const schemas = [...Object.values(contract.components.schemas)];
const pointers = new WeakMap();
const walk = (value, pointer = '') => {
  if (!value || typeof value !== 'object') return;
  pointers.set(value, pointer);
  if (value.$ref) resolve(value.$ref);
  if (value.schema) schemas.push(value.schema);
  for (const [key, child] of Object.entries(value)) walk(child, pointer + '/' + key.replace(/~/g, '~0').replace(/\//g, '~1'));
};
walk(contract);
for (const schema of schemas) {
  if (!ajv.validateSchema(schema)) throw new Error(ajv.errorsText());
}
ajv.addSchema(contract, base);
const compile = schema => ajv.compile({ $ref: base + '#' + pointers.get(schema) });
// Compile every component and wire schema, not only those reached by planner.
for (const schema of schemas) compile(schema);
const dereference = value => value?.$ref ? resolve(value.$ref) : value;
export const operationResponses = {};
export const operationRequests = {};
for (const item of Object.values(contract.paths)) {
  for (const method of ['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace']) {
    const operation = item[method];
    if (!operation) continue;
    operationResponses[operation.operationId] = Object.fromEntries(Object.entries(operation.responses).map(([status, reference]) => {
      const response = dereference(reference);
      return [status, compile(response.content['application/json'].schema)];
    }));
    operationRequests[operation.operationId] = Object.fromEntries(Object.entries(dereference(operation.requestBody)?.content || {})
      .map(([media, content]) => [media, compile(content.schema)]));
    for (const parameter of [...(item.parameters || []), ...(operation.parameters || [])]) compile(dereference(parameter).schema);
  }
}
export const plannerResponses = operationResponses.getAttendancePlanner;
