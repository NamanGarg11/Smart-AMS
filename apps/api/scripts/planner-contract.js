// Development/test tooling only: canonical OpenAPI schemas, never runtime DTOs.
import { readFileSync } from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import { parse } from 'yaml';

export const contract = parse(readFileSync(new URL('../../../docs/api/openapi.yaml', import.meta.url), 'utf8'));
const ajv = new Ajv2020({ allErrors: true, strict: false });
const responses = contract.paths['/api/attendance/planner'].get.responses;
// The generator resolves OpenAPI references but does not reject every invalid
// JSON Schema type. Validate each canonical schema before compiling responses.
for (const schema of [...Object.values(contract.components.schemas),
  ...Object.values(contract.components.headers).map(header => header.schema),
  ...Object.values(responses).flatMap(response => Object.values(response.headers || {}).filter(header => header.schema).map(header => header.schema)),
  ...contract.paths['/api/attendance/planner'].get.parameters.map(parameter => parameter.schema)]) {
  if (!ajv.validateSchema(schema)) throw new Error(ajv.errorsText());
}
ajv.addSchema(contract, 'urn:sih:public-api');
export const plannerResponses = Object.fromEntries(Object.entries(responses)
  .map(([status, response]) => [status, ajv.compile({ $ref: `urn:sih:public-api${response.content['application/json'].schema.$ref}` })]));
