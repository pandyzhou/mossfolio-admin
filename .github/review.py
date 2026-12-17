"""Run on a hosted runner only. Report categories and counts, never matched values."""
import collections
import io
import json
import os
import pathlib
import re
import subprocess
import sys
import tarfile
import tempfile
import zipfile

assert os.environ['RUNNER_ENVIRONMENT'] == 'github-hosted'
base = '97ae397a55493f5a9a0f02e4cdd3d9166908efc7'
repo = os.environ['GITHUB_REPOSITORY']
assert repo == 'pandyzhou/mossfolio-admin'
tmp = pathlib.Path(tempfile.mkdtemp(dir=os.environ['RUNNER_TEMP']))
scan = tmp/'review'
scan.mkdir()
alerts = collections.Counter()
counts = collections.Counter()

def run(*args):
    return subprocess.check_output(args)

def api(path):
    return run('gh','api',path)

def collect(kind, data):
    counts[kind] += 1
    dest = scan/kind
    dest.mkdir(exist_ok=True)
    (dest/(str(counts[kind])+'.txt')).write_bytes(data)

def metadata(mail):
    if not re.fullmatch(r'(?:129871596\+)?pandyzhou@users\.noreply\.github\.com', mail, re.I):
        alerts['non-noreply Git identity'] += 1

def leaks(kind, args):
    report=tmp/(kind+'.json')
    proc=subprocess.run([str(tmp.parent/'gitleaks'),*args,'--no-banner','--redact=100','--report-format=json','--report-path='+str(report),'--exit-code=19'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    if proc.returncode not in (0,19): raise RuntimeError('scan error '+kind+' '+str(proc.returncode))
    hits=json.loads(report.read_text())
    if proc.returncode and not hits: raise RuntimeError('incomplete report')
    for hit in hits:
        label = hit.get('File','')
        label = label.split('/')[-2] if kind!='git' and '/' in label else kind
        alerts['gitleaks '+kind+' '+label+' '+hit['RuleID']] += 1
    print(kind,'detector findings:',len(hits),flush=True)

def suspicious(path):
    return bool(re.search(r'(^|/)(?:\.env(?:\..*)?|id_(?:rsa|ed25519).*|\.npmrc|\.git-credentials|publish|known_hosts|\.ssh|admin\.db|data|drafts|\.git)(?:/|$)|\.(?:pem|p12|pfx|key|sqlite3?|db|kdbx|bak)$',path,re.I))

def source():
    assert run('git','rev-parse','origin/main').decode().strip()==base
    refs = run('git','rev-list',base).splitlines()
    print('Production commits:',len(refs),flush=True)
    seen=set()
    for ref in refs:
        for address in run('git','log','-1','--format=%ae%n%ce',ref).decode().splitlines(): metadata(address)
        collect('messages',run('git','log','-1','--format=%B',ref))
        for record in run('git','ls-tree','-r','-z',ref).split(b'\x00'):
            if not record: continue
            raw,path=record.split(b'\t',1)
            blob=raw.split()[-1]
            if suspicious(path.decode()): alerts['private file name']+=1
            if blob in seen: continue
            seen.add(blob)
            data=run('git','cat-file','blob',blob)
            if b'\0' in data: alerts['unexpected binary in git']+=1
            if re.search(rb'(?:[A-Za-z]:[\\/]Users[\\/]|/home/[^/\s]+/|/Users/[^/\s]+/|\b(?:\d{1,3}\.){3}\d{1,3}\b)',data.replace(b'127.0.0.1',b'')): alerts['host or personal path']+=1
            for mail in set(re.findall(rb'[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}',data)):
                if not mail.endswith((b'.invalid',b'@users.noreply.github.com')):alerts['non-placeholder email in source']+=1
            collect('source',path+b'\n'+data)
    leaks('git',['git','--log-opts=--full-history '+base,'.'])
    for runid in (50037884461,50032829600,50028391852,50027737922):
        entries=json.loads(api(f'repos/{repo}/actions/runs/{runid}/artifacts'))['artifacts']
        archives=[('logs',f'repos/{repo}/actions/runs/{runid}/logs')]
        archives += [('artifacts',f'repos/{repo}/actions/artifacts/{a["id"]}/zip') for a in entries if not a['expired']]
        for kind,path in archives:
            with zipfile.ZipFile(io.BytesIO(api(path))) as z:
                for info in z.infolist():
                    if info.is_dir():continue
                    if suspicious(info.filename):alerts['private artifact name']+=1
                    data=z.read(info)
                    if data.startswith(b'\x89PNG'):
                        counts['CI screenshots (fixture)']+=1
                    else:collect(kind, data)
    leaks('source-and-runs',['dir',str(scan)])

def images():
    url='ghcr.io/'+repo
    versions=json.loads(api('users/pandyzhou/packages/container/mossfolio-admin/versions?per_page=100'))
    assert 0<len(versions)<100
    tags=set()
    for v in versions:
        tags.update(v['metadata']['container']['tags'])
    print('Registry versions:',len(versions),'tag count:',len(tags),flush=True)
    assert base in tags and 'main' in tags
    seen=set()
    for tag in sorted(tags):
        if not re.fullmatch('main|[a-f0-9]{40}',tag): raise ValueError('unknown tag')
        image=url+':'+tag
        run('docker','pull','--quiet',image)
        config=json.loads(run('docker','image','inspect',image))[0]
        if config['Id'] in seen:continue
        seen.add(config['Id'])
        print('Reviewing',tag,config['Id'],flush=True)
        collect('config',json.dumps(config['Config']).encode())
        collect('commands',run('docker','history','--no-trunc','--format','{{.CreatedBy}}',image))
        archive=tmp/'image.tar'
        run('docker','save','-o',str(archive),image)
        with tarfile.open(archive) as t:
            manifest=json.load(t.extractfile('manifest.json'))[0]
            for layer in manifest['Layers']:
                with tarfile.open(fileobj=t.extractfile(layer),mode='r|*') as files:
                    for item in files:
                        if not item.isfile():continue
                        name=item.name.removeprefix('./')
                        if suspicious(name):alerts['private image path']+=1
                        if name.startswith('app/') and '/node_modules/' not in name:
                            collect('app',files.extractfile(item).read())
                        elif name.startswith(('root/','home/','tmp/','data/','run/secrets/')) and item.size < 5000000:
                            collect('other',files.extractfile(item).read())
        archive.unlink()
    assert len(seen)>=2 and counts['app']>0
    leaks('images',['dir',str(scan)])

if sys.argv[1]=='source': source()
else: images()
print('Reviewed:',dict(counts))
print('Flags:',dict(alerts))
if alerts:sys.exit(1)
