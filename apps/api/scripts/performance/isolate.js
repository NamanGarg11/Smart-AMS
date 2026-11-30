import { userInfo } from 'node:os';
// Evaluate before dependency imports: DEBUG/MONGOMS/NODE/credential/proxy and
// dotenv overrides from the invoking shell cannot redirect or log this run.
const path = process.env.PATH;
for (const name of Object.keys(process.env)) delete process.env[name];
process.env.PATH = path || '/usr/bin:/bin';
process.env.HOME = userInfo().homedir;
