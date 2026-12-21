#!/bin/bash
#SBATCH --job-name=midtown-7cd54521
#SBATCH --partition=gpu-h200
#SBATCH --qos=normal
#SBATCH --nodes=1
#SBATCH --ntasks=1
#SBATCH --cpus-per-task=2
#SBATCH --mem=8G
#SBATCH --gres=gpu:1
#SBATCH --time=00:12:00
#SBATCH --no-requeue
#SBATCH --output=bake-%j.log

set -eo pipefail
umask 077
cd "$SLURM_SUBMIT_DIR"
test ! -e midtown.raw
printf '%s\n' '63879491a2b6b64513e2907c6b7f1f93e903b35aea84c13cfc85c4410e59f7d1  bake.cu
7cd545214d88dfb096d8e32ff1a59527d088f40ae65ef9ecf3d3e1357e26212b  midtown.bin' | sha256sum -c -
module load gcc/13.4.0 cuda/12.9.1
nvcc -std=c++17 -O3 -arch=sm_90 bake.cu -o bake && ./bake midtown.bin midtown.raw
test "$(stat -c %s midtown.raw)" = 100663392
test "$(head -c 8 midtown.raw)" = HWGIRAW1
sha256sum midtown.raw
