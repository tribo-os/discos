"""Read-only disk inventory and bounded storage analysis for the Discos app."""
import os
import heapq
import re
import stat
import subprocess
import time
from pathlib import Path

from fastapi import APIRouter, HTTPException

router = APIRouter()
DEVICE = re.compile(r'^[a-z][a-z0-9]{0,31}$')
FS_TYPES = {'freebsd-ufs':'ufs','freebsd-zfs':'zfs','efi':'msdosfs','apple-hfs':'hfs',
            'apple-apfs':'apfs','beos-bfs':'befs','solaris-zfs':'zfs','freebsd-boot':'boot',
            'freebsd-swap':'swap','linux-swap':'swap','linux-lvm':'lvm','freebsd':'bsd'}
PROTECTED = {'/','/home','/boot'}

def run(args):
    try:
        result = subprocess.run(args, capture_output=True, text=True, timeout=4, check=False)
        return result.stdout if result.returncode == 0 else ''
    except (OSError, subprocess.SubprocessError):
        return ''

def unescape(value):
    return re.sub(r'\\([0-7]{3})', lambda m: chr(int(m[1],8)),value)

def mount_table(text):
    rows = []
    for line in text.splitlines():
        fields=line.split()
        if len(fields)>=4:
            rows.append({'source':unescape(fields[0]),'mount':unescape(fields[1]),'filesystem':fields[2],
                         'readonly':'ro' in fields[3].split(',')})
    return rows

def records(text):
    """GEOM list outputs properties beneath each provider, and consumers afterward."""
    result=[]; disk=None; provider=None; in_providers=False
    for line in text.splitlines():
        stripped=line.strip()
        if line.startswith('Geom name:'):
            disk=line.split(':',1)[1].strip(); provider=None; in_providers=False
        elif stripped=='Providers:':
            in_providers=True
        elif stripped=='Consumers:':
            in_providers=False;provider=None
        elif in_providers and (match:=re.match(r'^\d+\. Name:\s*(\S+)',stripped)):
            provider={'disk':disk,'device':match[1]};result.append(provider)
        elif in_providers and provider and ':' in stripped:
            k,v=stripped.split(':',1);provider[k.lower()]=v.strip()
    return result

def number(value):
    try:return int(str(value).split()[0])
    except (ValueError,IndexError): return 0

def layouts(text):
    """Offsets and lengths from gpart show -p, in sectors."""
    result={};disk=None
    for line in text.splitlines():
        fields=line.split()
        if len(fields)>=5 and fields[0]=='=>':
            disk=fields[3];result[disk]={'scheme':fields[4],'start':number(fields[1]),'length':number(fields[2]),'entries':[]}
        elif disk and len(fields)>=3 and fields[0].isdigit() and fields[1].isdigit():
            result[disk]['entries'].append({'start':number(fields[0]),'length':number(fields[1]),'device':fields[2],
                                            'type':' '.join(fields[3:]).split(' (')[0]})
    return result

def usage(path):
    try:
        v=os.statvfs(path);total=v.f_blocks*v.f_frsize
        return {'total':total,'free':v.f_bavail*v.f_frsize,'used':(v.f_blocks-v.f_bfree)*v.f_frsize}
    except OSError:return None

def probe(name):
    if not DEVICE.fullmatch(name):return ''
    path='/dev/'+name
    if not os.access(path,os.R_OK):return ''
    description=run(['/usr/bin/file','-bs',path]).lower()
    checks=[('apple file system','apfs'),('hfs plus','hfs'),('hfs+','hfs'),('xfs filesystem','xfs'),('btrfs','btrfs'),('udf filesystem','udf'),
            ('ext4 filesystem','ext4'),('ext3 filesystem','ext3'),('ext2 filesystem','ext2'),('iso 9660','cd9660')]
    for signature,fs in checks:
        if signature in description:return fs
    return ''

