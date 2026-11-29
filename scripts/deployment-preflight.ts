import 'dotenv/config';
import {deploymentPreflight} from '../src/lib/deployment/preflight';
const result=deploymentPreflight(process.env);
console.log(JSON.stringify({scope:'Configuration checks only; not clinical, regulatory or deployment approval.',...result},null,2));
if(!result.configurationValid)process.exitCode=1;
