'use strict';

const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');

const root = path.resolve(__dirname, '..');
const frontend = path.join(root, 'converge_frontend');
const server = path.join(root, 'converge_server');
const dbPort = 55432;
const localUrl = 'http://localhost:5173';

function run(file, args, options = {}) {
    const result = spawnSync(file, args, { encoding: 'utf8', stdio: 'inherit', ...options });
    if (result.error) throw result.error;
    if (result.status !== 0) {
        throw new Error(result.stderr?.trim() || path.basename(file) + ' failed. See the message above.');
    }
    return result.stdout?.trim();
}

function listening(port, host) {
    return new Promise(resolve => {
        const socket = net.createConnection(port, host);
        const finish = open => { socket.destroy(); resolve(open); };
        socket.once('connect', () => finish(true));
        socket.once('error', () => finish(false));
    });
}

function protectedPassword(folder) {
    const file = path.join(folder, 'postgres.dpapi');
    const ps = path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
    const exec = (code, input) => run(ps, ['-NoProfile', '-NonInteractive', '-Command',
        "$ErrorActionPreference='Stop'; " + code], {input, stdio: 'pipe'});
    if (!fs.existsSync(file)) {
        if (fs.existsSync(path.join(folder, 'data', 'PG_VERSION'))) {
            throw new Error('The local database already exists but its credential file is missing. Restore postgres.dpapi from your local backup.');
        }
        const encrypted = exec('ConvertTo-SecureString ([Console]::In.ReadToEnd()) -AsPlainText -Force | ConvertFrom-SecureString', crypto.randomBytes(32).toString('hex'));
        fs.writeFileSync(file, encrypted, { flag: 'wx' });
    }
    return exec("$s = ConvertTo-SecureString ([Console]::In.ReadToEnd()); [PSCredential]::new('postgres',$s).GetNetworkCredential().Password",
        fs.readFileSync(file, 'utf8'));
}

