// Isolated real Nginx → Nest transport check. No database or credentials are used.
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
const prefix = `dp-proxy-${randomUUID().slice(0, 8)}`;
const network = `${prefix}-network`,
  server = `${prefix}-server`,
  web = `${prefix}-web`;
const nodeImage = 'node:24.22.2-bookworm-slim';
function docker(...args: string[]) {
  return execFileSync('docker', args, {
    encoding: 'utf8',
    timeout: 60000,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}
let networkCreated = false,
  serverCreated = false,
  webCreated = false;
try {
  docker(
    'network',
    'create',
    '--subnet',
    '172.30.43.0/24',
    '--gateway',
    '172.30.43.1',
    network,
  );
  networkCreated = true;
  docker(
    'run',
    '-d',
    '--name',
    server,
    '--network',
    network,
    '--network-alias',
    'server',
    '--ip',
    '172.30.43.3',
    '-v',
    `${resolve('dist')}:/app/dist:ro`,
    '-v',
    `${resolve('node_modules')}:/app/node_modules:ro`,
    '-e',
    'TRUSTED_PROXY_IPS=172.30.43.2',
    '-e',
    'APP_ORIGIN=http://proxy-test.invalid',
    nodeImage,
    'node',
    '-e',
    "require('/app/dist/apps/server/src/application.js').createApplication(true).then(app=>app.listen(3000,'0.0.0.0'))",
  );
  serverCreated = true;
  docker(
    'run',
    '-d',
    '--name',
    web,
    '--network',
    network,
    '--ip',
    '172.30.43.2',
    '-p',
    '127.0.0.1::8080',
    '-e',
    'PROXY_GATEWAY_IP=172.30.43.1',
    '-e',
    'NGINX_ENVSUBST_FILTER=^PROXY_GATEWAY_IP$',
    '-v',
    `${resolve('deployment/nginx/default.conf')}:/etc/nginx/templates/default.conf.template:ro`,
    'nginxinc/nginx-unprivileged:1.28.0-alpine',
  );
  webCreated = true;
  const port = docker('port', web, '8080/tcp').split(':').at(-1)!;
  const base = `http://127.0.0.1:${port}`;
  for (let index = 0; ; index++) {
    const ready = await fetch(base + '/api/v1/auth/refresh', {
      method: 'POST',
      headers: { Origin: 'http://proxy-test.invalid' },
    })
      .then(async (response) => {
        await response.arrayBuffer();
        return response.status === 401;
      })
      .catch(() => false);
    if (ready) break;
    assert.ok(index < 40, '隔离代理链未就绪');
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  async function refresh(ip: string) {
    const response = await fetch(base + '/api/v1/auth/refresh', {
      method: 'POST',
      headers: { Origin: 'http://proxy-test.invalid', 'X-Forwarded-For': ip },
    });
    await response.arrayBuffer();
    return response.status;
  }
  for (let index = 0; index < 60; index++)
    assert.equal(await refresh('192.0.2.10'), 401);
  assert.equal(await refresh('192.0.2.10'), 429);
  assert.equal(await refresh('192.0.2.11'), 401);
  // Untrusted peer cannot change source by supplying any forwarding chain.
  const attacker = `const assert=require('node:assert/strict');(async()=>{for(let i=0;i<61;i++){const r=await fetch('http://${web}:8080/api/v1/auth/refresh',{method:'POST',headers:{Origin:'http://proxy-test.invalid','X-Forwarded-For':'198.51.100.'+(i+1)}});await r.arrayBuffer();assert.equal(r.status,i<60?401:429)}})().catch(()=>process.exit(1))`;
  docker(
    'run',
    '--rm',
    '--network',
    network,
    '--ip',
    '172.30.43.4',
    nodeImage,
    'node',
    '-e',
    attacker,
  );
  docker('exec', web, 'nginx', '-t');
  console.log(
    '真实 Nginx → Nest：来源隔离、超限429、非可信来源伪造头拒绝、模板启动及 nginx -t 通过',
  );
} finally {
  if (webCreated) docker('rm', '-f', web);
  if (serverCreated) docker('rm', '-f', server);
  if (networkCreated) docker('network', 'rm', network);
}