def inventory():
    names=run(['/sbin/sysctl','-n','kern.disks']).split()
    geom_disks=records(run(['/sbin/geom','disk','list']))
    parts=records(run(['/sbin/gpart','list']))
    layout=layouts(run(['/sbin/gpart','show','-p']))
    mounts=mount_table(run(['/sbin/mount','-p']))
    results=[]
    def volume(name,disk,raw,part=None):
        label=raw.get('label','')
        if label=='(null)':label=''
        uuid=raw.get('rawuuid','')
        sources={'/dev/'+name}
        if label:sources.add('/dev/gpt/'+label)
        if uuid:sources.add('/dev/gptid/'+uuid)
        mount=next((m for m in mounts if m['source'] in sources or m['mount']=='/media/tribo/'+name),None)
        kind=raw.get('type','') or ((part or {}).get('type',''))
        fs=(mount or {}).get('filesystem') or FS_TYPES.get(kind,'') or probe(name)
        return {'device':name,'disk':disk,'label':label or name,'filesystem':fs,'type':kind,
                'size':number(raw.get('mediasize')),'start':(part or {}).get('start'),
                'length':(part or {}).get('length'),'mount':(mount or {}).get('mount'),
                'readonly':(mount or {}).get('readonly'), 'usage':usage(mount['mount']) if mount else None,
                'system':bool(mount and mount['mount'] in PROTECTED) or label in ('saciroot','sacihome')}
    if not names:
        names=[r['device'] for r in geom_disks]
    for name in names:
        if not DEVICE.fullmatch(name):continue
        row=next((r for r in geom_disks if r['device']==name),{})
        table=layout.get(name,{})
        sector=number(row.get('sectorsize')) or 512
        entries=[]
        providers=[p for p in parts if p['disk']==name]
        for segment in table.get('entries',[]):
            dev=segment['device']
            if dev=='-':
                entries.append({'device':'free-'+str(segment['start']),'disk':name,'label':'','filesystem':'free',
                                'type':'free','size':segment['length']*sector,'start':segment['start'],'length':segment['length'],
                                'mount':None,'usage':None,'system':False})
                continue
            raw=next((p for p in providers if p['device']==dev),{})
            if DEVICE.fullmatch(dev):
                item=volume(dev,name,raw,segment)
                item['size']=item['size'] or segment['length']*sector
                entries.append(item)
        if not entries:
            for raw in providers:
                if DEVICE.fullmatch(raw['device']):entries.append(volume(raw['device'],name,raw))
        if not entries:
            entries=[volume(name,name,row)]
        size=number(row.get('mediasize')) or (table.get('start',0)+table.get('length',0))*sector
        if not size:size=sum(p['size'] for p in entries)
        results.append({'device':name,'description':row.get('descr',''),'serial':row.get('ident',''),'size':size,'sector':sector,
                        'scheme':table.get('scheme',''),'system':any(p['system'] for p in entries),'partitions':entries})
    return results

@router.get('/inventory')
def get_inventory():
    return {'disks':inventory()}

def scan_directory(path, limit=35000, seconds=4, depth=3):
    """Bound work, deduplicate hardlinks, never cross filesystems or follow symlinks."""
    root=Path(path)
    info=root.stat()
    deadline=time.monotonic()+seconds
    counts={'entries':0,'skipped':0,'partial':False}
    seen=set(); biggest=[]
    def visit(p,level):
        size=0; children=[]
        if level>100 or time.monotonic()>deadline or counts['entries']>=limit:
            counts['partial']=True;return 0,children
        try:
            with os.scandir(p) as entries:
                for entry in entries:
                    if time.monotonic()>deadline or counts['entries']>=limit:
                        counts['partial']=True;break
                    counts['entries']+=1
                    try:
                        st=entry.stat(follow_symlinks=False)
                        if st.st_dev!=info.st_dev or stat.S_ISLNK(st.st_mode):continue
                        if stat.S_ISDIR(st.st_mode):
                            total,nested=visit(entry.path,level+1);kind='directory'
                        elif stat.S_ISREG(st.st_mode):
                            key=(st.st_dev,st.st_ino)
                            if st.st_nlink>1:
                                if key in seen:continue
                                seen.add(key)
                            total=st.st_blocks*512;nested=[];kind='file'
                            if total and depth:
                                item=(total,str(Path(entry.path).relative_to(root)))
                                if len(biggest)<300:heapq.heappush(biggest,item)
                                elif item>biggest[0]:heapq.heapreplace(biggest,item)
                        else:continue
                        size+=total
                        if level<depth and total:
                            children.append({'name':entry.name,'size':total,'kind':kind,'children':nested})
                    except OSError:counts['skipped']+=1
        except OSError:counts['skipped']+=1
        children.sort(key=lambda r:r['size'],reverse=True)
        if len(children)>30:
            children=children[:30]+[{'name':'…','kind':'other','size':sum(x['size'] for x in children[30:]),'children':[]}]
        return size,children
    size,children=visit(root,0)
    return {'size':size,'children':children,'largest':[{'path':name,'size':n} for n,name in sorted(biggest,reverse=True)],**counts,'partial':counts['partial'] or counts['skipped']>0}

@router.get('/analysis/{device}')
def analysis(device:str,path:str=''):
    if not DEVICE.fullmatch(device):raise HTTPException(400)
    volume=next((p for d in inventory() for p in d['partitions'] if p['device']==device),None)
    if not volume or not volume.get('mount'):raise HTTPException(404,'Volume não montado.')
    if len(path)>4096 or path.startswith('/') or any(x in ('','.','..') for x in path.split('/') if path):
        raise HTTPException(400,'Caminho inválido.')
    try:
        root=Path(volume['mount'])
        current=root
        root_dev=root.stat().st_dev
        for component in path.split('/') if path else []:
            current=current/component
            st=current.lstat()
            if not stat.S_ISDIR(st.st_mode) or st.st_dev!=root_dev:raise HTTPException(400,'Diretório fora do volume.')
        result=scan_directory(current)
        return {**result,'path':path,'root':str(root)}
    except OSError:raise HTTPException(403,'Não foi possível consultar o volume.')

@router.get('/cleanup')
def cleanup():
    # Report only. No file names, no destructive operations, no arbitrary paths.
    result=[]
    for key,path in [('temporary','/tmp'),('cache','/var/cache'),('logs','/var/log'),('packages','/var/cache/pkg')]:
        try:
            scan=scan_directory(path,limit=5000,seconds=.7,depth=0)
            result.append({'id':key,'size':scan['size'],'partial':scan['partial'],'available':True})
        except OSError:result.append({'id':key,'size':None,'partial':True,'available':False})
    return {'categories':result,'writable':False}