async function main() {
    if (process.platform !== 'win32') throw new Error('Use this launcher on your Windows development PC.');
    const state = path.join(process.env.LOCALAPPDATA, 'ConvergeERP', 'sales-dev');
    const data = path.join(state, 'data');
    const bin = path.join(process.env.ProgramFiles, 'PostgreSQL', '18', 'bin');
    const pg = name => path.join(bin, name + '.exe');
    const dump = path.join(root, 'converge_dev.dump');
    for (const file of [pg('initdb'), dump, path.join(root, 'appsettings.json'), path.join(frontend,'package-lock.json'), path.join(server,'converge_server.csproj')]) {
        if (!fs.existsSync(file)) throw new Error('Required file missing: ' + file + '. Extract the launcher beside the project README and install PostgreSQL 18.');
    }
    for (const port of [5090, 5173]) {
        if (await listening(port,'127.0.0.1') || await listening(port,'::1')) {
            throw new Error('Port ' + port + ' is occupied. Close the old ERP terminals before opening this launcher.');
        }
    }
    run('dotnet', ['--version'], {cwd:server});
    if (!fs.existsSync(path.join(frontend,'node_modules','vite','bin','vite.js'))) {
        run('cmd.exe', ['/d','/c','npm.cmd ci'], {cwd:frontend});
    }
    fs.mkdirSync(state,{recursive:true});
    const secret = protectedPassword(state);
    if (!/^[a-f0-9]{64}$/.test(secret)) throw new Error('Could not unlock the local database credential.');
    const pgEnv = {...process.env, PGPASSWORD:secret, PGCONNECT_TIMEOUT:'4'};
    const pgArgs = ['-h','127.0.0.1','-p',String(dbPort),'-U','postgres','-w'];
    const query = (database,sql) => run(pg('psql'), [...pgArgs,'-XAt','-v','ON_ERROR_STOP=1','-d',database,'-c',sql], {env:pgEnv,stdio:'pipe'});

    if (!fs.existsSync(path.join(data,'PG_VERSION'))) {
        console.log('Preparing your private local development database...');
        const pwFile = path.join(state,crypto.randomUUID()+'.tmp');
        fs.writeFileSync(pwFile,secret+'\n',{flag:'wx'});
        try {
            run(pg('initdb'), ['-D',data,'-U','postgres','--encoding=UTF8','--locale=C','--auth=scram-sha-256','--pwfile='+pwFile]);
        } finally { fs.unlinkSync(pwFile); }
    }
    if (!await listening(dbPort,'127.0.0.1')) {
        run(pg('pg_ctl'), ['-D',data,'-l',path.join(state,'postgres.log'),'-o','-h 127.0.0.1 -p '+dbPort,'-w','start']);
    }
    const actual = query('postgres','SHOW data_directory');
    if (path.resolve(actual).toLowerCase() !== path.resolve(data).toLowerCase()) throw new Error('Port 55432 belongs to another PostgreSQL instance.');
    if (!query('postgres',"SELECT 1 FROM pg_database WHERE datname='converge_dev'")) {
        const staging = 'erp_initial_restore';
        if (!query('postgres',"SELECT 1 FROM pg_database WHERE datname='erp_initial_restore'")) {
            run(pg('createdb'),[...pgArgs,staging],{env:pgEnv});
        }
        if (!query(staging,"SELECT 1 FROM information_schema.tables WHERE table_schema='public' LIMIT 1")) {
            console.log('Restoring the developer backup into the new local database...');
            run(pg('pg_restore'),[...pgArgs,'--no-owner','--no-acl','--single-transaction','-d',staging,dump],{env:pgEnv});
        }
        if (query(staging,'SELECT count(*) FROM "Users" WHERE "Username" = \'salesteam\'') !== '1') {
            throw new Error('The backup must contain the salesteam account.');
        }
        query('postgres','ALTER DATABASE erp_initial_restore RENAME TO converge_dev');
    }
    const settingsFile = path.join(server,'appsettings.json');
    if (!fs.existsSync(settingsFile)) fs.copyFileSync(path.join(root,'appsettings.json'),settingsFile,fs.constants.COPYFILE_EXCL);
    const env = {...process.env,
        ConnectionStrings__DefaultConnection:'Host=127.0.0.1;Port='+dbPort+';Database=converge_dev;Username=postgres;Password='+secret,
        Jwt__Key:crypto.createHmac('sha256',secret).update('ERP local JWT').digest('hex')
    };
    console.log('Starting the API. Leave this window open.');
    const api = spawn('dotnet',['run','--launch-profile','http'],{cwd:server,env,stdio:'inherit'});
    let startError;
    api.once('error',err=>{startError=err;});
    try {
        let ready = false;
        for (let i=0;i<180;i++) {
            if (startError) throw startError;
            if (api.exitCode !== null) throw new Error('The API exited during startup. See its output above.');
            try {
                const res = await fetch('http://localhost:5090/api/auth/login',{method:'POST',
                    headers:{'Content-Type':'application/json'},
                    body:JSON.stringify({username:'launcher-check-'+crypto.randomUUID(),password:'readiness-check'}),
                    signal:AbortSignal.timeout(3000)});
                if (res.status === 401 && (await res.json()).error === 'Invalid username or password.') {ready=true;break;}
                throw new Error('ERP login check returned HTTP '+res.status+'. See the API output above.');
            } catch (err) {
                if (err.message.startsWith('ERP login check')) throw err;
            }
            await delay(1000);
        }
        if (!ready) throw new Error('Timed out waiting for the ERP login endpoint.');
        console.log('Open '+localUrl+' and sign in as salesteam. Press Ctrl+C here when finished.');
        run(process.execPath,[path.join(frontend,'node_modules/vite/bin/vite.js'),'--host','localhost','--open'],{cwd:frontend});
    } finally {
        if (api.pid && api.exitCode === null) spawnSync('taskkill.exe',['/PID',String(api.pid),'/T','/F'],{stdio:'ignore'});
    }
}
main().catch(err=>{console.error('\n'+err.message);process.exitCode=1;});
