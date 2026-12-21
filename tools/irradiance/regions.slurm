#!/bin/bash
#SBATCH --job-name=highwire-r11-20261217
#SBATCH --partition=gpu-h200
#SBATCH --qos=normal
#SBATCH --nodes=1
#SBATCH --ntasks=1
#SBATCH --cpus-per-task=4
#SBATCH --mem=12G
#SBATCH --gres=gpu:1
#SBATCH --time=00:12:00
#SBATCH --no-requeue
#SBATCH --output=regional-%j.log
set -eo pipefail
umask 077
cd "$SLURM_SUBMIT_DIR"
sha256sum -c SHA256SUMS
module load gcc/13.4.0 cuda/12.9.1
nvcc -std=c++17 -O3 -arch=sm_90 bake.cu -o bake
mkdir results
python3 - <<'PY'
import hashlib,json,gzip,pathlib,shutil,subprocess,struct
from pathlib import Path
r=json.load(open('regions.json'))
assert len(r)==11 and 'midtown' not in r
for name,(x,z,datum) in r.items():
    print('Regional survey',name,x,z,datum,flush=True)
    with gzip.open(name+'.bin.gz') as f, open('survey.bin','wb') as s:
        shutil.copyfileobj(f,s)
    header=open('survey.bin','rb').read(64)
    assert struct.unpack_from('<ff',header,16)==(x-1536,z-1536)
    subprocess.run(['./bake','survey.bin','output.raw','--region',str(datum)],check=True)
    raw=Path('output.raw').read_bytes()
    assert len(raw)==100663392 and raw[:8]==b'HWGIRAW1'
    size,layers,dirs,rings,backend,groups=struct.unpack_from('<6I',raw,8)
    assert (size,layers,dirs,backend,groups)==(512,32,512,1,3) and rings>182
    print('SHA256',hashlib.sha256(raw).hexdigest(),name,flush=True)
    with open('results/'+name+'.raw.gz','xb') as zf:
        subprocess.run(['gzip','-2','-c','output.raw'],stdout=zf,check=True)
    Path('output.raw').unlink()
    Path('survey.bin').unlink()
PY
cd results
sha256sum *.raw.gz > SHA256SUMS
