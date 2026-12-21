#!/bin/bash
#SBATCH --job-name=hw-scatter-c510f477
#SBATCH --partition=gpu-h200
#SBATCH --qos=normal
#SBATCH --nodes=1
#SBATCH --ntasks=1
#SBATCH --cpus-per-task=4
#SBATCH --mem=12G
#SBATCH --gres=gpu:1
#SBATCH --time=00:12:00
#SBATCH --no-requeue
#SBATCH --array=0-2%3
#SBATCH --output=paths-%A-%a.log
set -eo pipefail
umask 077
cd "$SLURM_SUBMIT_DIR"
sha256sum --quiet -c SHA256SUMS
module load gcc/13.4.0 cuda/12.9.1
mkdir "batch-$SLURM_ARRAY_TASK_ID"
cd "batch-$SLURM_ARRAY_TASK_ID"
nvcc -std=c++17 -O3 -arch=sm_90 ../paths.cu -o scatter
python3 - <<'PY'
import json,gzip,os,struct,hashlib,subprocess,pathlib
atlas=json.load(open('../atlas.json'))
part=int(os.environ['SLURM_ARRAY_TASK_ID'])
assert len(atlas)==len({f['id'] for f in atlas})==12 and 0<=part<3
for f in atlas[part::3]:
    name=f['id']
    print('Field',name,flush=True)
    survey=gzip.open('../'+name+'.bin.gz').read()
    assert len(survey)==37748800 and struct.unpack_from('<ff',survey,16)==(f['x']-1536,f['z']-1536)
    assert struct.unpack_from('<I',survey,44)[0]==f['features']
    pathlib.Path('survey.bin').write_bytes(survey)
    subprocess.run(['./scatter','survey.bin','field.raw',str(f['datum'])],check=True)
    raw=pathlib.Path('field.raw').read_bytes()
    assert len(raw)==6291552 and raw[:8]==b'HWPATH01'
    assert struct.unpack_from('<6I',raw,8)==(256,24,1024,4,1,1)
    print(name,hashlib.sha256(raw).hexdigest(),flush=True)
    with open(name+'.path.gz','xb') as out:out.write(gzip.compress(raw,compresslevel=4,mtime=0))
    pathlib.Path('survey.bin').unlink()
    pathlib.Path('field.raw').unlink()
PY
sha256sum *.path.gz > results.sha256
