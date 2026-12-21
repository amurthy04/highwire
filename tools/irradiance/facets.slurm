#!/bin/bash
#SBATCH --job-name=hw-facade-4608
#SBATCH --partition=gpu-h200
#SBATCH --qos=normal
#SBATCH --nodes=1
#SBATCH --ntasks=1
#SBATCH --cpus-per-task=2
#SBATCH --mem=8G
#SBATCH --gres=gpu:1
#SBATCH --time=00:05:00
#SBATCH --no-requeue
#SBATCH --output=facets-%j.log
set -eo pipefail
umask 077
cd "$SLURM_SUBMIT_DIR"
sha256sum -c SHA256SUMS
test ! -e aperture.bin
module load gcc/13.4.0 cuda/12.9.1
nvcc -std=c++17 -O3 -arch=sm_90 facets.cu -o facets
gzip -dc height.bin.gz > height.bin
test "$(stat -c %s height.bin)" = 21233664
./facets height.bin aperture.bin
test "$(stat -c %s aperture.bin)" = 21233664
gzip -4 -c aperture.bin > aperture.bin.gz
sha256sum aperture.bin aperture.bin.gz
